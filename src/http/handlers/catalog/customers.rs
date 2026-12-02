use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::finance::open_customer_receivables_cents;
use crate::http::handlers::catalog::helpers::{clean_optional_text, digits_only, like_pattern};
use crate::models::{Customer, CustomerPolicy, FinancialEntry, PersonType, Sale, User};

#[laravel::query]
#[derive(Serialize)]
pub struct CustomerFilters {
    #[validate(max_length(100))]
    pub search: Option<String>,
    pub person_type: Option<PersonType>,
    #[validate(one_of("all", "active", "inactive"))]
    pub status: Option<String>,
}

#[derive(Serialize)]
pub struct CustomerRow {
    #[serde(flatten)]
    pub customer: Customer,
    pub open_receivables_cents: i64,
    pub available_credit_cents: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreCustomerInput {
    pub person_type: PersonType,
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(30))]
    pub document: Option<String>,
    #[validate(max_length(30))]
    pub phone: Option<String>,
    #[transform(lowercase)]
    #[validate(email, max_length(120))]
    pub email: Option<String>,
    #[validate(max_length(1000))]
    pub address: Option<String>,
    pub credit_limit_cents: Sometimes<i64>,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
    pub active: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateCustomerInput {
    pub person_type: PersonType,
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(30))]
    pub document: Option<String>,
    #[validate(max_length(30))]
    pub phone: Option<String>,
    #[transform(lowercase)]
    #[validate(email, max_length(120))]
    pub email: Option<String>,
    #[validate(max_length(1000))]
    pub address: Option<String>,
    pub credit_limit_cents: Sometimes<i64>,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
    pub active: Sometimes<bool>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<CustomerFilters>,
) -> laravel::Result<Page> {
    user.authorize(CustomerPolicy::view_any, ()).await?;

    let mut query = Customer::query();

    if let Some(term) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = like_pattern(term);
        if let Some(digits) = digits_only(Some(term)) {
            let digits_pat = like_pattern(&digits);
            query = query.filter(db::raw!(
                "(LOWER(customers.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(customers.document, '')) LIKE LOWER({digits_pat}) ESCAPE '!' OR LOWER(COALESCE(customers.email, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(customers.phone, '')) LIKE LOWER({pat}) ESCAPE '!')"
            ));
        } else {
            query = query.filter(db::raw!(
                "(LOWER(customers.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(customers.document, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(customers.email, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(customers.phone, '')) LIKE LOWER({pat}) ESCAPE '!')"
            ));
        }
    }

    if let Some(person_type) = filters.person_type {
        query = query.filter(Customer::person_type.eq(person_type));
    }

    match filters.status.as_deref() {
        Some("active") => {
            query = query.filter(Customer::active.eq(true));
        }
        Some("inactive") => {
            query = query.filter(Customer::active.eq(false));
        }
        _ => {}
    }

    let paginated = query
        .order_by(Customer::name.asc())
        .order_by(Customer::id.asc())
        .paginate(20)
        .await?
        .appends(&filters);

    let mut open_map = std::collections::HashMap::with_capacity(paginated.items().len());
    for customer in paginated.items() {
        let open = open_customer_receivables_cents(customer.id).await?;
        open_map.insert(customer.id, open);
    }

    let customers = paginated.map(|customer| {
        let open_receivables_cents = open_map.get(&customer.id).copied().unwrap_or(0);
        let available_credit_cents = (customer.credit_limit_cents - open_receivables_cents).max(0);
        CustomerRow {
            customer,
            open_receivables_cents,
            available_credit_cents,
        }
    });

    let can_edit_credit_limit = user.can_edit_credit_limit();
    let can_delete = user.is_manager_or_above();

    Ok(inertia::render(
        "Catalog/Customers/Index",
        props! {
            customers,
            filters,
            can_edit_credit_limit,
            can_delete,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreCustomerInput>,
) -> laravel::Result<Redirect> {
    user.authorize(CustomerPolicy::create, ()).await?;

    if !user.can_edit_credit_limit() && input.credit_limit_cents.present().is_some_and(|v| *v != 0) {
        laravel::abort!(
            403,
            "Apenas administradores e gerentes podem definir limite de crédito."
        );
    }

    if !user.is_manager_or_above() && input.active.present().is_some_and(|v| !*v) {
        laravel::abort!(403, "Apenas administradores e gerentes podem inativar clientes.");
    }

    let credit_limit_cents = input.credit_limit_cents.present().copied().unwrap_or(0);
    if credit_limit_cents < 0 {
        invalid!(credit_limit_cents => "O limite de crédito não pode ser negativo.");
    }

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let document = normalize_and_validate_document(input.person_type, input.document.as_deref(), None).await?;
    let phone = clean_optional_text(input.phone.clone());
    let email = clean_optional_text(input.email.clone());
    let address = clean_optional_text(input.address.clone());
    let notes = clean_optional_text(input.notes.clone());
    let active = input.active.present().copied().unwrap_or(true);
    let person_type = input.person_type;

    db::transaction(async |_| {
        let customer = create!(Customer {
            person_type,
            name: &name,
            document: document.clone(),
            phone: phone.clone(),
            email: email.clone(),
            address: address.clone(),
            credit_limit_cents,
            notes: notes.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "customer.created".to_string(),
            entity_type: "customer".to_string(),
            entity_id: Some(customer.id),
            summary: format!("Cliente cadastrado: {}", customer.name),
            metadata: Some(json!({
                "person_type": customer.person_type,
                "credit_limit_cents": customer.credit_limit_cents,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Cliente cadastrado com sucesso.")?;
    Ok(Redirect::to("/clientes"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    mut customer: Customer,
    input: ValidRequest<UpdateCustomerInput>,
) -> laravel::Result<Redirect> {
    user.authorize(CustomerPolicy::update, &customer).await?;

    if !user.can_edit_credit_limit()
        && input
            .credit_limit_cents
            .present()
            .is_some_and(|v| *v != customer.credit_limit_cents)
    {
        laravel::abort!(
            403,
            "Apenas administradores e gerentes podem alterar o limite de crédito."
        );
    }

    if !user.is_manager_or_above() && input.active.present().is_some_and(|v| *v != customer.active) {
        laravel::abort!(
            403,
            "Apenas administradores e gerentes podem alterar o status do cliente."
        );
    }

    let credit_limit_cents = input
        .credit_limit_cents
        .present()
        .copied()
        .unwrap_or(customer.credit_limit_cents);
    if credit_limit_cents < 0 {
        invalid!(credit_limit_cents => "O limite de crédito não pode ser negativo.");
    }

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let document =
        normalize_and_validate_document(input.person_type, input.document.as_deref(), Some(customer.id)).await?;
    let phone = clean_optional_text(input.phone.clone());
    let email = clean_optional_text(input.email.clone());
    let address = clean_optional_text(input.address.clone());
    let notes = clean_optional_text(input.notes.clone());
    let active = input.active.present().copied().unwrap_or(customer.active);
    let person_type = input.person_type;
    let previous_limit = customer.credit_limit_cents;

    db::transaction(async |_| {
        update!(customer {
            person_type,
            name: &name,
            document: document.clone(),
            phone: phone.clone(),
            email: email.clone(),
            address: address.clone(),
            credit_limit_cents,
            notes: notes.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "customer.updated".to_string(),
            entity_type: "customer".to_string(),
            entity_id: Some(customer.id),
            summary: format!("Cliente atualizado: {}", customer.name),
            metadata: Some(json!({
                "previous_credit_limit_cents": previous_limit,
                "credit_limit_cents": customer.credit_limit_cents,
                "active": customer.active,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Cliente atualizado com sucesso.")?;
    Ok(Redirect::to("/clientes"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    mut customer: Customer,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(CustomerPolicy::delete, &customer).await?;

    let ip = Some(request.ip().to_string());
    let has_sales = Sale::query().filter(Sale::customer_id.eq(customer.id)).exists().await?;
    let has_entries = FinancialEntry::query()
        .filter(FinancialEntry::customer_id.eq(customer.id))
        .exists()
        .await?;

    if has_sales || has_entries {
        db::transaction(async |_| {
            update!(customer { active: false }).await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "customer.inactivated".to_string(),
                entity_type: "customer".to_string(),
                entity_id: Some(customer.id),
                summary: format!("Cliente inativado (possui histórico vinculado): {}", customer.name),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash(
            "toast",
            "Cliente inativado pois possui vendas ou lançamentos vinculados.",
        )?;
    } else {
        let customer_id = customer.id;
        let customer_name = customer.name.clone();

        db::transaction(async |_| {
            customer.delete().await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "customer.deleted".to_string(),
                entity_type: "customer".to_string(),
                entity_id: Some(customer_id),
                summary: format!("Cliente excluído: {customer_name}"),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash("toast", "Cliente excluído com sucesso.")?;
    }

    Ok(Redirect::to("/clientes"))
}

async fn normalize_and_validate_document(
    person_type: PersonType,
    raw: Option<&str>,
    ignore_id: Option<i64>,
) -> laravel::Result<Option<String>> {
    let Some(digits) = digits_only(raw) else {
        return Ok(None);
    };

    match person_type {
        PersonType::Pf if digits.len() != 11 => {
            invalid!(document => "CPF deve conter exatamente 11 dígitos numéricos.");
        }
        PersonType::Pj if digits.len() != 14 => {
            invalid!(document => "CNPJ deve conter exatamente 14 dígitos numéricos.");
        }
        _ => {}
    }

    let mut query = Customer::query().filter(Customer::document.eq(&digits));
    if let Some(id) = ignore_id {
        query = query.filter(Customer::id.ne(id));
    }

    if query.exists().await? {
        invalid!(document => "Já existe um cliente cadastrado com este CPF/CNPJ.");
    }

    Ok(Some(digits))
}
