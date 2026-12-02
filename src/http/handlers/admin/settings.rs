use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::tz::TimeZone;
use laravel::validation::{ValidRequest, invalid};

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::settings::ensure_company_settings;
use crate::models::{CostMethod, User};

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateCompanySettingsInput {
    #[validate(required, max_length(160))]
    pub trade_name: String,
    #[validate(required, max_length(160))]
    pub legal_name: String,
    #[validate(required, max_length(18))]
    pub cnpj: String,
    #[validate(max_length(32))]
    pub state_registration: Option<String>,
    #[validate(max_length(30))]
    pub phone: Option<String>,
    #[transform(lowercase)]
    #[validate(email, max_length(120))]
    pub email: Option<String>,
    #[validate(max_length(500))]
    pub address: Option<String>,
    #[validate(max_length(80))]
    pub city: Option<String>,
    #[transform(uppercase)]
    #[validate(min_length(2), max_length(2))]
    pub state: Option<String>,
    #[validate(max_length(10))]
    pub zip_code: Option<String>,
    #[validate(required, max_length(1000))]
    pub receipt_footer: String,
    #[serde(default)]
    pub allow_negative_stock: bool,
    pub cost_method: CostMethod,
    #[validate(min_value(0), max_value(10000))]
    pub max_operator_discount_bps: i64,
    #[validate(min_value(0), max_value(365))]
    pub default_credit_due_days: i32,
    #[validate(required, max_length(50))]
    pub timezone: String,
}

pub async fn show(Authenticated(actor): Authenticated<User>) -> laravel::Result<Page> {
    let settings = ensure_company_settings().await?;
    let can_edit = actor.can_edit_company_settings();

    Ok(inertia::render(
        "Admin/Settings/Index",
        props! {
            settings,
            can_edit,
        },
    ))
}

pub async fn update(
    Authenticated(actor): Authenticated<User>,
    input: ValidRequest<UpdateCompanySettingsInput>,
) -> laravel::Result<Redirect> {
    let ip = Some(input.request().ip().to_string());

    if TimeZone::get(&input.timezone).is_err() {
        invalid!(timezone => "Fuso horário inválido. Utilize um identificador IANA como America/Sao_Paulo.");
    }

    let cnpj_digits: String = input.cnpj.chars().filter(char::is_ascii_digit).collect();
    if cnpj_digits.len() != 14 {
        invalid!(cnpj => "Informe um CNPJ válido com 14 dígitos.");
    }

    let mut settings = ensure_company_settings().await?;
    let before = serde_json::json!({
        "trade_name": settings.trade_name,
        "legal_name": settings.legal_name,
        "cnpj": settings.cnpj,
        "allow_negative_stock": settings.allow_negative_stock,
        "cost_method": settings.cost_method,
        "max_operator_discount_bps": settings.max_operator_discount_bps,
        "default_credit_due_days": settings.default_credit_due_days,
        "timezone": settings.timezone,
    });

    db::transaction(async |_| {
        update!(settings {
            trade_name: &input.trade_name,
            legal_name: &input.legal_name,
            cnpj: &input.cnpj,
            state_registration: &input.state_registration,
            phone: &input.phone,
            email: &input.email,
            address: &input.address,
            city: &input.city,
            state: &input.state,
            zip_code: &input.zip_code,
            receipt_footer: &input.receipt_footer,
            allow_negative_stock: input.allow_negative_stock,
            cost_method: input.cost_method,
            max_operator_discount_bps: input.max_operator_discount_bps,
            default_credit_due_days: input.default_credit_due_days,
            timezone: &input.timezone,
            updated_at: laravel::now().timestamp(),
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(actor.id),
            action: "company_settings.updated".to_string(),
            entity_type: "company_settings".to_string(),
            entity_id: Some(settings.id),
            summary: format!("Configurações da empresa {} atualizadas", settings.trade_name),
            metadata: Some(serde_json::json!({
                "before": before,
                "after": {
                    "trade_name": settings.trade_name,
                    "legal_name": settings.legal_name,
                    "cnpj": settings.cnpj,
                    "allow_negative_stock": settings.allow_negative_stock,
                    "cost_method": settings.cost_method,
                    "max_operator_discount_bps": settings.max_operator_discount_bps,
                    "default_credit_due_days": settings.default_credit_due_days,
                    "timezone": settings.timezone,
                },
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Configurações da empresa atualizadas com sucesso.")?;

    Ok(Redirect::to("/configuracoes"))
}
