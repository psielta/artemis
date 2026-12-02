use laravel::inertia::{self, Page, props};

pub async fn payables_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Contas a Pagar", description => "Módulo financeiro em construção." },
    )
}

pub async fn receivables_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Contas a Receber", description => "Módulo financeiro em construção." },
    )
}

pub async fn categories_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Categorias Financeiras", description => "Módulo financeiro em construção." },
    )
}

pub async fn cashflow_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Fluxo de Caixa", description => "Módulo financeiro em construção." },
    )
}

pub async fn dre_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "DRE Gerencial", description => "Módulo financeiro em construção." },
    )
}
