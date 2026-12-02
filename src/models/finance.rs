use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};
use serde::{Deserialize, Serialize};

use crate::models::{CashSession, Customer, PaymentMethod, PurchaseOrder, Sale, Supplier, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum FinancialKind {
    Receita,
    Despesa,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum DreGroup {
    ReceitaVendas,
    Estorno,
    OutrasReceitas,
    CmvEstoque,
    DespesaOperacional,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum FinancialEntryType {
    Payable,
    Receivable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum FinancialEntryStatus {
    Pending,
    Paid,
    Cancelled,
}

#[model]
pub struct FinancialCategory {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub kind: FinancialKind,
    pub dre_group: DreGroup,
    #[default]
    pub is_system: bool,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many(foreign_key = "category_id")]
    pub entries: HasMany<FinancialEntry>,
}

pub struct FinancialCategoryPolicy;

#[policy]
impl FinancialCategoryPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_access_finance()
    }

    pub fn manage(user: &User) -> bool {
        user.can_access_finance()
    }
}

#[model]
pub struct FinancialEntry {
    pub id: i64,
    pub entry_type: FinancialEntryType,
    pub category_id: i64,
    pub description: String,
    pub customer_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub sale_id: Option<i64>,
    pub purchase_order_id: Option<i64>,
    pub cash_session_id: Option<i64>,
    pub user_id: i64,
    pub payment_method: Option<PaymentMethod>,
    #[default]
    pub installment_number: i32,
    #[default]
    pub installment_total: i32,
    pub amount_cents: i64,
    #[default]
    pub paid_cents: i64,
    #[default]
    pub status: FinancialEntryStatus,
    pub competence_date: Date,
    pub due_date: Date,
    pub paid_at: Option<Timestamp>,
    pub paid_by: Option<i64>,
    pub notes: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to(foreign_key = "category_id")]
    pub category: BelongsTo<FinancialCategory>,
    #[belongs_to]
    pub customer: BelongsTo<Option<Customer>>,
    #[belongs_to]
    pub supplier: BelongsTo<Option<Supplier>>,
    #[belongs_to]
    pub sale: BelongsTo<Option<Sale>>,
    #[belongs_to]
    pub purchase_order: BelongsTo<Option<PurchaseOrder>>,
    #[belongs_to]
    pub cash_session: BelongsTo<Option<CashSession>>,
    #[belongs_to]
    pub user: BelongsTo<User>,
    #[belongs_to(foreign_key = "paid_by")]
    pub payer: BelongsTo<Option<User>>,
}

pub struct FinancialEntryPolicy;

#[policy]
impl FinancialEntryPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_access_finance()
    }

    pub fn view(user: &User, _entry: &FinancialEntry) -> bool {
        user.can_access_finance()
    }

    pub fn create(user: &User) -> bool {
        user.can_access_finance()
    }

    pub fn update(user: &User, _entry: &FinancialEntry) -> bool {
        user.can_access_finance()
    }

    pub fn settle(user: &User, entry: &FinancialEntry) -> bool {
        user.can_access_finance() && entry.status == FinancialEntryStatus::Pending
    }

    pub fn cancel(user: &User, entry: &FinancialEntry) -> bool {
        user.can_access_finance() && entry.status == FinancialEntryStatus::Pending
    }
}
