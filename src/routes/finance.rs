use laravel::prelude::*;

use crate::domain::rbac::{MANAGERS, ensure_role};
use crate::http::handlers::finance;

pub fn routes(route: &mut Router) {
    route
        .prefix("/financeiro")
        .middleware(ensure_role(MANAGERS))
        .group(|route| {
            route.get("/contas-pagar", finance::payables_index);
            route.get("/contas-receber", finance::receivables_index);
            route.get("/categorias", finance::categories_index);
            route.get("/fluxo-caixa", finance::cashflow_index);
            route.get("/dre", finance::dre_index);
        });
}
