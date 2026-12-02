use laravel::prelude::*;

use crate::domain::rbac::{MANAGERS, ensure_role};
use crate::http::handlers::finance;

pub fn routes(route: &mut Router) {
    route
        .prefix("/financeiro")
        .middleware(ensure_role(MANAGERS))
        .group(|route| {
            route.get("/contas-pagar", finance::entries::payables_index);
            route.get("/contas-receber", finance::entries::receivables_index);
            route.post("/lancamentos", finance::entries::store);
            route.put("/lancamentos/{entry}", finance::entries::update);
            route.post("/lancamentos/{entry}/baixar", finance::entries::settle);
            route.post("/lancamentos/{entry}/cancelar", finance::entries::cancel);

            route.get("/categorias", finance::categories::index);
            route.post("/categorias", finance::categories::store);
            route.put("/categorias/{category}", finance::categories::update);
            route.delete("/categorias/{category}", finance::categories::destroy);

            route.get("/fluxo-caixa", finance::cashflow::index);
            route.get("/dre", finance::dre::index);
        });
}
