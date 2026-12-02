use std::collections::HashMap;

use laravel::db;
use laravel::http::Created;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::{ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::http::handlers::pos::errors::{
    PosError, SessionTotals, compute_session_totals, format_brl_cents, wants_pure_json,
};
use crate::models::{
    CashMovement, CashMovementType, CashRegister, CashSession, CashSessionPolicy, CashSessionStatus, Sale, User,
};

#[laravel::input]
#[validate(authorize(CashSessionPolicy::open))]
pub struct OpenCashSessionInput {
    #[validate(min_value(1).message("Selecione um terminal de caixa válido."))]
    pub cash_register_id: i64,
    #[validate(min_value(0).message("O fundo de troco não pode ser negativo."))]
    pub opening_balance_cents: i64,
    #[validate(max_length(500))]
    pub opening_notes: Option<String>,
    pub redirect_to: Option<String>,
}

#[laravel::input]
#[validate(authorize(CashSessionPolicy::move_cash, route("cash_session")))]
pub struct StoreCashMovementInput {
    pub movement_type: CashMovementType,
    #[validate(min_value(1).message("O valor da movimentação deve ser maior que zero."))]
    pub amount_cents: i64,
    #[validate(
        required.message("Informe o motivo da movimentação."),
        max_length(500).message("O motivo deve ter no máximo 500 caracteres."),
    )]
    pub reason: String,
}

#[laravel::input]
#[validate(authorize(CashSessionPolicy::close, route("cash_session")))]
pub struct CloseCashSessionInput {
    #[validate(min_value(0).message("O valor contado em dinheiro não pode ser negativo."))]
    pub counted_cash_cents: i64,
    #[validate(min_value(0).message("O valor contado em PIX não pode ser negativo."))]
    pub counted_pix_cents: Option<i64>,
    #[validate(min_value(0).message("O valor contado em débito não pode ser negativo."))]
    pub counted_debit_cents: Option<i64>,
    #[validate(min_value(0).message("O valor contado em crédito não pode ser negativo."))]
    pub counted_credit_cents: Option<i64>,
    #[validate(min_value(0).message("O valor contado em crediário não pode ser negativo."))]
    pub counted_crediario_cents: Option<i64>,
    #[validate(max_length(500))]
    pub closing_notes: Option<String>,
}

#[derive(Serialize)]
pub struct RegisterWithStatus {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub active: bool,
    pub open_session: Option<OpenSessionSummary>,
}

#[derive(Serialize)]
pub struct OpenSessionSummary {
    pub id: i64,
    pub user_id: i64,
    pub operator_name: String,
    pub opened_at: laravel::time::Timestamp,
    pub opening_balance_cents: i64,
    pub expected_cash_cents: i64,
    pub expected_total_cents: i64,
    pub completed_sales_count: i64,
}

#[derive(Serialize)]
pub struct ActiveSessionView {
    pub session: CashSession,
    pub totals: SessionTotals,
    pub movements: Vec<CashMovement>,
}

pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let registers = CashRegister::query().order_by(CashRegister::code.asc()).get().await?;

    let open_sessions = CashSession::query()
        .filter(CashSession::status.eq(CashSessionStatus::Open))
        .with((CashSession::cash_register, CashSession::user))
        .order_by(CashSession::opened_at.desc())
        .get()
        .await?;

    let mut open_by_register: HashMap<i64, OpenSessionSummary> = HashMap::new();
    let mut my_open_session: Option<ActiveSessionView> = None;

    for s in &open_sessions {
        let totals = compute_session_totals(s.id, s.opening_balance_cents).await?;
        let operator_name = s
            .user
            .try_loaded()
            .map(|u| u.name.clone())
            .unwrap_or_else(|| format!("Usuário #{}", s.user_id));

        open_by_register.insert(
            s.cash_register_id,
            OpenSessionSummary {
                id: s.id,
                user_id: s.user_id,
                operator_name,
                opened_at: s.opened_at,
                opening_balance_cents: s.opening_balance_cents,
                expected_cash_cents: totals.expected_cash_cents,
                expected_total_cents: totals.expected_total_cents,
                completed_sales_count: totals.completed_sales_count,
            },
        );

        if s.user_id == user.id {
            let movements = CashMovement::query()
                .filter(CashMovement::cash_session_id.eq(s.id))
                .with(CashMovement::user)
                .order_by(CashMovement::created_at.desc())
                .order_by(CashMovement::id.desc())
                .get()
                .await?;

            my_open_session = Some(ActiveSessionView {
                session: s.clone(),
                totals,
                movements,
            });
        }
    }

    let register_views: Vec<RegisterWithStatus> = registers
        .into_iter()
        .map(|r| RegisterWithStatus {
            open_session: open_by_register.remove(&r.id),
            id: r.id,
            code: r.code,
            name: r.name,
            active: r.active,
        })
        .collect();

    let mut history_query =
        CashSession::query().with((CashSession::cash_register, CashSession::user, CashSession::closer));

    if !user.is_manager_or_above() {
        history_query = history_query.filter(CashSession::user_id.eq(user.id));
    }

    let sessions = history_query
        .order_by(CashSession::opened_at.desc())
        .order_by(CashSession::id.desc())
        .paginate(15)
        .await?
        .with_query_string();

    let can_manage_registers = user.is_manager_or_above();
    let can_close_others = user.can_close_other_cash_session();

    Ok(inertia::render(
        "Pos/CashIndex",
        props! {
            registers => register_views,
            my_open_session,
            sessions,
            can_manage_registers,
            can_close_others,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<OpenCashSessionInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let session = db::transaction(async |_| {
        let register = CashRegister::find(form.cash_register_id).await?.or_abort(404)?;

        if !register.active {
            return Err(PosError::InactiveRegister.into());
        }

        let register_busy = CashSession::query()
            .filter(CashSession::cash_register_id.eq(register.id) & CashSession::status.eq(CashSessionStatus::Open))
            .exists()
            .await?;
        if register_busy {
            return Err(PosError::RegisterAlreadyOpen.into());
        }

        let operator_busy = CashSession::query()
            .filter(CashSession::user_id.eq(user.id) & CashSession::status.eq(CashSessionStatus::Open))
            .exists()
            .await?;
        if operator_busy {
            return Err(PosError::OperatorAlreadyHasOpenSession.into());
        }

        let now = laravel::now().timestamp();
        let notes = form
            .opening_notes
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let created = match create!(CashSession {
            cash_register_id: register.id,
            user_id: user.id,
            closed_by: None::<i64>,
            status: CashSessionStatus::Open,
            opening_balance_cents: form.opening_balance_cents,
            opened_at: now,
            closed_at: None::<laravel::time::Timestamp>,
            expected_cash_cents: None::<i64>,
            expected_pix_cents: None::<i64>,
            expected_debit_cents: None::<i64>,
            expected_credit_cents: None::<i64>,
            expected_crediario_cents: None::<i64>,
            counted_cash_cents: None::<i64>,
            counted_pix_cents: None::<i64>,
            counted_debit_cents: None::<i64>,
            counted_credit_cents: None::<i64>,
            counted_crediario_cents: None::<i64>,
            difference_cash_cents: None::<i64>,
            difference_total_cents: None::<i64>,
            opening_notes: notes,
            closing_notes: None::<String>,
        })
        .await
        {
            Ok(session) => session,
            Err(err) if db::is_unique_violation(&err) => {
                return Err(PosError::RegisterAlreadyOpen.into());
            }
            Err(err) => return Err(err),
        };

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "cash_session.opened".to_string(),
            entity_type: "cash_session".to_string(),
            entity_id: Some(created.id),
            summary: format!(
                "Sessão de caixa #{} aberta no terminal {} com fundo de {} centavos",
                created.id, register.code, created.opening_balance_cents
            ),
            metadata: Some(json!({
                "cash_register_id": register.id,
                "register_code": register.code,
                "opening_balance_cents": created.opening_balance_cents,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(created)
    })
    .await?;

    if pure_json {
        return Ok(Created(session).into_response());
    }

    let destination = match form.redirect_to.as_deref() {
        Some("/pdv") => "/pdv",
        _ => "/caixa",
    };

    inertia::flash("toast", "Caixa aberto com sucesso. Boas vendas!")?;
    Ok(Redirect::to(destination).into_response())
}

pub async fn show(Authenticated(user): Authenticated<User>, session: CashSession) -> laravel::Result<Page> {
    user.authorize(CashSessionPolicy::view, &session).await?;

    let session = CashSession::query()
        .with((CashSession::cash_register, CashSession::user, CashSession::closer))
        .find_or_fail(session.id)
        .await?;

    let live_totals = compute_session_totals(session.id, session.opening_balance_cents).await?;

    let movements = CashMovement::query()
        .filter(CashMovement::cash_session_id.eq(session.id))
        .with(CashMovement::user)
        .order_by(CashMovement::created_at.desc())
        .order_by(CashMovement::id.desc())
        .get()
        .await?;

    let sales = Sale::query()
        .filter(Sale::cash_session_id.eq(session.id))
        .with((Sale::customer, Sale::payments))
        .order_by(Sale::sold_at.desc())
        .order_by(Sale::id.desc())
        .get()
        .await?;

    let can_move_cash =
        session.status == CashSessionStatus::Open && user.can(CashSessionPolicy::move_cash, &session).await?;
    let can_close = session.status == CashSessionStatus::Open && user.can(CashSessionPolicy::close, &session).await?;

    Ok(inertia::render(
        "Pos/CashSessionShow",
        props! {
            session,
            live_totals,
            movements,
            sales,
            can_move_cash,
            can_close,
        },
    ))
}

pub async fn store_movement(
    Authenticated(user): Authenticated<User>,
    session: CashSession,
    input: ValidRequest<StoreCashMovementInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let reason = form.reason.trim().to_string();
    if reason.is_empty() {
        invalid!(reason => "Informe o motivo da movimentação.");
    }

    let session_id = session.id;
    let movement_type = form.movement_type;
    let amount_cents = form.amount_cents;

    let movement = db::transaction(async |_| {
        let current = CashSession::find_or_fail(session_id).await?;
        if current.status != CashSessionStatus::Open {
            return Err(PosError::SessionAlreadyClosed.into());
        }

        if movement_type == CashMovementType::Sangria {
            let totals = compute_session_totals(current.id, current.opening_balance_cents).await?;
            if amount_cents > totals.expected_cash_cents {
                invalid!(
                    amount_cents => format!(
                        "Sangria excede o saldo disponível em dinheiro na gaveta ({}).",
                        format_brl_cents(totals.expected_cash_cents)
                    )
                );
            }
        }

        let created = create!(CashMovement {
            cash_session_id: current.id,
            user_id: user.id,
            movement_type,
            amount_cents,
            reason: reason.clone(),
            created_at: laravel::now().timestamp(),
        })
        .await?;

        let label = match movement_type {
            CashMovementType::Suprimento => "Suprimento",
            CashMovementType::Sangria => "Sangria",
        };

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "cash_movement.recorded".to_string(),
            entity_type: "cash_movement".to_string(),
            entity_id: Some(created.id),
            summary: format!("{label} de {amount_cents} centavos na sessão #{session_id}: {reason}"),
            metadata: Some(json!({
                "cash_session_id": session_id,
                "movement_type": movement_type,
                "amount_cents": amount_cents,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(created)
    })
    .await?;

    if pure_json {
        return Ok(Created(movement).into_response());
    }

    let label = match movement_type {
        CashMovementType::Suprimento => "Suprimento registrado com sucesso.",
        CashMovementType::Sangria => "Sangria registrada com sucesso.",
    };
    inertia::flash("toast", label)?;
    Ok(Redirect::back().into_response())
}

pub async fn close(
    Authenticated(user): Authenticated<User>,
    session: CashSession,
    input: ValidRequest<CloseCashSessionInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let session_id = session.id;
    let counted_cash = form.counted_cash_cents;
    let counted_pix = form.counted_pix_cents.unwrap_or(0);
    let counted_debit = form.counted_debit_cents.unwrap_or(0);
    let counted_credit = form.counted_credit_cents.unwrap_or(0);
    let counted_crediario = form.counted_crediario_cents.unwrap_or(0);
    let closing_notes = form
        .closing_notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let closed = db::transaction(async |_| {
        let current = CashSession::find_or_fail(session_id).await?;
        if current.status != CashSessionStatus::Open {
            return Err(PosError::SessionAlreadyClosed.into());
        }

        let totals = compute_session_totals(current.id, current.opening_balance_cents).await?;

        let difference_cash = counted_cash - totals.expected_cash_cents;
        let counted_total =
            counted_cash + counted_pix + counted_debit + counted_credit + counted_crediario;
        let difference_total = counted_total - totals.expected_total_cents;

        let now = laravel::now().timestamp();
        let closer_id = user.id;

        let affected = db::query!(
            "UPDATE cash_sessions
             SET status = 'closed',
                 closed_at = {now},
                 closed_by = {closer_id},
                 expected_cash_cents = {totals.expected_cash_cents},
                 expected_pix_cents = {totals.expected_pix_cents},
                 expected_debit_cents = {totals.expected_debit_cents},
                 expected_credit_cents = {totals.expected_credit_cents},
                 expected_crediario_cents = {totals.expected_crediario_cents},
                 counted_cash_cents = {counted_cash},
                 counted_pix_cents = {counted_pix},
                 counted_debit_cents = {counted_debit},
                 counted_credit_cents = {counted_credit},
                 counted_crediario_cents = {counted_crediario},
                 difference_cash_cents = {difference_cash},
                 difference_total_cents = {difference_total},
                 closing_notes = {closing_notes},
                 updated_at = {now}
             WHERE id = {session_id} AND status = 'open'"
        )
        .update()
        .await?;

        if affected != 1 {
            return Err(PosError::SessionAlreadyClosed.into());
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "cash_session.closed".to_string(),
            entity_type: "cash_session".to_string(),
            entity_id: Some(session_id),
            summary: format!(
                "Sessão de caixa #{session_id} fechada (diferença dinheiro: {difference_cash} centavos, total: {difference_total} centavos)"
            ),
            metadata: Some(json!({
                "expected_cash_cents": totals.expected_cash_cents,
                "counted_cash_cents": counted_cash,
                "difference_cash_cents": difference_cash,
                "expected_total_cents": totals.expected_total_cents,
                "counted_total_cents": counted_total,
                "difference_total_cents": difference_total,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        CashSession::find_or_fail(session_id).await
    })
    .await?;

    if pure_json {
        return Ok(Json(closed).into_response());
    }

    inertia::flash("toast", "Caixa fechado e conferência registrada com sucesso.")?;
    Ok(Redirect::to(format!("/caixa/sessoes/{session_id}")).into_response())
}
