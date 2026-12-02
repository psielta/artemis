use laravel::prelude::*;

use crate::domain::rbac::{STOCK_ROLES, ensure_role};
use crate::http::handlers::inventory::stock;

pub fn routes(route: &mut Router) {
    route.get("/estoque", stock::index);

    route.middleware(ensure_role(STOCK_ROLES)).group(|route| {
        route.post("/estoque/movimentacoes", stock::store_movement);
    });
}
