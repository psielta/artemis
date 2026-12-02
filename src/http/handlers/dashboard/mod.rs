use laravel::inertia::{self, Page, props};

#[laravel::auth::page(home)]
pub async fn index() -> Page {
    inertia::render("Dashboard/Index", props! {})
}
