use laravel::prelude::*;

use crate::domain::rbac::{MANAGERS, ensure_role};
use crate::http::handlers::admin;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(MANAGERS)).group(|route| {
        route.get("/usuarios", admin::users_index);
        route.get("/configuracoes", admin::settings_show);
        route.get("/auditoria", admin::audit_index);
    });
}
