use laravel::prelude::*;

use crate::domain::rbac::{POS_ROLES, STOCK_ROLES, ensure_role};
use crate::http::handlers::catalog;

pub fn routes(route: &mut Router) {
    route.get("/categorias", catalog::categories_index);
    route.get("/produtos", catalog::products_index);

    route.middleware(ensure_role(POS_ROLES)).group(|route| {
        route.get("/clientes", catalog::customers_index);
    });

    route.middleware(ensure_role(STOCK_ROLES)).group(|route| {
        route.get("/fornecedores", catalog::suppliers_index);
    });
}
