use laravel::prelude::*;

use crate::domain::rbac::{STOCK_ROLES, ensure_role};
use crate::http::handlers::purchasing;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(STOCK_ROLES)).group(|route| {
        route.get("/compras", purchasing::orders::index);
        route.get("/compras/nova", purchasing::orders::create);
        route.post("/compras", purchasing::orders::store);
        route.get("/compras/{purchase}", purchasing::orders::show);
        route.get("/compras/{purchase}/editar", purchasing::orders::edit);
        route.put("/compras/{purchase}", purchasing::orders::update);
        route.post("/compras/{purchase}/ordenar", purchasing::transitions::mark_ordered);
        route.post("/compras/{purchase}/cancelar", purchasing::transitions::cancel);
        route.post("/compras/{purchase}/receber", purchasing::receipts::store);
    });
}
