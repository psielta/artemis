use laravel::prelude::*;

use crate::domain::rbac::{STOCK_ROLES, ensure_role};
use crate::http::handlers::purchasing;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(STOCK_ROLES)).group(|route| {
        route.get("/compras", purchasing::index);
    });
}
