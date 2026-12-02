use laravel::db;
use laravel::inertia;
use laravel::prelude::*;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::finance::{
    CreateInstallmentsCmd, SystemCategory, create_installments, resolve_system_category,
};
use crate::domain::ledger::stock::{MoveStockCmd, record_movement};
use crate::domain::money::{validate_quantity_for_unit, weighted_avg_cost};
use crate::domain::settings::current_company_settings;
use crate::models::{CostMethod, FinancialEntryType, Product, PurchaseItem, PurchaseOrder, StockMovementType, User};

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    request: Request,
) -> laravel::Result<Redirect> {
    let user_id = user.id;
    let ip_address = Some(request.ip().to_string());

    let code = db::transaction_with_attempts(3, async |_| {
        let order = PurchaseOrder::find(id).await?.or_abort(404)?;

        let items = PurchaseItem::query()
            .filter(PurchaseItem::purchase_order_id.eq(order.id))
            .order_by(PurchaseItem::id)
            .get()
            .await?;

        if items.is_empty() {
            laravel::abort!(422, "O pedido de compra não possui itens para receber.");
        }

        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE purchase_orders
             SET status = 'received', received_at = {now}, received_by = {user_id}, updated_at = {now}
             WHERE id = {id} AND status IN ('draft', 'ordered')"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Este pedido de compra já foi recebido ou cancelado.");
        }

        let settings = current_company_settings().await?;
        let doc_number = order
            .invoice_number
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| order.code.clone());

        let mut recomputed_total_i128: i128 = 0;

        for item in &items {
            let product = Product::find(item.product_id).await?.or_abort(404)?;
            validate_quantity_for_unit(product.unit, item.quantity_milli)?;

            let previous_cost_cents = product.cost_price_cents;
            let new_cost_cents = match settings.cost_method {
                CostMethod::WeightedAvg => weighted_avg_cost(
                    product.stock_milli,
                    product.cost_price_cents,
                    item.quantity_milli,
                    item.unit_cost_cents,
                )?,
                CostMethod::LastCost => item.unit_cost_cents,
            };

            let item_id = item.id;
            let product_id = product.id;

            db::query!(
                "UPDATE purchase_items
                 SET previous_cost_cents = {previous_cost_cents}, new_cost_cents = {new_cost_cents}
                 WHERE id = {item_id}"
            )
            .update()
            .await?;

            db::query!(
                "UPDATE products
                 SET cost_price_cents = {new_cost_cents}, updated_at = {now}
                 WHERE id = {product_id}"
            )
            .update()
            .await?;

            record_movement(MoveStockCmd {
                product_id,
                user_id,
                movement_type: StockMovementType::Compra,
                quantity_delta_milli: item.quantity_milli,
                unit_cost_cents: Some(item.unit_cost_cents),
                reference_type: Some("purchase_order".to_string()),
                reference_id: Some(order.id),
                document_number: Some(doc_number.clone()),
                reason: format!("Recebimento da compra {}", order.code),
                allow_inactive: false,
            })
            .await?;

            recomputed_total_i128 += item.line_total_cents as i128;
        }

        let total_cents = if order.total_cents > 0 {
            order.total_cents
        } else {
            i64::try_from(recomputed_total_i128).map_err(|_| laravel::abort_with(422, "Total da compra inválido."))?
        };

        let category = resolve_system_category(SystemCategory::MerchandisePurchase).await?;
        let description_prefix = match order.invoice_number.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(nf) => format!("Compra {} (NF {nf})", order.code),
            None => format!("Compra {}", order.code),
        };

        let payables = create_installments(CreateInstallmentsCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: category.id,
            description_prefix,
            customer_id: None,
            supplier_id: Some(order.supplier_id),
            sale_id: None,
            purchase_order_id: Some(order.id),
            cash_session_id: None,
            user_id,
            payment_method: None,
            total_cents,
            installments: order.installments,
            competence_date: order.issue_date,
            first_due_date: order.due_date,
            interval_days: 30,
            notes: order.notes.clone(),
        })
        .await?;

        let payable_ids: Vec<i64> = payables.iter().map(|entry| entry.id).collect();

        record_audit(AuditCmd {
            user_id: Some(user_id),
            action: "purchase.received".to_string(),
            entity_type: "purchase_order".to_string(),
            entity_id: Some(order.id),
            summary: format!(
                "Recebimento da compra {} concluído ({} itens, {} parcela(s))",
                order.code,
                items.len(),
                payables.len()
            ),
            metadata: Some(json!({
                "code": order.code,
                "supplier_id": order.supplier_id,
                "total_cents": total_cents,
                "installments": order.installments,
                "cost_method": settings.cost_method,
                "payable_ids": payable_ids,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(order.code)
    })
    .await?;

    inertia::flash(
        "toast",
        format!("Pedido {code} recebido! Estoque, custos e contas a pagar atualizados."),
    )?;
    Ok(Redirect::to(format!("/compras/{id}")))
}
