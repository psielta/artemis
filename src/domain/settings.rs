use laravel::db;
use serde::Serialize;

use crate::models::{CompanySettings, CostMethod};

#[derive(Clone, Debug, Serialize)]
pub struct CompanySnapshot {
    pub trade_name: String,
    pub legal_name: String,
    pub cnpj: String,
    pub receipt_footer: String,
    pub allow_negative_stock: bool,
    pub cost_method: CostMethod,
    pub max_operator_discount_bps: i64,
    pub default_credit_due_days: i32,
    pub timezone: String,
}

impl Default for CompanySnapshot {
    fn default() -> Self {
        Self {
            trade_name: "Artemis Mercado".to_string(),
            legal_name: "Artemis Mercado & Variedades Ltda".to_string(),
            cnpj: "45.821.390/0001-74".to_string(),
            receipt_footer: "Obrigado pela preferência! Documento sem valor fiscal.".to_string(),
            allow_negative_stock: false,
            cost_method: CostMethod::WeightedAvg,
            max_operator_discount_bps: 1000,
            default_credit_due_days: 30,
            timezone: "America/Sao_Paulo".to_string(),
        }
    }
}

impl From<CompanySettings> for CompanySnapshot {
    fn from(s: CompanySettings) -> Self {
        Self {
            trade_name: s.trade_name,
            legal_name: s.legal_name,
            cnpj: s.cnpj,
            receipt_footer: s.receipt_footer,
            allow_negative_stock: s.allow_negative_stock,
            cost_method: s.cost_method,
            max_operator_discount_bps: s.max_operator_discount_bps,
            default_credit_due_days: s.default_credit_due_days,
            timezone: s.timezone,
        }
    }
}

pub async fn current_company_settings() -> laravel::Result<CompanySnapshot> {
    Ok(CompanySettings::find(1)
        .await?
        .map(CompanySnapshot::from)
        .unwrap_or_default())
}

pub async fn ensure_company_settings() -> laravel::Result<CompanySettings> {
    if let Some(existing) = CompanySettings::find(1).await? {
        return Ok(existing);
    }

    let defaults = CompanySnapshot::default();
    let now = laravel::now().timestamp();
    let state_registration = "244.891.203.118";
    let phone = "(19) 3251-4800";
    let email = "contato@artemis.local";
    let address = "Av. Brasil, 1450 - Jardim Guanabara";
    let city = "Campinas";
    let state = "SP";
    let zip_code = "13073-012";
    let cost_method = defaults.cost_method;

    db::query!(
        "INSERT INTO company_settings (
            id, trade_name, legal_name, cnpj, state_registration, phone, email,
            address, city, state, zip_code, receipt_footer, allow_negative_stock,
            cost_method, max_operator_discount_bps, default_credit_due_days, timezone, updated_at
        ) VALUES (
            1, {defaults.trade_name}, {defaults.legal_name}, {defaults.cnpj},
            {state_registration}, {phone}, {email},
            {address}, {city}, {state}, {zip_code},
            {defaults.receipt_footer}, {defaults.allow_negative_stock},
            {cost_method}, {defaults.max_operator_discount_bps},
            {defaults.default_credit_due_days}, {defaults.timezone}, {now}
        )"
    )
    .insert()
    .await?;

    CompanySettings::find_or_fail(1).await
}
