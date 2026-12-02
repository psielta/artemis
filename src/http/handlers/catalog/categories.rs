use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::http::handlers::catalog::helpers::{clean_optional_text, like_pattern, slugify};
use crate::models::{Category, CategoryPolicy, Product, User};

#[laravel::query]
#[derive(Serialize)]
pub struct CategoryFilters {
    #[validate(max_length(100))]
    pub search: Option<String>,
    #[validate(one_of("all", "active", "inactive"))]
    pub status: Option<String>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreCategoryInput {
    #[validate(required, max_length(100))]
    pub name: String,
    #[validate(max_length(1000))]
    pub description: Option<String>,
    pub active: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateCategoryInput {
    #[validate(required, max_length(100))]
    pub name: String,
    #[validate(max_length(1000))]
    pub description: Option<String>,
    pub active: Sometimes<bool>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<CategoryFilters>,
) -> laravel::Result<Page> {
    user.authorize(CategoryPolicy::view_any, ()).await?;

    let mut query = Category::query().with_count(Category::products);

    if let Some(term) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = like_pattern(term);
        query = query.filter(db::raw!(
            "(LOWER(categories.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(categories.slug) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(categories.description, '')) LIKE LOWER({pat}) ESCAPE '!')"
        ));
    }

    match filters.status.as_deref() {
        Some("active") => {
            query = query.filter(Category::active.eq(true));
        }
        Some("inactive") => {
            query = query.filter(Category::active.eq(false));
        }
        _ => {}
    }

    let categories = query
        .order_by(Category::name.asc())
        .order_by(Category::id.asc())
        .paginate(20)
        .await?
        .appends(&filters);

    let can_manage = user.can_manage_catalog();

    Ok(inertia::render(
        "Catalog/Categories/Index",
        props! {
            categories,
            filters,
            can_manage,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreCategoryInput>,
) -> laravel::Result<Redirect> {
    user.authorize(CategoryPolicy::create, ()).await?;

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let description = clean_optional_text(input.description.clone());
    let active = input.active.present().copied().unwrap_or(true);

    ensure_unique_name(&name, None).await?;
    let slug = generate_unique_slug(&name, None).await?;

    db::transaction(async |_| {
        let category = create!(Category {
            name: &name,
            slug: &slug,
            description: description.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "category.created".to_string(),
            entity_type: "category".to_string(),
            entity_id: Some(category.id),
            summary: format!("Categoria criada: {}", category.name),
            metadata: Some(json!({ "slug": category.slug, "active": category.active })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Categoria criada com sucesso.")?;
    Ok(Redirect::to("/categorias"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    mut category: Category,
    input: ValidRequest<UpdateCategoryInput>,
) -> laravel::Result<Redirect> {
    user.authorize(CategoryPolicy::update, &category).await?;

    let ip = Some(input.request().ip().to_string());
    let name = input.name.trim().to_string();
    let description = clean_optional_text(input.description.clone());
    let active = input.active.present().copied().unwrap_or(category.active);

    ensure_unique_name(&name, Some(category.id)).await?;
    let slug = if name != category.name {
        generate_unique_slug(&name, Some(category.id)).await?
    } else {
        category.slug.clone()
    };

    db::transaction(async |_| {
        update!(category {
            name: &name,
            slug: &slug,
            description: description.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "category.updated".to_string(),
            entity_type: "category".to_string(),
            entity_id: Some(category.id),
            summary: format!("Categoria atualizada: {}", category.name),
            metadata: Some(json!({ "slug": category.slug, "active": category.active })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Categoria atualizada com sucesso.")?;
    Ok(Redirect::to("/categorias"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    mut category: Category,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(CategoryPolicy::delete, &category).await?;

    let ip = Some(request.ip().to_string());
    let has_products = Product::query()
        .filter(Product::category_id.eq(category.id))
        .exists()
        .await?;

    if has_products {
        db::transaction(async |_| {
            update!(category { active: false }).await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "category.inactivated".to_string(),
                entity_type: "category".to_string(),
                entity_id: Some(category.id),
                summary: format!("Categoria inativada (possui produtos vinculados): {}", category.name),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash("toast", "Categoria inativada pois possui produtos vinculados.")?;
    } else {
        let cat_id = category.id;
        let cat_name = category.name.clone();

        db::transaction(async |_| {
            category.delete().await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "category.deleted".to_string(),
                entity_type: "category".to_string(),
                entity_id: Some(cat_id),
                summary: format!("Categoria excluída: {cat_name}"),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash("toast", "Categoria excluída com sucesso.")?;
    }

    Ok(Redirect::to("/categorias"))
}

async fn ensure_unique_name(name: &str, ignore_id: Option<i64>) -> laravel::Result<()> {
    let target = name.to_lowercase();
    let existing = Category::query().get().await?;
    let duplicate = existing
        .iter()
        .any(|c| Some(c.id) != ignore_id && c.name.trim().to_lowercase() == target);

    if duplicate {
        invalid!(name => "Já existe uma categoria cadastrada com este nome.");
    }

    Ok(())
}

async fn generate_unique_slug(name: &str, ignore_id: Option<i64>) -> laravel::Result<String> {
    let base = slugify(name);
    let mut candidate = base.clone();
    let mut suffix = 2u32;

    loop {
        let mut query = Category::query().filter(Category::slug.eq(&candidate));
        if let Some(id) = ignore_id {
            query = query.filter(Category::id.ne(id));
        }

        if !query.exists().await? {
            return Ok(candidate);
        }

        candidate = format!("{base}-{suffix}");
        suffix += 1;
    }
}
