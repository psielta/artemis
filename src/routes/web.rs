use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::prelude::*;

use crate::domain::rbac::ensure_active_user;
use crate::http::handlers::auth;
use crate::routes::{admin, catalog, dashboard, finance, inventory, pos, purchasing};

pub fn routes(route: &mut Router) {
    route.get("/", auth::home);

    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", auth::show_login);
        route.post("/login", auth::login);
    });

    route.middleware((Authenticate, ensure_active_user)).group(|route| {
        route.post("/logout", auth::logout);
        route.get("/perfil", auth::show_profile);
        route.put("/perfil", auth::update_profile);
        route.put("/perfil/senha", auth::update_password);

        dashboard::routes(route);
        catalog::routes(route);
        inventory::routes(route);
        pos::routes(route);
        purchasing::routes(route);
        finance::routes(route);
        admin::routes(route);
    });

    route.fallback(async || laravel::abort(404));
}
