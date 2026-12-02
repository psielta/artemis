use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{Sale, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum CashSessionStatus {
    Open,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum CashMovementType {
    Suprimento,
    Sangria,
}

#[model]
pub struct CashRegister {
    pub id: i64,
    pub code: String,
    pub name: String,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub sessions: HasMany<CashSession>,
}

pub struct CashRegisterPolicy;

#[policy]
impl CashRegisterPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn manage(user: &User) -> bool {
        user.is_manager_or_above()
    }
}

#[model]
pub struct CashSession {
    pub id: i64,
    pub cash_register_id: i64,
    pub user_id: i64,
    pub closed_by: Option<i64>,
    #[default]
    pub status: CashSessionStatus,
    pub opening_balance_cents: i64,
    pub opened_at: Timestamp,
    pub closed_at: Option<Timestamp>,

    pub expected_cash_cents: Option<i64>,
    pub expected_pix_cents: Option<i64>,
    pub expected_debit_cents: Option<i64>,
    pub expected_credit_cents: Option<i64>,
    pub expected_crediario_cents: Option<i64>,

    pub counted_cash_cents: Option<i64>,
    pub counted_pix_cents: Option<i64>,
    pub counted_debit_cents: Option<i64>,
    pub counted_credit_cents: Option<i64>,
    pub counted_crediario_cents: Option<i64>,

    pub difference_cash_cents: Option<i64>,
    pub difference_total_cents: Option<i64>,

    pub opening_notes: Option<String>,
    pub closing_notes: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub cash_register: BelongsTo<CashRegister>,
    #[belongs_to]
    pub user: BelongsTo<User>,
    #[belongs_to(foreign_key = "closed_by")]
    pub closer: BelongsTo<Option<User>>,
    #[has_many]
    pub movements: HasMany<CashMovement>,
    #[has_many]
    pub sales: HasMany<Sale>,
}

pub struct CashSessionPolicy;

#[policy]
impl CashSessionPolicy {
    pub fn open(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn view(user: &User, session: &CashSession) -> bool {
        user.is_manager_or_above() || (user.can_use_pos() && session.user_id == user.id)
    }

    pub fn move_cash(user: &User, session: &CashSession) -> bool {
        user.is_manager_or_above() || (user.can_use_pos() && session.user_id == user.id)
    }

    pub fn close(user: &User, session: &CashSession) -> bool {
        user.can_close_other_cash_session() || (user.can_use_pos() && session.user_id == user.id)
    }
}

#[model]
pub struct CashMovement {
    pub id: i64,
    pub cash_session_id: i64,
    pub user_id: i64,
    pub movement_type: CashMovementType,
    pub amount_cents: i64,
    pub reason: String,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub cash_session: BelongsTo<CashSession>,
    #[belongs_to]
    pub user: BelongsTo<User>,
}
