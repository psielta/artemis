use laravel::db;
use laravel::errors::Status;
use laravel::model::create;

use crate::domain::settings::current_company_settings;
use crate::models::{Product, StockMovement, StockMovementType};

#[derive(Debug, thiserror::Error, Status)]
pub enum StockError {
    #[error("A quantidade da movimentação deve ser diferente de zero.")]
    #[status(422)]
    ZeroDelta,

    #[error("Informe o motivo da movimentação de estoque.")]
    #[status(422)]
    EmptyReason,

    #[error("Produto não encontrado.")]
    #[status(404)]
    ProductNotFound(i64),

    #[error("Produto inativo não pode ser movimentado: {product_name}.")]
    #[status(422)]
    InactiveProduct { product_name: String },

    #[error("Estoque insuficiente para {product_name}.")]
    #[status(422)]
    InsufficientStock {
        product_name: String,
        available_milli: i64,
        requested_milli: i64,
    },
}

pub struct MoveStockCmd {
    pub product_id: i64,
    pub user_id: i64,
    pub movement_type: StockMovementType,
    pub quantity_delta_milli: i64,
    pub unit_cost_cents: Option<i64>,
    pub reference_type: Option<String>,
    pub reference_id: Option<i64>,
    pub document_number: Option<String>,
    pub reason: String,
    pub allow_inactive: bool,
}

pub async fn record_movement(cmd: MoveStockCmd) -> laravel::Result<StockMovement> {
    if cmd.quantity_delta_milli == 0 {
        return Err(StockError::ZeroDelta.into());
    }
    if cmd.reason.trim().is_empty() {
        return Err(StockError::EmptyReason.into());
    }

    db::transaction(async |_| {
        let product = Product::find(cmd.product_id)
            .await?
            .ok_or(StockError::ProductNotFound(cmd.product_id))?;

        if !cmd.allow_inactive && !product.active {
            return Err(StockError::InactiveProduct {
                product_name: product.name.clone(),
            }
            .into());
        }

        let settings = current_company_settings().await?;
        let now = laravel::now().timestamp();
        let delta = cmd.quantity_delta_milli;
        let product_id = product.id;

        let updated_row = if delta < 0 && !settings.allow_negative_stock {
            let required = -delta;
            db::query!(
                "UPDATE products
                 SET stock_milli = stock_milli + {delta}, updated_at = {now}
                 WHERE id = {product_id} AND stock_milli >= {required}
                 RETURNING stock_milli"
            )
            .update_returning()
            .await?
        } else {
            db::query!(
                "UPDATE products
                 SET stock_milli = stock_milli + {delta}, updated_at = {now}
                 WHERE id = {product_id}
                 RETURNING stock_milli"
            )
            .update_returning()
            .await?
        };

        let Some(row) = updated_row else {
            return Err(StockError::InsufficientStock {
                product_name: product.name,
                available_milli: product.stock_milli,
                requested_milli: -delta,
            }
            .into());
        };

        let balance_after_milli: i64 = row.try_get("stock_milli")?;
        let balance_before_milli = balance_after_milli - delta;
        let unit_cost_cents = cmd.unit_cost_cents.unwrap_or(product.cost_price_cents);

        let movement = create!(StockMovement {
            product_id,
            user_id: cmd.user_id,
            movement_type: cmd.movement_type,
            quantity_delta_milli: delta,
            balance_before_milli,
            balance_after_milli,
            unit_cost_cents,
            reference_type: cmd.reference_type,
            reference_id: cmd.reference_id,
            document_number: cmd.document_number,
            reason: cmd.reason.trim().to_string(),
            created_at: now,
        })
        .await?;

        Ok(movement)
    })
    .await
}
