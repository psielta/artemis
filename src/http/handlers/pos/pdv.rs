use std::collections::HashSet;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::domain::ledger::finance::open_customer_receivables_cents;
use crate::http::handlers::pos::errors::{SessionTotals, compute_session_totals};
use crate::models::{CashRegister, CashSession, CashSessionStatus, Category, Customer, PersonType, Product, User};

#[laravel::query]
pub struct ProductSearchQuery {
    #[validate(max_length(120))]
    pub q: Option<String>,
    pub category_id: Option<i64>,
    #[default = 40]
    #[validate(min_value(1), max_value(100))]
    pub limit: u64,
}

#[laravel::query]
pub struct CustomerSearchQuery {
    #[validate(max_length(120))]
    pub q: Option<String>,
    #[default = 20]
    #[validate(min_value(1), max_value(50))]
    pub limit: u64,
}

#[derive(Serialize)]
pub struct PdvOpenSessionProp {
    pub id: i64,
    pub cash_register_id: i64,
    pub register_code: String,
    pub register_name: String,
    pub opened_at: laravel::time::Timestamp,
    pub opening_balance_cents: i64,
    pub totals: SessionTotals,
}

#[derive(Serialize)]
pub struct PosCustomerSummary {
    pub id: i64,
    pub person_type: PersonType,
    pub name: String,
    pub document: Option<String>,
    pub phone: Option<String>,
    pub credit_limit_cents: i64,
    pub open_receivables_cents: i64,
    pub available_credit_cents: i64,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let open_session_model = CashSession::query()
        .filter(CashSession::user_id.eq(user.id) & CashSession::status.eq(CashSessionStatus::Open))
        .with(CashSession::cash_register)
        .first()
        .await?;

    let open_session = match open_session_model {
        Some(s) => {
            let totals = compute_session_totals(s.id, s.opening_balance_cents).await?;
            let (register_code, register_name) = s
                .cash_register
                .try_loaded()
                .map(|r| (r.code.clone(), r.name.clone()))
                .unwrap_or_else(|| ("CX".to_string(), "Caixa".to_string()));
            Some(PdvOpenSessionProp {
                id: s.id,
                cash_register_id: s.cash_register_id,
                register_code,
                register_name,
                opened_at: s.opened_at,
                opening_balance_cents: s.opening_balance_cents,
                totals,
            })
        }
        None => None,
    };

    let busy_register_ids: HashSet<i64> = CashSession::query()
        .filter(CashSession::status.eq(CashSessionStatus::Open))
        .get()
        .await?
        .into_iter()
        .map(|s| s.cash_register_id)
        .collect();

    let available_registers: Vec<CashRegister> = CashRegister::query()
        .filter(CashRegister::active.eq(true))
        .order_by(CashRegister::code.asc())
        .get()
        .await?
        .into_iter()
        .filter(|r| !busy_register_ids.contains(&r.id))
        .collect();

    let categories = Category::query()
        .filter(Category::active.eq(true))
        .order_by(Category::name.asc())
        .get()
        .await?;

    let products = Product::query()
        .filter(Product::active.eq(true))
        .with(Product::category)
        .order_by(Product::name.asc())
        .limit(100)
        .get()
        .await?;

    Ok(inertia::render(
        "Pos/Index",
        props! {
            open_session,
            available_registers,
            categories,
            products,
        },
    ))
}

pub async fn search_products(Query(query): Query<ProductSearchQuery>) -> laravel::Result<Json<Vec<Product>>> {
    let term = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty());

    let mut builder = Product::query()
        .filter(Product::active.eq(true))
        .with(Product::category);

    if let Some(category_id) = query.category_id {
        builder = builder.filter(Product::category_id.eq(category_id));
    }

    if let Some(t) = term {
        let pattern = format!("%{t}%");
        let exact = t.to_string();
        builder = builder.filter(db::raw!(
            "(LOWER(name) LIKE LOWER({pattern}) OR LOWER(sku) LIKE LOWER({pattern}) OR LOWER(COALESCE(barcode, '')) LIKE LOWER({pattern}))"
        ));
        builder = builder.order_by(
            db::raw!(
                "CASE WHEN LOWER(COALESCE(barcode, '')) = LOWER({exact}) OR LOWER(sku) = LOWER({exact}) THEN 0 ELSE 1 END"
            )
            .asc(),
        );
    }

    let products = builder
        .order_by(Product::name.asc())
        .order_by(Product::id.asc())
        .limit(query.limit)
        .get()
        .await?;

    Ok(Json(products))
}

pub async fn search_customers(
    Query(query): Query<CustomerSearchQuery>,
) -> laravel::Result<Json<Vec<PosCustomerSummary>>> {
    let term = query.q.as_deref().map(str::trim).filter(|s| !s.is_empty());

    let mut builder = Customer::query().filter(Customer::active.eq(true));

    if let Some(t) = term {
        let pattern = format!("%{t}%");
        let digits: String = t.chars().filter(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() {
            builder = builder.filter(db::raw!(
                "(LOWER(name) LIKE LOWER({pattern}) OR LOWER(COALESCE(document, '')) LIKE LOWER({pattern}) OR LOWER(COALESCE(phone, '')) LIKE LOWER({pattern}))"
            ));
        } else {
            let digits_pattern = format!("%{digits}%");
            builder = builder.filter(db::raw!(
                "(LOWER(name) LIKE LOWER({pattern}) OR LOWER(COALESCE(document, '')) LIKE LOWER({digits_pattern}) OR LOWER(COALESCE(phone, '')) LIKE LOWER({pattern}))"
            ));
        }
    }

    let customers = builder
        .order_by(Customer::name.asc())
        .order_by(Customer::id.asc())
        .limit(query.limit)
        .get()
        .await?;

    let mut summaries = Vec::with_capacity(customers.len());
    for c in customers {
        let open_receivables_cents = open_customer_receivables_cents(c.id).await?;
        let available_credit_cents = (c.credit_limit_cents - open_receivables_cents).max(0);
        summaries.push(PosCustomerSummary {
            id: c.id,
            person_type: c.person_type,
            name: c.name,
            document: c.document,
            phone: c.phone,
            credit_limit_cents: c.credit_limit_cents,
            open_receivables_cents,
            available_credit_cents,
        });
    }

    Ok(Json(summaries))
}
