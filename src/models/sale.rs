use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{CashSession, Customer, Product, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum SaleStatus {
    Completed,
    Cancelled,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum PaymentMethod {
    Dinheiro,
    Pix,
    CartaoDebito,
    CartaoCredito,
    Crediario,
    Boleto,
    Transferencia,
}

impl PaymentMethod {
    pub fn is_pos_method(self) -> bool {
        matches!(
            self,
            Self::Dinheiro | Self::Pix | Self::CartaoDebito | Self::CartaoCredito | Self::Crediario
        )
    }

    pub fn allows_installments(self) -> bool {
        matches!(self, Self::CartaoCredito | Self::Crediario)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Dinheiro => "dinheiro",
            Self::Pix => "pix",
            Self::CartaoDebito => "cartao_debito",
            Self::CartaoCredito => "cartao_credito",
            Self::Crediario => "crediario",
            Self::Boleto => "boleto",
            Self::Transferencia => "transferencia",
        }
    }
}

#[model]
pub struct Sale {
    pub id: i64,
    pub code: String,
    pub cash_session_id: i64,
    pub user_id: i64,
    pub customer_id: Option<i64>,
    #[default]
    pub status: SaleStatus,
    pub subtotal_cents: i64,
    #[default]
    pub order_discount_cents: i64,
    #[default]
    pub discount_cents: i64,
    pub total_cents: i64,
    #[default]
    pub total_cost_cents: i64,
    pub paid_cents: i64,
    #[default]
    pub change_cents: i64,
    pub notes: Option<String>,
    pub sold_at: Timestamp,
    pub cancelled_at: Option<Timestamp>,
    pub cancelled_by: Option<i64>,
    pub cancel_reason: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub cash_session: BelongsTo<CashSession>,
    #[belongs_to]
    pub user: BelongsTo<User>,
    #[belongs_to]
    pub customer: BelongsTo<Option<Customer>>,
    #[belongs_to(foreign_key = "cancelled_by")]
    pub canceller: BelongsTo<Option<User>>,
    #[has_many]
    pub items: HasMany<SaleItem>,
    #[has_many]
    pub payments: HasMany<SalePayment>,
}

pub struct SalePolicy;

#[policy]
impl SalePolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn view(user: &User, sale: &Sale) -> bool {
        user.is_manager_or_above() || (user.can_use_pos() && sale.user_id == user.id)
    }

    pub fn create(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn cancel(user: &User, _sale: &Sale) -> bool {
        user.can_cancel_sales()
    }
}

#[model]
pub struct SaleItem {
    pub id: i64,
    pub sale_id: i64,
    pub product_id: i64,
    pub product_sku: String,
    pub product_name: String,
    pub unit: String,
    pub quantity_milli: i64,
    pub unit_price_cents: i64,
    pub unit_cost_cents: i64,
    pub line_gross_cents: i64,
    #[default]
    pub discount_cents: i64,
    pub line_total_cents: i64,
    pub line_cost_cents: i64,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub sale: BelongsTo<Sale>,
    #[belongs_to]
    pub product: BelongsTo<Product>,
}

#[model]
pub struct SalePayment {
    pub id: i64,
    pub sale_id: i64,
    pub method: PaymentMethod,
    pub amount_cents: i64,
    #[default]
    pub change_cents: i64,
    pub net_amount_cents: i64,
    #[default]
    pub installments: i32,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub sale: BelongsTo<Sale>,
}
