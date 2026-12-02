use laravel::inertia::{self, Page, props};

pub async fn pdv_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Frente de Caixa (PDV)", description => "Módulo de PDV em construção." },
    )
}

pub async fn cash_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Gestão de Caixa", description => "Módulo de sessões de caixa em construção." },
    )
}

pub async fn sales_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Vendas", description => "Módulo de vendas em construção." },
    )
}
