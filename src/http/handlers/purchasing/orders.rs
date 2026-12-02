use std::collections::{HashMap, HashSet};

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::{InvalidInput, ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::codes;
use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::money::{line_cost_cents, validate_quantity_for_unit, weighted_avg_cost};
use crate::domain::settings::current_company_settings;
use crate::models::{
    CostMethod, FinancialEntry, Product, PurchaseItem, PurchaseOrder, PurchaseStatus, Role, Supplier, User,
};

#[laravel::query]
#[derive(Serialize)]
pub struct PurchaseFilters {
    pub status: Option<String>,
    pub supplier_id: Option<i64>,
    pub search: Option<String>,
}

#[laravel::input]
pub struct PurchaseItemInput {
    #[validate(required, min_value(1))]
    pub product_id: i64,
    #[validate(required, min_value(1))]
    pub quantity_milli: i64,
    #[validate(required, min_value(1))]
    pub unit_cost_cents: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct SavePurchaseOrderInput {
    #[validate(required, min_value(1))]
    pub supplier_id: i64,
    #[validate(max_length(64))]
    pub invoice_number: Option<String>,
    #[validate(required)]
    pub issue_date: Date,
    #[validate(required)]
    pub due_date: Date,
    #[validate(required, min_value(1), max_value(12))]
    pub installments: i32,
    pub status: Option<PurchaseStatus>,
    #[validate(max_length(2000))]
    pub notes: Option<String>,
    #[validate(required, min_items(1), max_items(200))]
    pub items: Vec<PurchaseItemInput>,
}

#[derive(Serialize)]
struct PurchaseKpis {
    open_total_cents: i64,
    open_count: i64,
    received_month_total_cents: i64,
    received_month_count: i64,
}

#[derive(Serialize)]
struct PurchaseCostPreview {
    purchase_item_id: i64,
    product_id: i64,
    current_stock_milli: i64,
    projected_stock_milli: i64,
    current_cost_cents: i64,
    projected_cost_cents: i64,
    delta_cost_cents: i64,
}

#[derive(Serialize)]
struct PurchaseCapabilities {
    can_edit: bool,
    can_order: bool,
    can_receive: bool,
    can_cancel: bool,
}

struct ValidatedItem {
    product_id: i64,
    quantity_milli: i64,
    unit_cost_cents: i64,
    line_total_cents: i64,
}

pub async fn index(Query(filters): Query<PurchaseFilters>) -> laravel::Result<Page> {
    let mut query = PurchaseOrder::query().with((PurchaseOrder::supplier, PurchaseOrder::user, PurchaseOrder::items));

    if let Some(status_raw) = filters.status.as_deref().map(str::trim).filter(|s| !s.is_empty())
        && status_raw != "all"
        && let Some(status) = parse_purchase_status(status_raw)
    {
        query = query.filter(PurchaseOrder::status.eq(status));
    }

    if let Some(supplier_id) = filters.supplier_id
        && supplier_id > 0
    {
        query = query.filter(PurchaseOrder::supplier_id.eq(supplier_id));
    }

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = like_pattern(search);
        query = query.filter(db::raw!(
            "(LOWER(purchase_orders.code) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(COALESCE(purchase_orders.invoice_number, '')) LIKE LOWER({pattern}) ESCAPE '!'
              OR purchase_orders.supplier_id IN (
                  SELECT id FROM suppliers
                  WHERE LOWER(name) LIKE LOWER({pattern}) ESCAPE '!'
                     OR LOWER(COALESCE(trade_name, '')) LIKE LOWER({pattern}) ESCAPE '!'
              ))"
        ));
    }

    let orders = query
        .order_by(PurchaseOrder::issue_date.desc())
        .order_by(PurchaseOrder::id.desc())
        .paginate(15)
        .await?
        .appends(&filters);

    let now = laravel::now();
    let month_start = now.first_of_month()?.start_of_day()?.timestamp();
    let next_month_start = now
        .last_of_month()?
        .date()
        .plus(1.day())
        .at(0, 0, 0, 0)
        .in_tz("UTC")?
        .timestamp();

    let open_row = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(total_cents), 0) AS total
         FROM purchase_orders
         WHERE status IN ('draft', 'ordered')"
    )
    .select_one()
    .await?;

    let received_row = db::query!(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(total_cents), 0) AS total
         FROM purchase_orders
         WHERE status = 'received'
           AND received_at >= {month_start}
           AND received_at < {next_month_start}"
    )
    .select_one()
    .await?;

    let kpis = PurchaseKpis {
        open_count: open_row
            .as_ref()
            .map(|r| r.try_get::<i64>("cnt"))
            .transpose()?
            .unwrap_or(0),
        open_total_cents: open_row
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
        received_month_count: received_row
            .as_ref()
            .map(|r| r.try_get::<i64>("cnt"))
            .transpose()?
            .unwrap_or(0),
        received_month_total_cents: received_row
            .as_ref()
            .map(|r| r.try_get::<i64>("total"))
            .transpose()?
            .unwrap_or(0),
    };

    let suppliers = Supplier::query().order_by(Supplier::name).get().await?;

    Ok(inertia::render(
        "Purchasing/Index",
        props! {
            orders,
            kpis,
            suppliers,
            filters,
        },
    ))
}

pub async fn create() -> laravel::Result<Page> {
    let suppliers = Supplier::query()
        .filter(Supplier::active.eq(true))
        .order_by(Supplier::name)
        .get()
        .await?;

    let products = Product::query()
        .filter(Product::active.eq(true))
        .order_by(Product::name)
        .get()
        .await?;

    let settings = current_company_settings().await?;
    let today = laravel::time::today();

    Ok(inertia::render(
        "Purchasing/Form",
        props! {
            order => None::<PurchaseOrder>,
            suppliers,
            products,
            today,
            cost_method => settings.cost_method,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<SavePurchaseOrderInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let initial_status = match form.status.unwrap_or(PurchaseStatus::Draft) {
        PurchaseStatus::Draft => PurchaseStatus::Draft,
        PurchaseStatus::Ordered => PurchaseStatus::Ordered,
        PurchaseStatus::Received | PurchaseStatus::Cancelled => {
            invalid!(status => "Um novo pedido só pode iniciar como rascunho ou pedido enviado.");
        }
    };

    let supplier = Supplier::find(form.supplier_id).await?;
    let Some(supplier) = supplier else {
        invalid!(supplier_id => "Fornecedor não encontrado.");
    };
    if !supplier.active {
        invalid!(supplier_id => "Fornecedor inativo não pode receber novos pedidos de compra.");
    }

    let (validated_items, total_cents) = validate_purchase_items(&form.items).await?;
    let invoice_number = normalize_optional(form.invoice_number);
    let notes = normalize_optional(form.notes);

    let (order_id, code) = db::transaction(async |_| {
        let order = create!(PurchaseOrder {
            code: codes::temp_code("CMP"),
            supplier_id: supplier.id,
            user_id: user.id,
            received_by: None::<i64>,
            invoice_number: invoice_number.clone(),
            status: initial_status,
            issue_date: form.issue_date,
            due_date: form.due_date,
            received_at: None::<laravel::time::Timestamp>,
            total_cents,
            installments: form.installments,
            notes: notes.clone(),
        })
        .await?;

        let code = codes::assign_purchase_code(order.id).await?;

        for item in &validated_items {
            create!(PurchaseItem {
                purchase_order_id: order.id,
                product_id: item.product_id,
                quantity_milli: item.quantity_milli,
                unit_cost_cents: item.unit_cost_cents,
                line_total_cents: item.line_total_cents,
                previous_cost_cents: None::<i64>,
                new_cost_cents: None::<i64>,
            })
            .await?;
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "purchase.created".to_string(),
            entity_type: "purchase_order".to_string(),
            entity_id: Some(order.id),
            summary: format!("Pedido de compra {code} criado ({} itens)", validated_items.len()),
            metadata: Some(json!({
                "code": code,
                "supplier_id": supplier.id,
                "total_cents": total_cents,
                "installments": form.installments,
                "status": initial_status,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok((order.id, code))
    })
    .await?;

    inertia::flash("toast", format!("Pedido de compra {code} criado com sucesso."))?;
    Ok(Redirect::to(format!("/compras/{order_id}")))
}

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<i64>) -> laravel::Result<Page> {
    let order = PurchaseOrder::query()
        .with((
            PurchaseOrder::supplier,
            PurchaseOrder::user,
            PurchaseOrder::receiver,
            PurchaseOrder::items.with(PurchaseItem::product),
        ))
        .find_or_fail(id)
        .await?;

    let settings = current_company_settings().await?;
    let cost_previews = build_cost_previews(&order, settings.cost_method);

    let payables = FinancialEntry::query()
        .with(FinancialEntry::category)
        .filter(FinancialEntry::purchase_order_id.eq(order.id))
        .order_by(FinancialEntry::installment_number)
        .order_by(FinancialEntry::id)
        .get()
        .await?;

    let capabilities = PurchaseCapabilities {
        can_edit: matches!(order.status, PurchaseStatus::Draft | PurchaseStatus::Ordered),
        can_order: order.status == PurchaseStatus::Draft,
        can_receive: matches!(order.status, PurchaseStatus::Draft | PurchaseStatus::Ordered),
        can_cancel: match order.status {
            PurchaseStatus::Draft => true,
            PurchaseStatus::Ordered => matches!(user.role, Role::Admin | Role::Gerente),
            PurchaseStatus::Received | PurchaseStatus::Cancelled => false,
        },
    };

    Ok(inertia::render(
        "Purchasing/Show",
        props! {
            order,
            cost_method => settings.cost_method,
            cost_previews,
            payables,
            capabilities,
            today => laravel::time::today(),
        },
    ))
}

pub async fn edit(Params(id): Params<i64>) -> laravel::Result<Response> {
    let order = PurchaseOrder::query()
        .with((
            PurchaseOrder::supplier,
            PurchaseOrder::items.with(PurchaseItem::product),
        ))
        .find_or_fail(id)
        .await?;

    if !matches!(order.status, PurchaseStatus::Draft | PurchaseStatus::Ordered) {
        inertia::flash("error", "Pedidos recebidos ou cancelados não podem ser editados.")?;
        return Ok(Redirect::to(format!("/compras/{id}")).into_response());
    }

    let order_product_ids: Vec<i64> = order.items.iter().map(|item| item.product_id).collect();
    let suppliers = Supplier::query()
        .filter(Supplier::active.eq(true) | Supplier::id.eq(order.supplier_id))
        .order_by(Supplier::name)
        .get()
        .await?;

    let products = if order_product_ids.is_empty() {
        Product::query()
            .filter(Product::active.eq(true))
            .order_by(Product::name)
            .get()
            .await?
    } else {
        Product::query()
            .filter(Product::active.eq(true) | Product::id.is_in(&order_product_ids))
            .order_by(Product::name)
            .get()
            .await?
    };

    let settings = current_company_settings().await?;
    let today = laravel::time::today();

    Ok(inertia::render(
        "Purchasing/Form",
        props! {
            order => Some(order),
            suppliers,
            products,
            today,
            cost_method => settings.cost_method,
        },
    )
    .into_response())
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    input: ValidRequest<SavePurchaseOrderInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let existing = PurchaseOrder::find_or_fail(id).await?;
    if !matches!(existing.status, PurchaseStatus::Draft | PurchaseStatus::Ordered) {
        laravel::abort!(409, "Apenas pedidos em rascunho ou enviados podem ser editados.");
    }

    let next_status = match form.status.unwrap_or(existing.status) {
        PurchaseStatus::Draft if existing.status == PurchaseStatus::Draft => PurchaseStatus::Draft,
        PurchaseStatus::Ordered => PurchaseStatus::Ordered,
        PurchaseStatus::Draft => existing.status,
        PurchaseStatus::Received | PurchaseStatus::Cancelled => {
            invalid!(status => "Use as ações específicas para receber ou cancelar o pedido.");
        }
    };

    let supplier = Supplier::find(form.supplier_id).await?;
    let Some(supplier) = supplier else {
        invalid!(supplier_id => "Fornecedor não encontrado.");
    };
    if !supplier.active && supplier.id != existing.supplier_id {
        invalid!(supplier_id => "Fornecedor inativo não pode ser selecionado.");
    }

    let (validated_items, total_cents) = validate_purchase_items(&form.items).await?;
    let invoice_number = normalize_optional(form.invoice_number);
    let notes = normalize_optional(form.notes);
    let code = existing.code.clone();

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE purchase_orders
             SET supplier_id = {supplier.id},
                 invoice_number = {invoice_number},
                 status = {next_status},
                 issue_date = {form.issue_date},
                 due_date = {form.due_date},
                 total_cents = {total_cents},
                 installments = {form.installments},
                 notes = {notes},
                 updated_at = {now}
             WHERE id = {id} AND status IN ('draft', 'ordered')"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Este pedido não pode mais ser editado.");
        }

        db::query!("DELETE FROM purchase_items WHERE purchase_order_id = {id}")
            .delete()
            .await?;

        for item in &validated_items {
            create!(PurchaseItem {
                purchase_order_id: id,
                product_id: item.product_id,
                quantity_milli: item.quantity_milli,
                unit_cost_cents: item.unit_cost_cents,
                line_total_cents: item.line_total_cents,
                previous_cost_cents: None::<i64>,
                new_cost_cents: None::<i64>,
            })
            .await?;
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "purchase.updated".to_string(),
            entity_type: "purchase_order".to_string(),
            entity_id: Some(id),
            summary: format!("Pedido de compra {code} atualizado"),
            metadata: Some(json!({
                "code": code,
                "supplier_id": supplier.id,
                "total_cents": total_cents,
                "installments": form.installments,
                "status": next_status,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Pedido de compra {code} atualizado com sucesso."))?;
    Ok(Redirect::to(format!("/compras/{id}")))
}

async fn validate_purchase_items(items: &[PurchaseItemInput]) -> laravel::Result<(Vec<ValidatedItem>, i64)> {
    if items.is_empty() {
        invalid!(items => "Adicione pelo menos um item ao pedido de compra.");
    }

    let unique_ids: Vec<i64> = items
        .iter()
        .map(|i| i.product_id)
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    let products: HashMap<i64, Product> = Product::query()
        .filter(Product::id.is_in(&unique_ids))
        .get()
        .await?
        .into_iter()
        .map(|p| (p.id, p))
        .collect();

    let mut validated = Vec::with_capacity(items.len());
    let mut total_i128: i128 = 0;
    let mut errors = InvalidInput::new();

    for (idx, item) in items.iter().enumerate() {
        let Some(product) = products.get(&item.product_id) else {
            errors.add(format!("items.{idx}.product_id"), "Produto não encontrado.");
            continue;
        };

        if !product.active {
            errors.add(
                format!("items.{idx}.product_id"),
                format!("Produto inativo não pode ser comprado: {}.", product.name),
            );
            continue;
        }

        if let Err(err) = validate_quantity_for_unit(product.unit, item.quantity_milli) {
            errors.add(format!("items.{idx}.quantity_milli"), err.to_string());
            continue;
        }

        if item.unit_cost_cents <= 0 {
            errors.add(
                format!("items.{idx}.unit_cost_cents"),
                "O custo unitário deve ser maior que zero.",
            );
            continue;
        }

        let line_total = line_cost_cents(item.quantity_milli, item.unit_cost_cents)?;
        if line_total <= 0 {
            errors.add(
                format!("items.{idx}.unit_cost_cents"),
                "O subtotal do item deve ser maior que zero.",
            );
            continue;
        }

        total_i128 += line_total as i128;
        validated.push(ValidatedItem {
            product_id: product.id,
            quantity_milli: item.quantity_milli,
            unit_cost_cents: item.unit_cost_cents,
            line_total_cents: line_total,
        });
    }

    if !errors.is_empty() {
        return Err(errors.into());
    }

    let total_cents = i64::try_from(total_i128).map_err(|_| laravel::abort_with(422, "Total da compra inválido."))?;

    Ok((validated, total_cents))
}

fn build_cost_previews(order: &PurchaseOrder, cost_method: CostMethod) -> Vec<PurchaseCostPreview> {
    if order.status == PurchaseStatus::Received {
        return order
            .items
            .iter()
            .map(|item| {
                let prev = item.previous_cost_cents.unwrap_or(0);
                let next = item.new_cost_cents.unwrap_or(prev);
                PurchaseCostPreview {
                    purchase_item_id: item.id,
                    product_id: item.product_id,
                    current_stock_milli: item.product.stock_milli,
                    projected_stock_milli: item.product.stock_milli,
                    current_cost_cents: prev,
                    projected_cost_cents: next,
                    delta_cost_cents: next - prev,
                }
            })
            .collect();
    }

    let mut running: HashMap<i64, (i64, i64)> = HashMap::new();
    let mut previews = Vec::with_capacity(order.items.len());

    for item in &order.items {
        let (stock_milli, cost_cents) = running
            .get(&item.product_id)
            .copied()
            .unwrap_or((item.product.stock_milli, item.product.cost_price_cents));

        let next_cost = match cost_method {
            CostMethod::WeightedAvg => {
                weighted_avg_cost(stock_milli, cost_cents, item.quantity_milli, item.unit_cost_cents)
                    .unwrap_or(item.unit_cost_cents)
            }
            CostMethod::LastCost => item.unit_cost_cents,
        };
        let next_stock = stock_milli + item.quantity_milli;

        running.insert(item.product_id, (next_stock, next_cost));

        previews.push(PurchaseCostPreview {
            purchase_item_id: item.id,
            product_id: item.product_id,
            current_stock_milli: stock_milli,
            projected_stock_milli: next_stock,
            current_cost_cents: cost_cents,
            projected_cost_cents: next_cost,
            delta_cost_cents: next_cost - cost_cents,
        });
    }

    previews
}

fn parse_purchase_status(value: &str) -> Option<PurchaseStatus> {
    match value {
        "draft" => Some(PurchaseStatus::Draft),
        "ordered" => Some(PurchaseStatus::Ordered),
        "received" => Some(PurchaseStatus::Received),
        "cancelled" => Some(PurchaseStatus::Cancelled),
        _ => None,
    }
}

fn normalize_optional(value: Option<String>) -> Option<String> {
    value.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn like_pattern(term: &str) -> String {
    let escaped = term.replace('!', "!!").replace('%', "!%").replace('_', "!_");
    format!("%{escaped}%")
}
