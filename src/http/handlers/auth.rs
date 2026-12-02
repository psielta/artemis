use laravel::auth::Auth;
use laravel::hash::{self, Password};
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::{ValidRequest, invalid};

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::http::handlers::dashboard;
use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct LoginInput {
    #[transform(lowercase)]
    #[validate(required, email)]
    pub email: String,
    #[validate(required)]
    pub password: Password,
    #[serde(default)]
    pub remember: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateProfileInput {
    #[validate(required, max_length(120))]
    pub name: String,
    #[transform(lowercase)]
    #[validate(required, email, max_length(160))]
    pub email: String,
    pub current_password: Option<Password>,
    #[validate(min_length(6))]
    pub password: Option<Password>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdatePasswordInput {
    #[validate(required, current_password)]
    pub current_password: Password,
    #[validate(required, min_length(6), confirmed)]
    pub password: Password,
}

pub async fn home(auth: Auth<User>) -> laravel::Result<Redirect> {
    if auth.check().await? {
        Ok(Redirect::to("/dashboard"))
    } else {
        Ok(Redirect::to("/login"))
    }
}

#[laravel::auth::page(login)]
pub async fn show_login() -> Page {
    inertia::render("Auth/Login", props! {})
}

pub async fn login(auth: Auth<User>, input: ValidRequest<LoginInput>) -> laravel::Result<Redirect> {
    let ip = Some(input.request().ip().to_string());

    let Some(mut user) = auth.validate(&input.email, &input.password).await? else {
        invalid!(email => "Credenciais inválidas. Verifique seu e-mail e senha.");
    };

    if !user.active {
        invalid!(email => "Sua conta está desativada. Contate o administrador.");
    }

    update!(user {
        last_login_at: Some(laravel::now().timestamp()),
    })
    .await?;

    auth.login(&user).remember(input.remember).await?;

    let _ = record_audit(AuditCmd {
        user_id: Some(user.id),
        action: "auth.login".to_string(),
        entity_type: "user".to_string(),
        entity_id: Some(user.id),
        summary: format!("Login realizado por {}", user.email),
        metadata: None,
        ip_address: ip,
    })
    .await;

    Ok(Redirect::intended(dashboard::index, ()))
}

pub async fn logout(auth: Auth<User>) -> laravel::Result<Redirect> {
    auth.logout().await?;
    inertia::flash("toast", "Sessão encerrada com sucesso.")?;

    Ok(Redirect::to("/login"))
}

pub async fn show_profile(Authenticated(user): Authenticated<User>) -> Page {
    inertia::render("Auth/Profile", props! { user })
}

pub async fn update_profile(
    auth: Auth<User>,
    Authenticated(mut user): Authenticated<User>,
    Valid(input): Valid<UpdateProfileInput>,
) -> laravel::Result<Redirect> {
    if input.email != user.email {
        let taken = User::query()
            .filter(User::email.eq(&input.email) & User::id.ne(user.id))
            .exists()
            .await?;
        if taken {
            invalid!(email => "Este e-mail já está em uso por outro usuário.");
        }
    }

    if input.password.is_some() {
        let Some(current_password) = &input.current_password else {
            invalid!(current_password => "Informe sua senha atual para alterá-la.");
        };

        if !hash::check(current_password, &user.password).await {
            invalid!(current_password => "A senha atual informada está incorreta.");
        }
    }

    update!(user {
        name: &input.name,
        email: &input.email,
    })
    .await?;

    if let Some(new_password) = &input.password {
        auth.update_password(new_password).await?;
    }

    inertia::flash("toast", "Perfil atualizado com sucesso.")?;
    Ok(Redirect::to("/perfil"))
}

pub async fn update_password(auth: Auth<User>, Valid(input): Valid<UpdatePasswordInput>) -> laravel::Result<Redirect> {
    auth.update_password(&input.password).await?;
    inertia::flash("toast", "Senha alterada com sucesso.")?;

    Ok(Redirect::to("/perfil"))
}
