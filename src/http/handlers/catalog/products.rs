use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::stock::{MoveStockCmd, record_movement};
use crate::domain::money::{QTY_SCALE, margin_bps, validate_quantity_for_unit};
use crate::http::handlers::catalog::helpers::{clean_optional_text, like_pattern};
use crate::models::{
    Category, Product, ProductPolicy, PurchaseItem, SaleItem, StockMovement, StockMovementType, Unit, User,
};

#[laravel::query]
#[derive(Serialize)]
pub struct ProductFilters {
    #[validate(max_length(100))]
    pub search: Option<String>,
    pub category_id: Option<i64>,
    #[validate(one_of("all", "active", "inactive"))]
    pub status: Option<String>,
    #[validate(one_of("all", "low", "zero"))]
    pub stock_alert: Option<String>,
}

#[derive(Serialize)]
pub struct ProductRow {
    #[serde(flatten)]
    pub product: Product,
    pub margin_bps: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreProductInput {
    pub category_id: Option<i64>,
    #[transform(uppercase)]
    #[validate(required, max_length(50))]
    pub sku: String,
    #[validate(max_length(32))]
    pub barcode: Option<String>,
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(2000))]
    pub description: Option<String>,
    pub unit: Unit,
    #[serde(default)]
    #[validate(min_value(0))]
    pub cost_price_cents: i64,
    #[validate(required, min_value(1))]
    pub sale_price_cents: i64,
    #[serde(default)]
    #[validate(min_value(0))]
    pub min_stock_milli: i64,
    pub initial_stock_milli: Option<i64>,
    #[validate(max_length(500))]
    pub image_url: Option<String>,
    pub active: Sometimes<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdateProductInput {
    pub category_id: Option<i64>,
    #[transform(uppercase)]
    #[validate(required, max_length(50))]
    pub sku: String,
    #[validate(max_length(32))]
    pub barcode: Option<String>,
    #[validate(required, max_length(160))]
    pub name: String,
    #[validate(max_length(2000))]
    pub description: Option<String>,
    pub unit: Unit,
    #[serde(default)]
    #[validate(min_value(0))]
    pub cost_price_cents: i64,
    #[validate(required, min_value(1))]
    pub sale_price_cents: i64,
    #[serde(default)]
    #[validate(min_value(0))]
    pub min_stock_milli: i64,
    #[validate(max_length(500))]
    pub image_url: Option<String>,
    pub active: Sometimes<bool>,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<ProductFilters>,
) -> laravel::Result<Page> {
    user.authorize(ProductPolicy::view_any, ()).await?;

    let mut query = Product::query().with(Product::category);

    if let Some(term) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = like_pattern(term);
        query = query.filter(db::raw!(
            "(LOWER(products.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(products.sku) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(products.barcode, '')) LIKE LOWER({pat}) ESCAPE '!')"
        ));
    }

    if let Some(category_id) = filters.category_id {
        query = query.filter(Product::category_id.eq(category_id));
    }

    match filters.status.as_deref() {
        Some("active") => {
            query = query.filter(Product::active.eq(true));
        }
        Some("inactive") => {
            query = query.filter(Product::active.eq(false));
        }
        _ => {}
    }

    match filters.stock_alert.as_deref() {
        Some("low") => {
            query = query.filter(Product::stock_milli.gt(0) & Product::stock_milli.le(Product::min_stock_milli));
        }
        Some("zero") => {
            query = query.filter(Product::stock_milli.le(0));
        }
        _ => {}
    }

    let products = query
        .order_by(Product::name.asc())
        .order_by(Product::id.asc())
        .paginate(20)
        .await?
        .appends(&filters)
        .map(|product| {
            let bps = margin_bps(product.cost_price_cents, product.sale_price_cents);
            ProductRow {
                product,
                margin_bps: bps,
            }
        });

    let categories = Category::query()
        .order_by(Category::name.asc())
        .order_by(Category::id.asc())
        .get()
        .await?;

    let can_manage = user.can_manage_catalog();

    Ok(inertia::render(
        "Catalog/Products/Index",
        props! {
            products,
            categories,
            filters,
            can_manage,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreProductInput>,
) -> laravel::Result<Redirect> {
    user.authorize(ProductPolicy::create, ()).await?;

    let ip = Some(input.request().ip().to_string());
    let sku = input.sku.trim().to_string();
    let barcode = clean_optional_text(input.barcode.clone());
    let name = input.name.trim().to_string();
    let description = clean_optional_text(input.description.clone());
    let image_url = clean_optional_text(input.image_url.clone());
    let active = input.active.present().copied().unwrap_or(true);

    if let Some(cat_id) = input.category_id {
        ensure_category_exists(cat_id).await?;
    }

    ensure_unique_sku(&sku, None).await?;
    if let Some(ref code) = barcode {
        ensure_unique_barcode(code, None).await?;
    }

    if input.min_stock_milli > 0
        && let Err(err) = validate_quantity_for_unit(input.unit, input.min_stock_milli)
    {
        invalid!(min_stock_milli => err.to_string());
    }

    let initial_stock_milli = input.initial_stock_milli.unwrap_or(0);
    if initial_stock_milli < 0 {
        invalid!(initial_stock_milli => "O estoque inicial não pode ser negativo.");
    }
    if initial_stock_milli > 0
        && let Err(err) = validate_quantity_for_unit(input.unit, initial_stock_milli)
    {
        invalid!(initial_stock_milli => err.to_string());
    }

    let unit = input.unit;
    let category_id = input.category_id;
    let cost_price_cents = input.cost_price_cents;
    let sale_price_cents = input.sale_price_cents;
    let min_stock_milli = input.min_stock_milli;

    db::transaction(async |_| {
        let product = create!(Product {
            category_id,
            sku: &sku,
            barcode: barcode.clone(),
            name: &name,
            description: description.clone(),
            unit,
            cost_price_cents,
            sale_price_cents,
            stock_milli: 0,
            min_stock_milli,
            image_url: image_url.clone(),
            active,
        })
        .await?;

        if initial_stock_milli > 0 {
            record_movement(MoveStockCmd {
                product_id: product.id,
                user_id: user.id,
                movement_type: StockMovementType::Entrada,
                quantity_delta_milli: initial_stock_milli,
                unit_cost_cents: Some(cost_price_cents),
                reference_type: Some("manual".to_string()),
                reference_id: None,
                document_number: Some("ESTOQUE-INICIAL".to_string()),
                reason: "Estoque inicial no cadastro do produto".to_string(),
                allow_inactive: true,
            })
            .await?;
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "product.created".to_string(),
            entity_type: "product".to_string(),
            entity_id: Some(product.id),
            summary: format!("Produto cadastrado: {} ({})", product.name, product.sku),
            metadata: Some(json!({
                "sku": product.sku,
                "unit": product.unit,
                "cost_price_cents": product.cost_price_cents,
                "sale_price_cents": product.sale_price_cents,
                "initial_stock_milli": initial_stock_milli,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Produto cadastrado com sucesso.")?;
    Ok(Redirect::to("/produtos"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    mut product: Product,
    input: ValidRequest<UpdateProductInput>,
) -> laravel::Result<Redirect> {
    user.authorize(ProductPolicy::update, &product).await?;

    let ip = Some(input.request().ip().to_string());
    let sku = input.sku.trim().to_string();
    let barcode = clean_optional_text(input.barcode.clone());
    let name = input.name.trim().to_string();
    let description = clean_optional_text(input.description.clone());
    let image_url = clean_optional_text(input.image_url.clone());
    let active = input.active.present().copied().unwrap_or(product.active);

    if let Some(cat_id) = input.category_id {
        ensure_category_exists(cat_id).await?;
    }

    ensure_unique_sku(&sku, Some(product.id)).await?;
    if let Some(ref code) = barcode {
        ensure_unique_barcode(code, Some(product.id)).await?;
    }

    if input.unit.is_discrete() && product.stock_milli % QTY_SCALE != 0 {
        invalid!(unit => "Não é possível alterar para unidade inteira enquanto o estoque atual possuir fração.");
    }

    if input.min_stock_milli > 0
        && let Err(err) = validate_quantity_for_unit(input.unit, input.min_stock_milli)
    {
        invalid!(min_stock_milli => err.to_string());
    }

    let unit = input.unit;
    let category_id = input.category_id;
    let cost_price_cents = input.cost_price_cents;
    let sale_price_cents = input.sale_price_cents;
    let min_stock_milli = input.min_stock_milli;

    db::transaction(async |_| {
        update!(product {
            category_id,
            sku: &sku,
            barcode: barcode.clone(),
            name: &name,
            description: description.clone(),
            unit,
            cost_price_cents,
            sale_price_cents,
            min_stock_milli,
            image_url: image_url.clone(),
            active,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "product.updated".to_string(),
            entity_type: "product".to_string(),
            entity_id: Some(product.id),
            summary: format!("Produto atualizado: {} ({})", product.name, product.sku),
            metadata: Some(json!({
                "sku": product.sku,
                "unit": product.unit,
                "cost_price_cents": product.cost_price_cents,
                "sale_price_cents": product.sale_price_cents,
                "active": product.active,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(())
    })
    .await?;

    inertia::flash("toast", "Produto atualizado com sucesso.")?;
    Ok(Redirect::to("/produtos"))
}

pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    mut product: Product,
    request: Request,
) -> laravel::Result<Redirect> {
    user.authorize(ProductPolicy::delete, &product).await?;

    let ip = Some(request.ip().to_string());
    let has_movements = StockMovement::query()
        .filter(StockMovement::product_id.eq(product.id))
        .exists()
        .await?;
    let has_sales = SaleItem::query()
        .filter(SaleItem::product_id.eq(product.id))
        .exists()
        .await?;
    let has_purchases = PurchaseItem::query()
        .filter(PurchaseItem::product_id.eq(product.id))
        .exists()
        .await?;

    let is_referenced = has_movements || has_sales || has_purchases || product.stock_milli != 0;

    if is_referenced {
        db::transaction(async |_| {
            update!(product { active: false }).await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "product.inactivated".to_string(),
                entity_type: "product".to_string(),
                entity_id: Some(product.id),
                summary: format!(
                    "Produto inativado (possui histórico vinculado): {} ({})",
                    product.name, product.sku
                ),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash(
            "toast",
            "Produto inativado pois possui movimentações ou histórico vinculado.",
        )?;
    } else {
        let product_id = product.id;
        let product_name = product.name.clone();
        let product_sku = product.sku.clone();

        db::transaction(async |_| {
            product.delete().await?;

            record_audit(AuditCmd {
                user_id: Some(user.id),
                action: "product.deleted".to_string(),
                entity_type: "product".to_string(),
                entity_id: Some(product_id),
                summary: format!("Produto excluído: {product_name} ({product_sku})"),
                metadata: None,
                ip_address: ip.clone(),
            })
            .await?;

            Ok(())
        })
        .await?;

        inertia::flash("toast", "Produto excluído com sucesso.")?;
    }

    Ok(Redirect::to("/produtos"))
}

async fn ensure_category_exists(category_id: i64) -> laravel::Result<()> {
    if Category::find(category_id).await?.is_none() {
        invalid!(category_id => "Categoria selecionada não foi encontrada.");
    }
    Ok(())
}

async fn ensure_unique_sku(sku: &str, ignore_id: Option<i64>) -> laravel::Result<()> {
    let mut query = Product::query().filter(db::raw!("LOWER(products.sku) = LOWER({sku})"));
    if let Some(id) = ignore_id {
        query = query.filter(Product::id.ne(id));
    }

    if query.exists().await? {
        invalid!(sku => "Já existe um produto cadastrado com este SKU.");
    }
    Ok(())
}

async fn ensure_unique_barcode(barcode: &str, ignore_id: Option<i64>) -> laravel::Result<()> {
    let mut query = Product::query().filter(Product::barcode.eq(barcode));
    if let Some(id) = ignore_id {
        query = query.filter(Product::id.ne(id));
    }

    if query.exists().await? {
        invalid!(barcode => "Já existe um produto cadastrado com este código de barras (EAN).");
    }
    Ok(())
}
