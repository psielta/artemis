use laravel::prelude::*;

use crate::http::handlers::inventory;

pub fn routes(route: &mut Router) {
    route.get("/estoque", inventory::index);
}
