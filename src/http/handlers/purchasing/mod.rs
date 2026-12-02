use laravel::inertia::{self, Page, props};

pub async fn index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Compras", description => "Módulo de compras em construção." },
    )
}
