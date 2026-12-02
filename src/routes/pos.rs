use laravel::prelude::*;

use crate::domain::rbac::{POS_ROLES, ensure_role};
use crate::http::handlers::pos;

pub fn routes(route: &mut Router) {
    route.middleware(ensure_role(POS_ROLES)).group(|route| {
        // PDV Frente de Caixa
        route.get("/pdv", pos::pdv::index);
        route.get("/pdv/produtos", pos::pdv::search_products);
        route.get("/pdv/clientes", pos::pdv::search_customers);
        route.post("/pdv/vendas", pos::sales::store);

        // Gestão de Caixa & Terminais
        route.get("/caixa", pos::sessions::index);
        route.post("/caixa/terminais", pos::registers::store);
        route.put("/caixa/terminais/{cash_register}", pos::registers::update);
        route.post("/caixa/terminais/{cash_register}/toggle", pos::registers::toggle);
        route.post("/caixa/sessoes", pos::sessions::store);
        route.get("/caixa/sessoes/{cash_session}", pos::sessions::show);
        route.post(
            "/caixa/sessoes/{cash_session}/movimentos",
            pos::sessions::store_movement,
        );
        route.post("/caixa/sessoes/{cash_session}/fechar", pos::sessions::close);

        // Vendas, Cupom 80mm & Cancelamento
        route.get("/vendas", pos::sales::index);
        route.get("/vendas/{sale}", pos::sales::show);
        route.get("/vendas/{sale}/cupom", pos::receipt::show);
        route.post("/vendas/{sale}/cancelar", pos::sales::cancel);
    });
}
