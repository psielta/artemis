use laravel::auth::policy;
use laravel::model::{BelongsTo, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{Product, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum StockMovementType {
    Entrada,
    Saida,
    Ajuste,
    Venda,
    EstornoVenda,
    Compra,
}

#[model]
pub struct StockMovement {
    pub id: i64,
    pub product_id: i64,
    pub user_id: i64,
    pub movement_type: StockMovementType,
    pub quantity_delta_milli: i64,
    pub balance_before_milli: i64,
    pub balance_after_milli: i64,
    #[default]
    pub unit_cost_cents: i64,
    pub reference_type: Option<String>,
    pub reference_id: Option<i64>,
    pub document_number: Option<String>,
    pub reason: String,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub product: BelongsTo<Product>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}

pub struct StockMovementPolicy;

#[policy]
impl StockMovementPolicy {
    pub fn view_any(user: &User) -> bool {
        user.active
    }

    pub fn create(user: &User) -> bool {
        user.can_manage_stock()
    }
}
