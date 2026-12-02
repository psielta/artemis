use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::{ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::finance::{CreateEntryCmd, CreateInstallmentsCmd, create_entry, create_installments};
use crate::models::{
    Customer, FinancialCategory, FinancialEntry, FinancialEntryStatus, FinancialEntryType, FinancialKind,
    PaymentMethod, Supplier, User,
};

#[laravel::query]
#[derive(Serialize)]
pub struct EntryFilters {
    pub status: Option<String>,
    pub category_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub customer_id: Option<i64>,
    pub from: Option<Date>,
    pub to: Option<Date>,
    pub search: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct CreateFinancialEntryInput {
    #[validate(required)]
    pub entry_type: FinancialEntryType,
    #[validate(required, min_value(1))]
    pub category_id: i64,
    #[validate(required, max_length(200))]
    pub description: String,
    pub supplier_id: Option<i64>,
    pub customer_id: Option<i64>,
    #[validate(required, min_value(1))]
    pub amount_cents: i64,
    #[serde(default = "default_installments")]
    #[validate(min_value(1), max_value(24))]
    pub installments: i32,
    #[validate(required)]
    pub competence_date: Date,
    #[validate(required)]
    pub due_date: Date,
    #[validate(min_value(1), max_value(365))]
    pub interval_days: Option<i64>,
    pub payment_method: Option<PaymentMethod>,
    #[serde(default)]
    pub mark_as_paid: bool,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateFinancialEntryInput {
    #[validate(required, min_value(1))]
    pub category_id: i64,
    #[validate(required, max_length(200))]
    pub description: String,
    pub supplier_id: Option<i64>,
    pub customer_id: Option<i64>,
    #[validate(required, min_value(1))]
    pub amount_cents: i64,
    #[validate(required)]
    pub competence_date: Date,
    #[validate(required)]
    pub due_date: Date,
    pub payment_method: Option<PaymentMethod>,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SettleFinancialEntryInput {
    pub payment_method: Option<PaymentMethod>,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
}

#[derive(Serialize)]
struct EntrySummaryCards {
    open_total_cents: i64,
    open_count: i64,
    overdue_total_cents: i64,
    overdue_count: i64,
    due_7d_total_cents: i64,
    due_7d_count: i64,
    paid_month_total_cents: i64,
    paid_month_count: i64,
}

fn default_installments() -> i32 {
    1
}

pub async fn payables_index(Query(filters): Query<EntryFilters>) -> laravel::Result<Page> {
    render_entries_page(FinancialEntryType::Payable, filters).await
}

pub async fn receivables_index(Query(filters): Query<EntryFilters>) -> laravel::Result<Page> {
    render_entries_page(FinancialEntryType::Receivable, filters).await
}

async fn render_entries_page(entry_type: FinancialEntryType, filters: EntryFilters) -> laravel::Result<Page> {
    let today = laravel::time::today();
    let mut query = FinancialEntry::query()
        .with((
            FinancialEntry::category,
            FinancialEntry::supplier,
            FinancialEntry::customer,
            FinancialEntry::sale,
            FinancialEntry::purchase_order,
        ))
        .filter(FinancialEntry::entry_type.eq(entry_type));

    let status_filter = filters
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("all");

    match status_filter {
        "pending" => {
            query = query.filter(FinancialEntry::status.eq(FinancialEntryStatus::Pending));
        }
        "overdue" => {
            query = query
                .filter(FinancialEntry::status.eq(FinancialEntryStatus::Pending) & FinancialEntry::due_date.lt(today));
        }
        "paid" => {
            query = query.filter(FinancialEntry::status.eq(FinancialEntryStatus::Paid));
        }
        "cancelled" => {
            query = query.filter(FinancialEntry::status.eq(FinancialEntryStatus::Cancelled));
        }
        _ => {}
    }

    if let Some(category_id) = filters.category_id
        && category_id > 0
    {
        query = query.filter(FinancialEntry::category_id.eq(category_id));
    }

    if let Some(supplier_id) = filters.supplier_id
        && supplier_id > 0
    {
        query = query.filter(FinancialEntry::supplier_id.eq(supplier_id));
    }

    if let Some(customer_id) = filters.customer_id
        && customer_id > 0
    {
        query = query.filter(FinancialEntry::customer_id.eq(customer_id));
    }

    if let Some(from) = filters.from {
        query = query.filter(FinancialEntry::due_date.ge(from));
    }

    if let Some(to) = filters.to {
        query = query.filter(FinancialEntry::due_date.le(to));
    }

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = like_pattern(search);
        query = query.filter(db::raw!(
            "(LOWER(financial_entries.description) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(COALESCE(financial_entries.notes, '')) LIKE LOWER({pattern}) ESCAPE '!'
              OR financial_entries.supplier_id IN (
                  SELECT id FROM suppliers
                  WHERE LOWER(name) LIKE LOWER({pattern}) ESCAPE '!'
                     OR LOWER(COALESCE(trade_name, '')) LIKE LOWER({pattern}) ESCAPE '!'
              )
              OR financial_entries.customer_id IN (
                  SELECT id FROM customers WHERE LOWER(name) LIKE LOWER({pattern}) ESCAPE '!'
              ))"
        ));
    }

    let entries = match status_filter {
        "pending" | "overdue" => query
            .order_by(FinancialEntry::due_date.asc())
            .order_by(FinancialEntry::id.asc())
            .paginate(15)
            .await?
            .appends(&filters),
        _ => query
            .order_by(FinancialEntry::due_date.desc())
            .order_by(FinancialEntry::id.desc())
            .paginate(15)
            .await?
            .appends(&filters),
    };

    let summary = compute_summary_cards(entry_type, today).await?;

    let expected_kind = match entry_type {
        FinancialEntryType::Payable => FinancialKind::Despesa,
        FinancialEntryType::Receivable => FinancialKind::Receita,
    };

    let form_categories = FinancialCategory::query()
        .filter(FinancialCategory::active.eq(true) & FinancialCategory::kind.eq(expected_kind))
        .order_by(FinancialCategory::name)
        .get()
        .await?;

    let all_categories = FinancialCategory::query()
        .order_by(FinancialCategory::name)
        .get()
        .await?;

    let suppliers = if entry_type == FinancialEntryType::Payable {
        Supplier::query().order_by(Supplier::name).get().await?
    } else {
        Vec::new()
    };

    let customers = if entry_type == FinancialEntryType::Receivable {
        Customer::query().order_by(Customer::name).get().await?
    } else {
        Vec::new()
    };

    Ok(inertia::render(
        "Finance/Entries/Index",
        props! {
            entry_type,
            entries,
            summary,
            form_categories,
            all_categories,
            suppliers,
            customers,
            filters,
            today,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<CreateFinancialEntryInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let category = FinancialCategory::find(form.category_id).await?;
    let Some(category) = category else {
        invalid!(category_id => "Categoria financeira não encontrada.");
    };
    if !category.active {
        invalid!(category_id => "Categoria financeira inativa não pode ser utilizada.");
    }

    if let Some(supplier_id) = form.supplier_id
        && Supplier::find(supplier_id).await?.is_none()
    {
        invalid!(supplier_id => "Fornecedor não encontrado.");
    }

    if let Some(customer_id) = form.customer_id
        && Customer::find(customer_id).await?.is_none()
    {
        invalid!(customer_id => "Cliente não encontrado.");
    }

    if form.mark_as_paid && form.installments > 1 {
        invalid!(installments => "Lançamento já liquidado deve possuir apenas 1 parcela.");
    }

    let description = form.description.trim().to_string();
    let notes = normalize_optional(form.notes);
    let interval_days = form.interval_days.unwrap_or(30);
    let supplier_id = if form.entry_type == FinancialEntryType::Payable {
        form.supplier_id
    } else {
        None
    };
    let customer_id = if form.entry_type == FinancialEntryType::Receivable {
        form.customer_id
    } else {
        None
    };

    let created_count = db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let created_ids: Vec<i64> = if form.mark_as_paid {
            let entry = create_entry(CreateEntryCmd {
                entry_type: form.entry_type,
                category_id: category.id,
                description: description.clone(),
                customer_id,
                supplier_id,
                sale_id: None,
                purchase_order_id: None,
                cash_session_id: None,
                user_id: user.id,
                payment_method: form.payment_method,
                installment_number: 1,
                installment_total: 1,
                amount_cents: form.amount_cents,
                paid_cents: form.amount_cents,
                status: FinancialEntryStatus::Paid,
                competence_date: form.competence_date,
                due_date: form.due_date,
                paid_at: Some(now),
                paid_by: Some(user.id),
                notes: notes.clone(),
            })
            .await?;
            vec![entry.id]
        } else {
            let entries = create_installments(CreateInstallmentsCmd {
                entry_type: form.entry_type,
                category_id: category.id,
                description_prefix: description.clone(),
                customer_id,
                supplier_id,
                sale_id: None,
                purchase_order_id: None,
                cash_session_id: None,
                user_id: user.id,
                payment_method: form.payment_method,
                total_cents: form.amount_cents,
                installments: form.installments,
                competence_date: form.competence_date,
                first_due_date: form.due_date,
                interval_days,
                notes: notes.clone(),
            })
            .await?;
            entries.into_iter().map(|e| e.id).collect()
        };

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.entry.created".to_string(),
            entity_type: "financial_entry".to_string(),
            entity_id: created_ids.first().copied(),
            summary: format!(
                "Lançamento {} criado: {} ({} parcela(s))",
                entry_type_label(form.entry_type),
                description,
                created_ids.len()
            ),
            metadata: Some(json!({
                "entry_type": form.entry_type,
                "category_id": category.id,
                "amount_cents": form.amount_cents,
                "installments": created_ids.len(),
                "mark_as_paid": form.mark_as_paid,
                "entry_ids": created_ids,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(created_ids.len())
    })
    .await?;

    let toast = if created_count > 1 {
        format!("{created_count} parcelas lançadas com sucesso.")
    } else {
        "Lançamento financeiro criado com sucesso.".to_string()
    };
    inertia::flash("toast", toast)?;

    Ok(Redirect::to(list_path_for(form.entry_type)))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    input: ValidRequest<UpdateFinancialEntryInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let entry = FinancialEntry::find_or_fail(id).await?;
    if entry.status != FinancialEntryStatus::Pending {
        laravel::abort!(409, "Apenas lançamentos pendentes podem ser editados.");
    }

    let category = FinancialCategory::find(form.category_id).await?;
    let Some(category) = category else {
        invalid!(category_id => "Categoria financeira não encontrada.");
    };
    if !category.active && category.id != entry.category_id {
        invalid!(category_id => "Categoria financeira inativa não pode ser selecionada.");
    }

    if let Some(supplier_id) = form.supplier_id
        && Supplier::find(supplier_id).await?.is_none()
    {
        invalid!(supplier_id => "Fornecedor não encontrado.");
    }

    if let Some(customer_id) = form.customer_id
        && Customer::find(customer_id).await?.is_none()
    {
        invalid!(customer_id => "Cliente não encontrado.");
    }

    let description = form.description.trim().to_string();
    let notes = normalize_optional(form.notes);
    let supplier_id = if entry.entry_type == FinancialEntryType::Payable {
        form.supplier_id
    } else {
        None
    };
    let customer_id = if entry.entry_type == FinancialEntryType::Receivable {
        form.customer_id
    } else {
        None
    };

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE financial_entries
             SET category_id = {category.id},
                 description = {description},
                 supplier_id = {supplier_id},
                 customer_id = {customer_id},
                 amount_cents = {form.amount_cents},
                 competence_date = {form.competence_date},
                 due_date = {form.due_date},
                 payment_method = {form.payment_method},
                 notes = {notes},
                 updated_at = {now}
             WHERE id = {id} AND status = 'pending'"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Apenas lançamentos pendentes podem ser editados.");
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.entry.updated".to_string(),
            entity_type: "financial_entry".to_string(),
            entity_id: Some(id),
            summary: format!("Lançamento financeiro #{id} atualizado: {description}"),
            metadata: Some(json!({
                "category_id": category.id,
                "amount_cents": form.amount_cents,
                "due_date": form.due_date,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Lançamento financeiro atualizado com sucesso.")?;
    Ok(Redirect::to(list_path_for(entry.entry_type)))
}

pub async fn settle(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    input: ValidRequest<SettleFinancialEntryInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());
    let user_id = user.id;

    let entry = FinancialEntry::find_or_fail(id).await?;
    let payment_method = form.payment_method.or(entry.payment_method);
    let extra_notes = normalize_optional(form.notes);
    let merged_notes = match (&entry.notes, extra_notes) {
        (Some(existing), Some(extra)) if !existing.trim().is_empty() => Some(format!("{existing}\n{extra}")),
        (_, Some(extra)) => Some(extra),
        (existing, None) => existing.clone(),
    };

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE financial_entries
             SET status = 'paid',
                 paid_cents = amount_cents,
                 paid_at = {now},
                 paid_by = {user_id},
                 payment_method = {payment_method},
                 notes = {merged_notes},
                 updated_at = {now}
             WHERE id = {id} AND status = 'pending'"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Este lançamento já foi baixado ou cancelado.");
        }

        record_audit(AuditCmd {
            user_id: Some(user_id),
            action: "finance.entry.settled".to_string(),
            entity_type: "financial_entry".to_string(),
            entity_id: Some(id),
            summary: format!("Baixa registrada no lançamento #{id}: {}", entry.description),
            metadata: Some(json!({
                "entry_type": entry.entry_type,
                "amount_cents": entry.amount_cents,
                "payment_method": payment_method,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    let message = match entry.entry_type {
        FinancialEntryType::Payable => "Pagamento registrado com sucesso.",
        FinancialEntryType::Receivable => "Recebimento registrado com sucesso.",
    };
    inertia::flash("toast", message)?;
    Ok(Redirect::to(list_path_for(entry.entry_type)))
}

pub async fn cancel(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    request: Request,
) -> laravel::Result<Redirect> {
    let ip_address = Some(request.ip().to_string());
    let entry = FinancialEntry::find_or_fail(id).await?;

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE financial_entries
             SET status = 'cancelled', updated_at = {now}
             WHERE id = {id} AND status = 'pending'"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Apenas lançamentos pendentes podem ser cancelados.");
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.entry.cancelled".to_string(),
            entity_type: "financial_entry".to_string(),
            entity_id: Some(id),
            summary: format!("Lançamento financeiro #{id} cancelado: {}", entry.description),
            metadata: Some(json!({
                "entry_type": entry.entry_type,
                "amount_cents": entry.amount_cents,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Lançamento cancelado com sucesso.")?;
    Ok(Redirect::to(list_path_for(entry.entry_type)))
}

async fn compute_summary_cards(entry_type: FinancialEntryType, today: Date) -> laravel::Result<EntrySummaryCards> {
    let in_7_days = today.plus(7.days());
    let now = laravel::now();
    let month_start = now.first_of_month()?.start_of_day()?.timestamp();
    let next_month_start = now
        .last_of_month()?
        .date()
        .plus(1.day())
        .at(0, 0, 0, 0)
        .in_tz("UTC")?
        .timestamp();

    let open = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_cents), 0) AS total
         FROM financial_entries
         WHERE entry_type = {entry_type} AND status = 'pending'"
    )
    .select_one()
    .await?;

    let overdue = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_cents), 0) AS total
         FROM financial_entries
         WHERE entry_type = {entry_type} AND status = 'pending' AND due_date < {today}"
    )
    .select_one()
    .await?;

    let due_7d = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount_cents), 0) AS total
         FROM financial_entries
         WHERE entry_type = {entry_type}
           AND status = 'pending'
           AND due_date >= {today}
           AND due_date <= {in_7_days}"
    )
    .select_one()
    .await?;

    let paid_month = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(paid_cents), 0) AS total
         FROM financial_entries
         WHERE entry_type = {entry_type}
           AND status = 'paid'
           AND paid_at >= {month_start}
           AND paid_at < {next_month_start}"
    )
    .select_one()
    .await?;

    Ok(EntrySummaryCards {
        open_count: open.as_ref().map(|r| r.try_get::<i64>("cnt")).transpose()?.unwrap_or(0),
        open_total_cents: open
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
        overdue_count: overdue
            .as_ref()
            .map(|r| r.try_get::<i64>("cnt"))
            .transpose()?
            .unwrap_or(0),
        overdue_total_cents: overdue
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
        due_7d_count: due_7d
            .as_ref()
            .map(|r| r.try_get::<i64>("cnt"))
            .transpose()?
            .unwrap_or(0),
        due_7d_total_cents: due_7d
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
        paid_month_count: paid_month
            .as_ref()
            .map(|r| r.try_get::<i64>("cnt"))
            .transpose()?
            .unwrap_or(0),
        paid_month_total_cents: paid_month
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
    })
}

fn list_path_for(entry_type: FinancialEntryType) -> &'static str {
    match entry_type {
        FinancialEntryType::Payable => "/financeiro/contas-pagar",
        FinancialEntryType::Receivable => "/financeiro/contas-receber",
    }
}

fn entry_type_label(entry_type: FinancialEntryType) -> &'static str {
    match entry_type {
        FinancialEntryType::Payable => "a pagar",
        FinancialEntryType::Receivable => "a receber",
    }
}

fn normalize_optional(value: Option<String>) -> Option<String> {
    value.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn like_pattern(term: &str) -> String {
    let escaped = term.replace('!', "!!").replace('%', "!%").replace('_', "!_");
    format!("%{escaped}%")
}
