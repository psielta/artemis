use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};
use serde::{Deserialize, Serialize};

use crate::models::{Product, Role, Supplier, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum PurchaseStatus {
    Draft,
    Ordered,
    Received,
    Cancelled,
}

#[model]
pub struct PurchaseOrder {
    pub id: i64,
    pub code: String,
    pub supplier_id: i64,
    pub user_id: i64,
    pub received_by: Option<i64>,
    pub invoice_number: Option<String>,
    #[default]
    pub status: PurchaseStatus,
    pub issue_date: Date,
    pub due_date: Date,
    pub received_at: Option<Timestamp>,
    #[default]
    pub total_cents: i64,
    #[default]
    pub installments: i32,
    pub notes: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub supplier: BelongsTo<Supplier>,
    #[belongs_to]
    pub user: BelongsTo<User>,
    #[belongs_to(foreign_key = "received_by")]
    pub receiver: BelongsTo<Option<User>>,
    #[has_many]
    pub items: HasMany<PurchaseItem>,
}

pub struct PurchaseOrderPolicy;

#[policy]
impl PurchaseOrderPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_manage_purchases()
    }

    pub fn view(user: &User, _order: &PurchaseOrder) -> bool {
        user.can_manage_purchases()
    }

    pub fn create(user: &User) -> bool {
        user.can_manage_purchases()
    }

    pub fn update(user: &User, order: &PurchaseOrder) -> bool {
        user.can_manage_purchases() && matches!(order.status, PurchaseStatus::Draft | PurchaseStatus::Ordered)
    }

    pub fn receive(user: &User, order: &PurchaseOrder) -> bool {
        user.can_manage_purchases() && matches!(order.status, PurchaseStatus::Draft | PurchaseStatus::Ordered)
    }

    pub fn cancel(user: &User, order: &PurchaseOrder) -> bool {
        if !user.can_manage_purchases() {
            return false;
        }
        match order.status {
            PurchaseStatus::Draft => true,
            PurchaseStatus::Ordered => matches!(user.role, Role::Admin | Role::Gerente),
            PurchaseStatus::Received | PurchaseStatus::Cancelled => false,
        }
    }
}

#[model]
pub struct PurchaseItem {
    pub id: i64,
    pub purchase_order_id: i64,
    pub product_id: i64,
    pub quantity_milli: i64,
    pub unit_cost_cents: i64,
    pub line_total_cents: i64,
    pub previous_cost_cents: Option<i64>,
    pub new_cost_cents: Option<i64>,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub purchase_order: BelongsTo<PurchaseOrder>,
    #[belongs_to]
    pub product: BelongsTo<Product>,
}
