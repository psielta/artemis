use laravel::http::Created;
use laravel::inertia;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{ValidRequest, invalid};
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::http::handlers::pos::errors::{PosError, wants_pure_json};
use crate::models::{CashRegister, CashRegisterPolicy, CashSession, CashSessionStatus, User};

#[laravel::input]
#[validate(authorize(CashRegisterPolicy::manage))]
pub struct StoreCashRegisterInput {
    #[transform(uppercase)]
    #[validate(
        required.message("Informe o código do terminal (ex: CX-03)."),
        max_length(20).message("O código deve ter no máximo 20 caracteres."),
    )]
    pub code: String,
    #[validate(
        required.message("Informe o nome do terminal."),
        max_length(80).message("O nome deve ter no máximo 80 caracteres."),
    )]
    pub name: String,
    pub active: Option<bool>,
}

#[laravel::input]
#[validate(authorize(CashRegisterPolicy::manage))]
pub struct UpdateCashRegisterInput {
    #[transform(uppercase)]
    #[validate(
        required.message("Informe o código do terminal."),
        max_length(20).message("O código deve ter no máximo 20 caracteres."),
    )]
    pub code: String,
    #[validate(
        required.message("Informe o nome do terminal."),
        max_length(80).message("O nome deve ter no máximo 80 caracteres."),
    )]
    pub name: String,
    pub active: Option<bool>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreCashRegisterInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let exists = CashRegister::query()
        .filter(CashRegister::code.eq(&form.code))
        .exists()
        .await?;
    if exists {
        invalid!(code => "Já existe um terminal cadastrado com este código.");
    }

    let register = create!(CashRegister {
        code: form.code.trim().to_string(),
        name: form.name.trim().to_string(),
        active: form.active.unwrap_or(true),
    })
    .await?;

    record_audit(AuditCmd {
        user_id: Some(user.id),
        action: "cash_register.created".to_string(),
        entity_type: "cash_register".to_string(),
        entity_id: Some(register.id),
        summary: format!("Terminal {} ({}) cadastrado", register.code, register.name),
        metadata: Some(json!({ "code": register.code, "active": register.active })),
        ip_address: ip,
    })
    .await?;

    if pure_json {
        return Ok(Created(register).into_response());
    }

    inertia::flash("toast", format!("Terminal {} criado com sucesso.", register.code))?;
    Ok(Redirect::to("/caixa").into_response())
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    mut register: CashRegister,
    input: ValidRequest<UpdateCashRegisterInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let code_taken = CashRegister::query()
        .filter(CashRegister::code.eq(&form.code) & CashRegister::id.ne(register.id))
        .exists()
        .await?;
    if code_taken {
        invalid!(code => "Já existe outro terminal cadastrado com este código.");
    }

    let next_active = form.active.unwrap_or(register.active);
    if !next_active && register.active {
        let has_open = CashSession::query()
            .filter(CashSession::cash_register_id.eq(register.id) & CashSession::status.eq(CashSessionStatus::Open))
            .exists()
            .await?;
        if has_open {
            return Err(PosError::RegisterHasOpenSession.into());
        }
    }

    update!(register {
        code: form.code.trim().to_string(),
        name: form.name.trim().to_string(),
        active: next_active,
    })
    .await?;

    record_audit(AuditCmd {
        user_id: Some(user.id),
        action: "cash_register.updated".to_string(),
        entity_type: "cash_register".to_string(),
        entity_id: Some(register.id),
        summary: format!("Terminal {} ({}) atualizado", register.code, register.name),
        metadata: Some(json!({ "code": register.code, "active": register.active })),
        ip_address: ip,
    })
    .await?;

    if pure_json {
        return Ok(Json(register).into_response());
    }

    inertia::flash("toast", format!("Terminal {} atualizado.", register.code))?;
    Ok(Redirect::to("/caixa").into_response())
}

pub async fn toggle(
    Authenticated(user): Authenticated<User>,
    mut register: CashRegister,
    request: Request,
) -> laravel::Result<Response> {
    user.authorize(CashRegisterPolicy::manage, ()).await?;

    let ip = Some(request.ip().to_string());
    let pure_json = wants_pure_json(&request);
    let next_active = !register.active;

    if !next_active {
        let has_open = CashSession::query()
            .filter(CashSession::cash_register_id.eq(register.id) & CashSession::status.eq(CashSessionStatus::Open))
            .exists()
            .await?;
        if has_open {
            return Err(PosError::RegisterHasOpenSession.into());
        }
    }

    update!(register { active: next_active }).await?;

    record_audit(AuditCmd {
        user_id: Some(user.id),
        action: "cash_register.toggled".to_string(),
        entity_type: "cash_register".to_string(),
        entity_id: Some(register.id),
        summary: format!(
            "Terminal {} {}",
            register.code,
            if next_active { "ativado" } else { "desativado" }
        ),
        metadata: Some(json!({ "active": next_active })),
        ip_address: ip,
    })
    .await?;

    if pure_json {
        return Ok(Json(register).into_response());
    }

    let msg = if next_active {
        format!("Terminal {} ativado.", register.code)
    } else {
        format!("Terminal {} desativado.", register.code)
    };
    inertia::flash("toast", msg)?;
    Ok(Redirect::to("/caixa").into_response())
}
