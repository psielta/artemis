use laravel::prelude::*;

use crate::domain::rbac::{POS_ROLES, ensure_role};
use crate::http::handlers::pos;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(POS_ROLES)).group(|route| {
        route.get("/pdv", pos::pdv_index);
        route.get("/caixa", pos::cash_index);
        route.get("/vendas", pos::sales_index);
    });
}
