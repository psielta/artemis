use laravel::inertia::{self, Page, props};

pub async fn users_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Usuários", description => "Módulo administrativo em construção." },
    )
}

pub async fn settings_show() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Configurações da Empresa", description => "Módulo administrativo em construção." },
    )
}

pub async fn audit_index() -> Page {
    inertia::render(
        "Placeholder",
        props! { title => "Logs de Auditoria", description => "Módulo administrativo em construção." },
    )
}
