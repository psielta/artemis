use laravel::prelude::*;

use crate::domain::rbac::{ADMIN_ONLY, MANAGERS, ensure_role};
use crate::http::handlers::admin;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(MANAGERS)).group(|route| {
        route.get("/usuarios", admin::users::index);
        route.get("/configuracoes", admin::settings::show);
        route.get("/auditoria", admin::audit::index);
    });

    route.middleware(ensure_role(ADMIN_ONLY)).group(|route| {
        route.post("/usuarios", admin::users::store);
        route.put("/usuarios/{user}", admin::users::update);
        route.patch("/usuarios/{user}", admin::users::update);
        route.put("/usuarios/{user}/senha", admin::users::update_password);
        route.delete("/usuarios/{user}", admin::users::destroy);
        route.put("/configuracoes", admin::settings::update);
    });
}
