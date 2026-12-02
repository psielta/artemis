use laravel::auth::Auth;
use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::models::{Role, User};

pub const ADMIN_ONLY: &[Role] = &[Role::Admin];
pub const MANAGERS: &[Role] = &[Role::Admin, Role::Gerente];
pub const POS_ROLES: &[Role] = &[Role::Admin, Role::Gerente, Role::OperadorCaixa];
pub const STOCK_ROLES: &[Role] = &[Role::Admin, Role::Gerente, Role::Estoquista];
pub const ALL_ROLES: &[Role] = &[Role::Admin, Role::Gerente, Role::OperadorCaixa, Role::Estoquista];

#[middleware]
pub async fn ensure_active_user(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    if let Some(user) = auth.user().await?
        && !user.active
    {
        auth.logout().await?;
        laravel::abort!(403, "Sua conta está desativada. Contate o administrador.");
    }

    Ok(next.run(request).await)
}

#[middleware]
pub async fn ensure_role(
    auth: Auth<User>,
    request: Request,
    next: Next,
    allowed: &'static [Role],
) -> laravel::Result<Response> {
    let Some(user) = auth.user().await? else {
        laravel::abort!(401);
    };

    if !user.active {
        auth.logout().await?;
        laravel::abort!(403, "Sua conta está desativada. Contate o administrador.");
    }

    if !allowed.contains(&user.role) {
        laravel::abort!(403, "Você não tem permissão para acessar este recurso.");
    }

    Ok(next.run(request).await)
}
