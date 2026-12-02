use laravel::prelude::*;

use crate::domain::rbac::{MANAGERS, POS_ROLES, STOCK_ROLES, ensure_role};
use crate::http::handlers::catalog::{categories, customers, products, suppliers};

pub fn routes(route: &mut Router) {
    route.get("/categorias", categories::index);
    route.get("/produtos", products::index);

    route.middleware(ensure_role(STOCK_ROLES)).group(|route| {
        route.post("/categorias", categories::store);
        route.put("/categorias/{category}", categories::update);
        route.delete("/categorias/{category}", categories::destroy);

        route.post("/produtos", products::store);
        route.put("/produtos/{product}", products::update);
        route.delete("/produtos/{product}", products::destroy);

        route.get("/fornecedores", suppliers::index);
        route.post("/fornecedores", suppliers::store);
        route.put("/fornecedores/{supplier}", suppliers::update);
        route.delete("/fornecedores/{supplier}", suppliers::destroy);
    });

    route.middleware(ensure_role(POS_ROLES)).group(|route| {
        route.get("/clientes", customers::index);
        route.post("/clientes", customers::store);
        route.put("/clientes/{customer}", customers::update);
    });

    route.middleware(ensure_role(MANAGERS)).group(|route| {
        route.delete("/clientes/{customer}", customers::destroy);
    });
}
