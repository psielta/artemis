use laravel::inertia::{self, Page, props};

pub async fn index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Estoque", description => "Módulo de estoque em construção." },
    )
}
