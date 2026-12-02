use laravel::auth::policy;
use laravel::model::model;
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::User;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum CostMethod {
    WeightedAvg,
    LastCost,
}

#[model(table = "company_settings")]
pub struct CompanySettings {
    pub id: i64,
    pub trade_name: String,
    pub legal_name: String,
    pub cnpj: String,
    pub state_registration: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub zip_code: Option<String>,
    pub receipt_footer: String,
    #[default]
    pub allow_negative_stock: bool,
    #[default]
    pub cost_method: CostMethod,
    #[default]
    pub max_operator_discount_bps: i64,
    #[default]
    pub default_credit_due_days: i32,
    #[default]
    pub timezone: String,
    #[default]
    pub updated_at: Timestamp,
}

pub struct CompanySettingsPolicy;

#[policy]
impl CompanySettingsPolicy {
    pub fn view(user: &User) -> bool {
        user.is_manager_or_above()
    }

    pub fn update(user: &User) -> bool {
        user.can_edit_company_settings()
    }
}
