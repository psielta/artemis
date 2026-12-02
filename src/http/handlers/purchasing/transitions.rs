use laravel::db;
use laravel::inertia;
use laravel::prelude::*;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::models::{PurchaseOrder, PurchaseStatus, Role, User};

pub async fn mark_ordered(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    request: Request,
) -> laravel::Result<Redirect> {
    let ip_address = Some(request.ip().to_string());
    let order = PurchaseOrder::find_or_fail(id).await?;
    let code = order.code.clone();

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = db::query!(
            "UPDATE purchase_orders
             SET status = 'ordered', updated_at = {now}
             WHERE id = {id} AND status = 'draft'"
        )
        .update()
        .await?;

        if affected != 1 {
            laravel::abort!(409, "Apenas pedidos em rascunho podem ser marcados como enviados.");
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "purchase.ordered".to_string(),
            entity_type: "purchase_order".to_string(),
            entity_id: Some(id),
            summary: format!("Pedido de compra {code} marcado como enviado"),
            metadata: Some(json!({ "code": code })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Pedido {code} marcado como enviado ao fornecedor."))?;
    Ok(Redirect::to(format!("/compras/{id}")))
}

pub async fn cancel(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    request: Request,
) -> laravel::Result<Redirect> {
    let ip_address = Some(request.ip().to_string());
    let order = PurchaseOrder::find_or_fail(id).await?;

    if matches!(order.status, PurchaseStatus::Received | PurchaseStatus::Cancelled) {
        laravel::abort!(409, "Este pedido não pode mais ser cancelado.");
    }

    if order.status == PurchaseStatus::Ordered && !matches!(user.role, Role::Admin | Role::Gerente) {
        laravel::abort!(
            403,
            "Apenas administradores ou gerentes podem cancelar um pedido já enviado."
        );
    }

    let code = order.code.clone();
    let can_cancel_ordered = matches!(user.role, Role::Admin | Role::Gerente);

    db::transaction(async |_| {
        let now = laravel::now().timestamp();
        let affected = if can_cancel_ordered {
            db::query!(
                "UPDATE purchase_orders
                 SET status = 'cancelled', updated_at = {now}
                 WHERE id = {id} AND status IN ('draft', 'ordered')"
            )
            .update()
            .await?
        } else {
            db::query!(
                "UPDATE purchase_orders
                 SET status = 'cancelled', updated_at = {now}
                 WHERE id = {id} AND status = 'draft'"
            )
            .update()
            .await?
        };

        if affected != 1 {
            let current = PurchaseOrder::find_or_fail(id).await?;
            if current.status == PurchaseStatus::Ordered && !can_cancel_ordered {
                laravel::abort!(
                    403,
                    "Apenas administradores ou gerentes podem cancelar um pedido já enviado."
                );
            }
            laravel::abort!(409, "Este pedido não pode mais ser cancelado.");
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "purchase.cancelled".to_string(),
            entity_type: "purchase_order".to_string(),
            entity_id: Some(id),
            summary: format!("Pedido de compra {code} cancelado"),
            metadata: Some(json!({ "code": code, "previous_status": order.status })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Pedido {code} cancelado."))?;
    Ok(Redirect::to(format!("/compras/{id}")))
}
