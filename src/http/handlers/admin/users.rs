use laravel::db;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{ValidRequest, invalid};
use serde::Serialize;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::models::{Role, User};

fn default_true() -> bool {
    true
}

#[laravel::query]
#[derive(Serialize)]
pub struct UserFilters {
    pub search: Option<String>,
    pub role: Option<String>,
    pub active: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreUserInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[transform(lowercase)]
    #[validate(required, email, max_length(160), unique(User::email))]
    pub email: String,
    #[validate(required, min_length(6))]
    pub password: Password,
    pub role: Role,
    #[serde(default = "default_true")]
    pub active: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateUserInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[transform(lowercase)]
    #[validate(required, email, max_length(160))]
    pub email: String,
    pub role: Role,
    #[serde(default = "default_true")]
    pub active: bool,
    #[validate(min_length(6))]
    pub password: Option<Password>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateUserPasswordInput {
    #[validate(required, min_length(6), confirmed)]
    pub password: Password,
}

#[derive(Serialize)]
struct UserSummaryCounts {
    total: u64,
    active: u64,
    inactive: u64,
    admins: u64,
}

pub async fn index(
    Authenticated(actor): Authenticated<User>,
    Query(filters): Query<UserFilters>,
) -> laravel::Result<Page> {
    let mut query = User::query();

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like(search));
        query = query.filter(db::raw!(
            "(LOWER(name) LIKE LOWER({pattern}) ESCAPE '!' OR LOWER(email) LIKE LOWER({pattern}) ESCAPE '!')"
        ));
    }

    if let Some(role) = filters.role.as_deref().and_then(parse_role) {
        query = query.filter(User::role.eq(role));
    }

    match filters.active.as_deref() {
        Some("true" | "1") => query = query.filter(User::active.eq(true)),
        Some("false" | "0") => query = query.filter(User::active.eq(false)),
        _ => {}
    }

    let users = query
        .order_by(User::name.asc())
        .order_by(User::id.asc())
        .paginate(15)
        .await?
        .with_query_string();

    let total = User::query().count().await?;
    let active = User::query().filter(User::active.eq(true)).count().await?;
    let admins = User::query()
        .filter(User::role.eq(Role::Admin) & User::active.eq(true))
        .count()
        .await?;

    let counts = UserSummaryCounts {
        total,
        active,
        inactive: total.saturating_sub(active),
        admins,
    };

    let can_manage = actor.can_manage_users();

    Ok(inertia::render(
        "Admin/Users/Index",
        props! {
            users,
            filters,
            counts,
            can_manage,
        },
    ))
}

pub async fn store(
    Authenticated(actor): Authenticated<User>,
    input: ValidRequest<StoreUserInput>,
) -> laravel::Result<Redirect> {
    let ip = Some(input.request().ip().to_string());

    let created = db::transaction(async |_| {
        let created = create!(User {
            name: &input.name,
            email: &input.email,
            email_verified_at: laravel::now(),
            password: &input.password,
            role: input.role,
            active: input.active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(actor.id),
            action: "user.created".to_string(),
            entity_type: "user".to_string(),
            entity_id: Some(created.id),
            summary: format!(
                "Usuário {} ({}) criado com perfil {}",
                created.name,
                created.email,
                created.role.label()
            ),
            metadata: Some(serde_json::json!({
                "name": created.name,
                "email": created.email,
                "role": created.role,
                "active": created.active,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(created)
    })
    .await?;

    inertia::flash("toast", format!("Usuário {} cadastrado com sucesso.", created.name))?;

    Ok(Redirect::to("/usuarios"))
}

pub async fn update(
    Authenticated(actor): Authenticated<User>,
    mut target: User,
    input: ValidRequest<UpdateUserInput>,
) -> laravel::Result<Redirect> {
    let ip = Some(input.request().ip().to_string());

    if input.email != target.email {
        let taken = User::query()
            .filter(User::email.eq(&input.email) & User::id.ne(target.id))
            .exists()
            .await?;

        if taken {
            invalid!(email => "Este e-mail já está em uso por outro usuário.");
        }
    }

    ensure_can_change_admin_status(&actor, &target, input.role, input.active).await?;

    let before = serde_json::json!({
        "name": target.name,
        "email": target.email,
        "role": target.role,
        "active": target.active,
    });
    let password_changed = input.password.is_some();

    db::transaction(async |_| {
        if let Some(password) = &input.password {
            update!(target {
                name: &input.name,
                email: &input.email,
                role: input.role,
                active: input.active,
                password,
            })
            .await?;
        } else {
            update!(target {
                name: &input.name,
                email: &input.email,
                role: input.role,
                active: input.active,
            })
            .await?;
        }

        record_audit(AuditCmd {
            user_id: Some(actor.id),
            action: "user.updated".to_string(),
            entity_type: "user".to_string(),
            entity_id: Some(target.id),
            summary: format!("Usuário {} ({}) atualizado", target.name, target.email),
            metadata: Some(serde_json::json!({
                "before": before,
                "after": {
                    "name": target.name,
                    "email": target.email,
                    "role": target.role,
                    "active": target.active,
                },
                "password_changed": password_changed,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Usuário {} atualizado com sucesso.", target.name))?;

    Ok(Redirect::to("/usuarios"))
}

pub async fn update_password(
    Authenticated(actor): Authenticated<User>,
    mut target: User,
    input: ValidRequest<UpdateUserPasswordInput>,
) -> laravel::Result<Redirect> {
    let ip = Some(input.request().ip().to_string());

    db::transaction(async |_| {
        update!(target {
            password: &input.password,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(actor.id),
            action: "user.password_changed".to_string(),
            entity_type: "user".to_string(),
            entity_id: Some(target.id),
            summary: format!("Senha do usuário {} ({}) redefinida", target.name, target.email),
            metadata: Some(serde_json::json!({
                "target_user_id": target.id,
                "target_email": target.email,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Senha de {} atualizada com sucesso.", target.name))?;

    Ok(Redirect::to("/usuarios"))
}

pub async fn destroy(
    Authenticated(actor): Authenticated<User>,
    mut target: User,
    request: Request,
) -> laravel::Result<Redirect> {
    let ip = Some(request.ip().to_string());

    ensure_can_change_admin_status(&actor, &target, target.role, false).await?;

    if !target.active {
        inertia::flash("toast", format!("Usuário {} já está inativo.", target.name))?;
        return Ok(Redirect::to("/usuarios"));
    }

    db::transaction(async |_| {
        update!(target { active: false }).await?;

        record_audit(AuditCmd {
            user_id: Some(actor.id),
            action: "user.deactivated".to_string(),
            entity_type: "user".to_string(),
            entity_id: Some(target.id),
            summary: format!("Usuário {} ({}) desativado", target.name, target.email),
            metadata: Some(serde_json::json!({
                "target_user_id": target.id,
                "target_email": target.email,
                "role": target.role,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Usuário {} desativado com sucesso.", target.name))?;

    Ok(Redirect::to("/usuarios"))
}

async fn ensure_can_change_admin_status(
    actor: &User,
    target: &User,
    new_role: Role,
    new_active: bool,
) -> laravel::Result<()> {
    if actor.id == target.id && !new_active {
        invalid!(active => "Você não pode desativar sua própria conta de administrador.");
    }

    let loses_active_admin = target.role == Role::Admin && target.active && (!new_active || new_role != Role::Admin);

    if loses_active_admin {
        let active_admins = User::query()
            .filter(User::role.eq(Role::Admin) & User::active.eq(true))
            .count()
            .await?;

        if active_admins <= 1 {
            if !new_active {
                invalid!(active => "Não é possível desativar o último administrador ativo do sistema.");
            }
            invalid!(role => "Não é possível rebaixar o último administrador ativo do sistema.");
        }
    }

    Ok(())
}

fn parse_role(raw: &str) -> Option<Role> {
    match raw {
        "admin" => Some(Role::Admin),
        "gerente" => Some(Role::Gerente),
        "operador_caixa" => Some(Role::OperadorCaixa),
        "estoquista" => Some(Role::Estoquista),
        _ => None,
    }
}

fn escape_like(term: &str) -> String {
    term.replace('!', "!!").replace('%', "!%").replace('_', "!_")
}
