use laravel::inertia::{self, Page, props};

pub async fn categories_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Categorias", description => "Módulo de categorias em construção." },
    )
}

pub async fn products_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Produtos", description => "Módulo de produtos em construção." },
    )
}

pub async fn customers_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Clientes", description => "Módulo de clientes em construção." },
    )
}

pub async fn suppliers_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Fornecedores", description => "Módulo de fornecedores em construção." },
    )
}
