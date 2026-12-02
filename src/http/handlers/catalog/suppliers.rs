use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::http::handlers::catalog::helpers::{clean_optional_text, digits_only, like_pattern};
use crate::models::{FinancialEntry, PurchaseOrder, Supplier, SupplierPolicy, User};

fn default_payment_terms() -> i32 {
    30
}

#[laravel::query]
#[derive(Serialize)]
pub struct SupplierFilters {
    #[validate(max_length(100))]
    pub search: Option<String>,
    #[validate(one_of("all", "active", "inactive"))]
    pub status: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreSupplierInput {
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(160))]
    pub trade_name: Option<String>,
    #[validate(max_length(30))]
    pub cnpj: Option<String>,
    #[validate(max_length(120))]
    pub contact_name: Option<String>,
    #[validate(max_length(30))]
    pub phone: Option<String>,
    #[transform(lowercase)]
    #[validate(email, max_length(120))]
    pub email: Option<String>,
    #[validate(max_length(1000))]
    pub address: Option<String>,
    #[serde(default = "default_payment_terms")]
    #[validate(min_value(0), max_value(365))]
    pub payment_terms_days: i32,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
    pub active: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateSupplierInput {
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(160))]
    pub trade_name: Option<String>,
    #[validate(max_length(30))]
    pub cnpj: Option<String>,
    #[validate(max_length(120))]
    pub contact_name: Option<String>,
    #[validate(max_length(30))]
    pub phone: Option<String>,
    #[transform(lowercase)]
    #[validate(email, max_length(120))]
    pub email: Option<String>,
    #[validate(max_length(1000))]
    pub address: Option<String>,
    #[serde(default = "default_payment_terms")]
    #[validate(min_value(0), max_value(365))]
    pub payment_terms_days: i32,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
    pub active: Sometimes<bool>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<SupplierFilters>,
) -> laravel::Result<Page> {
    user.authorize(SupplierPolicy::view_any, ()).await?;

    let mut query = Supplier::query();

    if let Some(term) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = like_pattern(term);
        if let Some(digits) = digits_only(Some(term)) {
            let digits_pat = like_pattern(&digits);
            query = query.filter(db::raw!(
                "(LOWER(suppliers.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.trade_name, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.cnpj, '')) LIKE LOWER({digits_pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.contact_name, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.email, '')) LIKE LOWER({pat}) ESCAPE '!')"
            ));
        } else {
            query = query.filter(db::raw!(
                "(LOWER(suppliers.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.trade_name, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.contact_name, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(suppliers.email, '')) LIKE LOWER({pat}) ESCAPE '!')"
            ));
        }
    }

    match filters.status.as_deref() {
        Some("active") => {
            query = query.filter(Supplier::active.eq(true));
        }
        Some("inactive") => {
            query = query.filter(Supplier::active.eq(false));
        }
        _ => {}
    }

    let suppliers = query
        .order_by(Supplier::name.asc())
        .order_by(Supplier::id.asc())
        .paginate(20)
        .await?
        .appends(&filters);

    Ok(inertia::render(
        "Catalog/Suppliers/Index",
        props! {
            suppliers,
            filters,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreSupplierInput>,
) -> laravel::Result<Redirect> {
    user.authorize(SupplierPolicy::create, ()).await?;

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let trade_name = clean_optional_text(input.trade_name.clone());
    let cnpj = normalize_and_validate_cnpj(input.cnpj.as_deref(), None).await?;
    let contact_name = clean_optional_text(input.contact_name.clone());
    let phone = clean_optional_text(input.phone.clone());
    let email = clean_optional_text(input.email.clone());
    let address = clean_optional_text(input.address.clone());
    let notes = clean_optional_text(input.notes.clone());
    let payment_terms_days = input.payment_terms_days;
    let active = input.active.present().copied().unwrap_or(true);

    db::transaction(async |_| {
        let supplier = create!(Supplier {
            name: &name,
            trade_name: trade_name.clone(),
            cnpj: cnpj.clone(),
            contact_name: contact_name.clone(),
            phone: phone.clone(),
            email: email.clone(),
            address: address.clone(),
            payment_terms_days,
            notes: notes.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "supplier.created".to_string(),
            entity_type: "supplier".to_string(),
            entity_id: Some(supplier.id),
            summary: format!("Fornecedor cadastrado: {}", supplier.name),
            metadata: Some(json!({ "cnpj": supplier.cnpj, "payment_terms_days": supplier.payment_terms_days })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Fornecedor cadastrado com sucesso.")?;
    Ok(Redirect::to("/fornecedores"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    mut supplier: Supplier,
    input: ValidRequest<UpdateSupplierInput>,
) -> laravel::Result<Redirect> {
    user.authorize(SupplierPolicy::update, &supplier).await?;

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let trade_name = clean_optional_text(input.trade_name.clone());
    let cnpj = normalize_and_validate_cnpj(input.cnpj.as_deref(), Some(supplier.id)).await?;
    let contact_name = clean_optional_text(input.contact_name.clone());
    let phone = clean_optional_text(input.phone.clone());
    let email = clean_optional_text(input.email.clone());
    let address = clean_optional_text(input.address.clone());
    let notes = clean_optional_text(input.notes.clone());
    let payment_terms_days = input.payment_terms_days;
    let active = input.active.present().copied().unwrap_or(supplier.active);

    db::transaction(async |_| {
        update!(supplier {
            name: &name,
            trade_name: trade_name.clone(),
            cnpj: cnpj.clone(),
            contact_name: contact_name.clone(),
            phone: phone.clone(),
            email: email.clone(),
            address: address.clone(),
            payment_terms_days,
            notes: notes.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "supplier.updated".to_string(),
            entity_type: "supplier".to_string(),
            entity_id: Some(supplier.id),
            summary: format!("Fornecedor atualizado: {}", supplier.name),
            metadata: Some(json!({
                "cnpj": supplier.cnpj,
                "payment_terms_days": supplier.payment_terms_days,
                "active": supplier.active,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Fornecedor atualizado com sucesso.")?;
    Ok(Redirect::to("/fornecedores"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    mut supplier: Supplier,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(SupplierPolicy::delete, &supplier).await?;

    let ip = Some(request.ip().to_string());
    let has_purchases = PurchaseOrder::query()
        .filter(PurchaseOrder::supplier_id.eq(supplier.id))
        .exists()
        .await?;
    let has_entries = FinancialEntry::query()
        .filter(FinancialEntry::supplier_id.eq(supplier.id))
        .exists()
        .await?;

    if has_purchases || has_entries {
        db::transaction(async |_| {
            update!(supplier { active: false }).await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "supplier.inactivated".to_string(),
                entity_type: "supplier".to_string(),
                entity_id: Some(supplier.id),
                summary: format!("Fornecedor inativado (possui histórico vinculado): {}", supplier.name),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash(
            "toast",
            "Fornecedor inativado pois possui compras ou lançamentos vinculados.",
        )?;
    } else {
        let supplier_id = supplier.id;
        let supplier_name = supplier.name.clone();

        db::transaction(async |_| {
            supplier.delete().await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "supplier.deleted".to_string(),
                entity_type: "supplier".to_string(),
                entity_id: Some(supplier_id),
                summary: format!("Fornecedor excluído: {supplier_name}"),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash("toast", "Fornecedor excluído com sucesso.")?;
    }

    Ok(Redirect::to("/fornecedores"))
}

async fn normalize_and_validate_cnpj(raw: Option<&str>, ignore_id: Option<i64>) -> laravel::Result<Option<String>> {
    let Some(digits) = digits_only(raw) else {
        return Ok(None);
    };

    if digits.len() != 14 {
        invalid!(cnpj => "CNPJ deve conter exatamente 14 dígitos numéricos.");
    }

    let mut query = Supplier::query().filter(Supplier::cnpj.eq(&digits));
    if let Some(id) = ignore_id {
        query = query.filter(Supplier::id.ne(id));
    }

    if query.exists().await? {
        invalid!(cnpj => "Já existe um fornecedor cadastrado com este CNPJ.");
    }

    Ok(Some(digits))
}
