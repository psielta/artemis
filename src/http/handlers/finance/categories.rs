use std::collections::HashMap;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::Timestamp;
use laravel::validation::{ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::models::{DreGroup, FinancialCategory, FinancialEntry, FinancialKind, User};

#[laravel::query]
#[derive(Serialize)]
pub struct CategoryFilters {
    pub kind: Option<String>,
    pub dre_group: Option<String>,
    pub active: Option<String>,
    pub search: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreFinancialCategoryInput {
    #[transform(uppercase)]
    #[validate(required, max_length(24))]
    pub code: String,
    #[validate(required, max_length(100))]
    pub name: String,
    #[validate(required)]
    pub kind: FinancialKind,
    #[validate(required)]
    pub dre_group: DreGroup,
    #[serde(default = "default_true")]
    pub active: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateFinancialCategoryInput {
    #[transform(uppercase)]
    #[validate(required, max_length(24))]
    pub code: String,
    #[validate(required, max_length(100))]
    pub name: String,
    #[validate(required)]
    pub kind: FinancialKind,
    #[validate(required)]
    pub dre_group: DreGroup,
    #[serde(default = "default_true")]
    pub active: bool,
}

#[derive(Serialize)]
struct FinancialCategoryItem {
    id: i64,
    code: String,
    name: String,
    kind: FinancialKind,
    dre_group: DreGroup,
    is_system: bool,
    active: bool,
    entries_count: i64,
    created_at: Timestamp,
    updated_at: Timestamp,
}

#[derive(db::FromRow)]
struct CategoryCountRow {
    category_id: i64,
    cnt: i64,
}

fn default_true() -> bool {
    true
}

pub async fn index(Query(filters): Query<CategoryFilters>) -> laravel::Result<Page> {
    let mut query = FinancialCategory::query();

    if let Some(kind_raw) = filters.kind.as_deref().map(str::trim).filter(|s| !s.is_empty())
        && kind_raw != "all"
        && let Some(kind) = parse_kind(kind_raw)
    {
        query = query.filter(FinancialCategory::kind.eq(kind));
    }

    if let Some(group_raw) = filters.dre_group.as_deref().map(str::trim).filter(|s| !s.is_empty())
        && group_raw != "all"
        && let Some(dre_group) = parse_dre_group(group_raw)
    {
        query = query.filter(FinancialCategory::dre_group.eq(dre_group));
    }

    if let Some(active_raw) = filters.active.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        match active_raw {
            "active" | "true" => query = query.filter(FinancialCategory::active.eq(true)),
            "inactive" | "false" => query = query.filter(FinancialCategory::active.eq(false)),
            _ => {}
        }
    }

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = like_pattern(search);
        query = query.filter(db::raw!(
            "(LOWER(code) LIKE LOWER({pattern}) ESCAPE '!' OR LOWER(name) LIKE LOWER({pattern}) ESCAPE '!')"
        ));
    }

    let raw_categories = query
        .order_by(FinancialCategory::is_system.desc())
        .order_by(FinancialCategory::kind)
        .order_by(FinancialCategory::name)
        .get()
        .await?;

    let counts: HashMap<i64, i64> =
        db::query!("SELECT category_id, COUNT(*) AS cnt FROM financial_entries GROUP BY category_id")
            .select_as::<CategoryCountRow>()
            .await?
            .into_iter()
            .map(|row| (row.category_id, row.cnt))
            .collect();

    let categories: Vec<FinancialCategoryItem> = raw_categories
        .into_iter()
        .map(|cat| FinancialCategoryItem {
            entries_count: counts.get(&cat.id).copied().unwrap_or(0),
            id: cat.id,
            code: cat.code,
            name: cat.name,
            kind: cat.kind,
            dre_group: cat.dre_group,
            is_system: cat.is_system,
            active: cat.active,
            created_at: cat.created_at,
            updated_at: cat.updated_at,
        })
        .collect();

    Ok(inertia::render(
        "Finance/Categories/Index",
        props! {
            categories,
            filters,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreFinancialCategoryInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let code = form.code.trim().to_string();
    let name = form.name.trim().to_string();

    validate_kind_and_dre_group(form.kind, form.dre_group)?;

    if FinancialCategory::query()
        .filter(FinancialCategory::code.eq(&code))
        .exists()
        .await?
    {
        invalid!(code => "Já existe uma categoria financeira com este código.");
    }

    if FinancialCategory::query()
        .filter(FinancialCategory::name.eq(&name))
        .exists()
        .await?
    {
        invalid!(name => "Já existe uma categoria financeira com este nome.");
    }

    db::transaction(async |_| {
        let category = create!(FinancialCategory {
            code: code.clone(),
            name: name.clone(),
            kind: form.kind,
            dre_group: form.dre_group,
            is_system: false,
            active: form.active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.category.created".to_string(),
            entity_type: "financial_category".to_string(),
            entity_id: Some(category.id),
            summary: format!("Categoria financeira {} ({}) criada", category.name, category.code),
            metadata: Some(json!({
                "code": category.code,
                "kind": category.kind,
                "dre_group": category.dre_group,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Categoria financeira \"{name}\" criada com sucesso."))?;
    Ok(Redirect::to("/financeiro/categorias"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    input: ValidRequest<UpdateFinancialCategoryInput>,
) -> laravel::Result<Redirect> {
    let (form, request) = input.into_parts();
    let ip_address = Some(request.ip().to_string());

    let mut category = FinancialCategory::find_or_fail(id).await?;
    let code = form.code.trim().to_string();
    let name = form.name.trim().to_string();

    if category.is_system {
        if code != category.code {
            laravel::abort!(422, "Não é permitido alterar o código de uma categoria do sistema.");
        }
        if form.kind != category.kind {
            laravel::abort!(422, "Não é permitido alterar o tipo de uma categoria do sistema.");
        }
        if form.dre_group != category.dre_group {
            laravel::abort!(422, "Não é permitido alterar o grupo DRE de uma categoria do sistema.");
        }
        if !form.active {
            laravel::abort!(422, "Categorias do sistema não podem ser inativadas.");
        }
    }

    validate_kind_and_dre_group(form.kind, form.dre_group)?;

    if FinancialCategory::query()
        .filter(FinancialCategory::code.eq(&code) & FinancialCategory::id.ne(category.id))
        .exists()
        .await?
    {
        invalid!(code => "Já existe outra categoria financeira com este código.");
    }

    if FinancialCategory::query()
        .filter(FinancialCategory::name.eq(&name) & FinancialCategory::id.ne(category.id))
        .exists()
        .await?
    {
        invalid!(name => "Já existe outra categoria financeira com este nome.");
    }

    db::transaction(async |_| {
        update!(category {
            code: code.clone(),
            name: name.clone(),
            kind: form.kind,
            dre_group: form.dre_group,
            active: form.active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.category.updated".to_string(),
            entity_type: "financial_category".to_string(),
            entity_id: Some(category.id),
            summary: format!("Categoria financeira {} ({}) atualizada", category.name, category.code),
            metadata: Some(json!({
                "code": category.code,
                "kind": category.kind,
                "dre_group": category.dre_group,
                "active": category.active,
            })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash(
        "toast",
        format!("Categoria financeira \"{name}\" atualizada com sucesso."),
    )?;
    Ok(Redirect::to("/financeiro/categorias"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<i64>,
    request: Request,
) -> laravel::Result<Redirect> {
    let ip_address = Some(request.ip().to_string());
    let category = FinancialCategory::find_or_fail(id).await?;

    if category.is_system {
        laravel::abort!(422, "Categorias do sistema não podem ser excluídas.");
    }

    let in_use = FinancialEntry::query()
        .filter(FinancialEntry::category_id.eq(category.id))
        .exists()
        .await?;

    if in_use {
        laravel::abort!(
            422,
            "Não é possível excluir uma categoria que possui lançamentos vinculados. Inative-a em vez disso."
        );
    }

    let name = category.name.clone();
    let code = category.code.clone();

    db::transaction(async |_| {
        category.delete().await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "finance.category.deleted".to_string(),
            entity_type: "financial_category".to_string(),
            entity_id: Some(id),
            summary: format!("Categoria financeira {name} ({code}) excluída"),
            metadata: Some(json!({ "code": code, "name": name })),
            ip_address: ip_address.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", format!("Categoria financeira \"{name}\" excluída."))?;
    Ok(Redirect::to("/financeiro/categorias"))
}

fn validate_kind_and_dre_group(kind: FinancialKind, dre_group: DreGroup) -> laravel::Result<()> {
    let valid = match kind {
        FinancialKind::Receita => matches!(dre_group, DreGroup::ReceitaVendas | DreGroup::OutrasReceitas),
        FinancialKind::Despesa => matches!(
            dre_group,
            DreGroup::DespesaOperacional | DreGroup::CmvEstoque | DreGroup::Estorno
        ),
    };

    if !valid {
        invalid!(dre_group => "O grupo DRE selecionado não é compatível com o tipo (Receita/Despesa).");
    }

    Ok(())
}

fn parse_kind(value: &str) -> Option<FinancialKind> {
    match value {
        "receita" => Some(FinancialKind::Receita),
        "despesa" => Some(FinancialKind::Despesa),
        _ => None,
    }
}

fn parse_dre_group(value: &str) -> Option<DreGroup> {
    match value {
        "receita_vendas" => Some(DreGroup::ReceitaVendas),
        "estorno" => Some(DreGroup::Estorno),
        "outras_receitas" => Some(DreGroup::OutrasReceitas),
        "cmv_estoque" => Some(DreGroup::CmvEstoque),
        "despesa_operacional" => Some(DreGroup::DespesaOperacional),
        _ => None,
    }
}

fn like_pattern(term: &str) -> String {
    let escaped = term.replace('!', "!!").replace('%', "!%").replace('_', "!_");
    format!("%{escaped}%")
}
