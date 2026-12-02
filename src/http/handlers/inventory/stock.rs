use laravel::db::{self, col};
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::validation::{ValidRequest, invalid};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::stock::{MoveStockCmd, StockError, record_movement};
use crate::domain::money::{QTY_SCALE, line_cost_cents, validate_quantity_for_unit};
use crate::http::handlers::catalog::helpers::{clean_optional_text, like_pattern};
use crate::models::{Category, Product, StockMovement, StockMovementPolicy, StockMovementType, Unit, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum ManualMovementType {
    Entrada,
    Saida,
    Ajuste,
}

impl ManualMovementType {
    fn into_stock_movement_type(self) -> StockMovementType {
        match self {
            Self::Entrada => StockMovementType::Entrada,
            Self::Saida => StockMovementType::Saida,
            Self::Ajuste => StockMovementType::Ajuste,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Entrada => "entrada",
            Self::Saida => "saida",
            Self::Ajuste => "ajuste",
        }
    }
}

#[laravel::query]
#[derive(Serialize)]
pub struct InventoryFilters {
    #[validate(max_length(100))]
    pub search: Option<String>,
    pub category_id: Option<i64>,
    #[validate(one_of("all", "low", "zero"))]
    pub stock_filter: Option<String>,
    #[validate(one_of("active", "inactive", "all"))]
    pub status: Option<String>,
    pub movement_product_id: Option<i64>,
    pub movement_type: Option<StockMovementType>,
    #[validate(max_length(100))]
    pub movement_search: Option<String>,
}

#[derive(Serialize)]
pub struct InventoryKpis {
    pub total_active_products: i64,
    pub low_stock_count: i64,
    pub out_of_stock_count: i64,
    pub total_stock_cost_cents: i64,
}

#[derive(Serialize)]
pub struct InventoryProductRow {
    #[serde(flatten)]
    pub product: Product,
    pub stock_value_cents: i64,
}

#[derive(Serialize)]
pub struct ProductOption {
    pub id: i64,
    pub sku: String,
    pub name: String,
    pub unit: Unit,
    pub stock_milli: i64,
    pub cost_price_cents: i64,
    pub active: bool,
}

#[laravel::input]
#[validate(authenticated)]
pub struct StoreStockMovementInput {
    #[validate(required, min_value(1))]
    pub product_id: i64,
    pub movement_type: ManualMovementType,
    pub quantity_milli: Option<i64>,
    pub new_balance_milli: Option<i64>,
    pub unit_cost_cents: Option<i64>,
    #[validate(max_length(64))]
    pub document_number: Option<String>,
    #[validate(required, max_length(500))]
    pub reason: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<InventoryFilters>,
) -> laravel::Result<Page> {
    user.authorize(StockMovementPolicy::view_any, ()).await?;

    let kpis = compute_kpis().await?;

    let mut prod_query = Product::query().with(Product::category);

    match filters.status.as_deref() {
        Some("all") => {}
        Some("inactive") => {
            prod_query = prod_query.filter(Product::active.eq(false));
        }
        _ => {
            prod_query = prod_query.filter(Product::active.eq(true));
        }
    }

    if let Some(term) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = like_pattern(term);
        prod_query = prod_query.filter(db::raw!(
            "(LOWER(products.name) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(products.sku) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(COALESCE(products.barcode, '')) LIKE LOWER({pat}) ESCAPE '!')"
        ));
    }

    if let Some(category_id) = filters.category_id {
        prod_query = prod_query.filter(Product::category_id.eq(category_id));
    }

    match filters.stock_filter.as_deref() {
        Some("low") => {
            prod_query =
                prod_query.filter(Product::stock_milli.gt(0) & Product::stock_milli.le(Product::min_stock_milli));
        }
        Some("zero") => {
            prod_query = prod_query.filter(Product::stock_milli.le(0));
        }
        _ => {}
    }

    let products = prod_query
        .order_by(Product::stock_milli.asc())
        .order_by(Product::name.asc())
        .order_by(Product::id.asc())
        .paginate(15)
        .page_name("products_page")
        .await?
        .with_query_string()
        .map(|product| {
            let stock_value_cents = if product.stock_milli > 0 && product.cost_price_cents > 0 {
                line_cost_cents(product.stock_milli, product.cost_price_cents).unwrap_or(0)
            } else {
                0
            };
            InventoryProductRow {
                product,
                stock_value_cents,
            }
        });

    let mut mov_query = StockMovement::query().with((StockMovement::product, StockMovement::user));

    if let Some(product_id) = filters.movement_product_id {
        mov_query = mov_query.filter(StockMovement::product_id.eq(product_id));
    }

    if let Some(movement_type) = filters.movement_type {
        mov_query = mov_query.filter(StockMovement::movement_type.eq(movement_type));
    }

    if let Some(term) = filters
        .movement_search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let pat = like_pattern(term);
        mov_query = mov_query.filter(db::raw!(
            "(LOWER(COALESCE(stock_movements.document_number, '')) LIKE LOWER({pat}) ESCAPE '!' OR LOWER(stock_movements.reason) LIKE LOWER({pat}) ESCAPE '!')"
        ));
    }

    let movements = mov_query
        .order_by(StockMovement::created_at.desc())
        .order_by(StockMovement::id.desc())
        .paginate(20)
        .page_name("movements_page")
        .await?
        .with_query_string();

    let categories = Category::query()
        .order_by(Category::name.asc())
        .order_by(Category::id.asc())
        .get()
        .await?;

    let all_products: Vec<ProductOption> = Product::query()
        .order_by(Product::name.asc())
        .order_by(Product::id.asc())
        .get()
        .await?
        .into_iter()
        .map(|p| ProductOption {
            id: p.id,
            sku: p.sku,
            name: p.name,
            unit: p.unit,
            stock_milli: p.stock_milli,
            cost_price_cents: p.cost_price_cents,
            active: p.active,
        })
        .collect();

    let can_manage = user.can_manage_stock();

    Ok(inertia::render(
        "Inventory/Index",
        props! {
            kpis,
            products,
            movements,
            categories,
            all_products,
            filters,
            can_manage,
        },
    ))
}

pub async fn store_movement(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreStockMovementInput>,
) -> laravel::Result<Redirect> {
    user.authorize(StockMovementPolicy::create, ()).await?;

    let ip = Some(input.request().ip().to_string());
    let from_products = input
        .request()
        .header("referer")
        .is_some_and(|r| r.contains("/produtos"));

    let reason = input.reason.trim().to_string();
    if reason.is_empty() {
        invalid!(reason => "Informe o motivo da movimentação de estoque.");
    }

    if let Some(cost) = input.unit_cost_cents
        && cost < 0
    {
        invalid!(unit_cost_cents => "O custo unitário não pode ser negativo.");
    }

    let product = Product::find_or_fail(input.product_id).await?;
    if !product.active {
        invalid!(product_id => format!("Produto inativo não pode ser movimentado: {}.", product.name));
    }

    let delta_milli = compute_movement_delta(&product, &input)?;
    let movement_type = input.movement_type;
    let unit_cost_cents = input.unit_cost_cents;
    let document_number = clean_optional_text(input.document_number.clone());

    let result = db::transaction(async |_| {
        let movement = record_movement(MoveStockCmd {
            product_id: product.id,
            user_id: user.id,
            movement_type: movement_type.into_stock_movement_type(),
            quantity_delta_milli: delta_milli,
            unit_cost_cents,
            reference_type: Some("manual".to_string()),
            reference_id: None,
            document_number: document_number.clone(),
            reason: reason.clone(),
            allow_inactive: false,
        })
        .await?;

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: format!("stock.{}", movement_type.as_str()),
            entity_type: "product".to_string(),
            entity_id: Some(product.id),
            summary: format!(
                "Movimentação manual ({}) em {}: delta {} ({})",
                movement_type.as_str(),
                product.name,
                movement.quantity_delta_milli,
                reason
            ),
            metadata: Some(json!({
                "movement_id": movement.id,
                "movement_type": movement_type,
                "balance_before_milli": movement.balance_before_milli,
                "quantity_delta_milli": movement.quantity_delta_milli,
                "balance_after_milli": movement.balance_after_milli,
                "unit_cost_cents": movement.unit_cost_cents,
                "document_number": movement.document_number,
                "reason": movement.reason,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok(movement)
    })
    .await;

    if let Err(err) = result {
        if let Some(stock_err) = err.downcast_ref::<StockError>() {
            match stock_err {
                StockError::InsufficientStock { .. } | StockError::ZeroDelta => {
                    invalid!(quantity_milli => stock_err.to_string());
                }
                StockError::EmptyReason => {
                    invalid!(reason => stock_err.to_string());
                }
                StockError::InactiveProduct { .. } | StockError::ProductNotFound(_) => {
                    invalid!(product_id => stock_err.to_string());
                }
            }
        }
        return Err(err);
    }

    inertia::flash("toast", "Movimentação de estoque registrada com sucesso.")?;
    if from_products {
        Ok(Redirect::to("/produtos"))
    } else {
        Ok(Redirect::to("/estoque"))
    }
}

fn compute_movement_delta(product: &Product, input: &StoreStockMovementInput) -> laravel::Result<i64> {
    match input.movement_type {
        ManualMovementType::Entrada => {
            let Some(qty) = input.quantity_milli else {
                invalid!(quantity_milli => "Informe a quantidade para entrada de estoque.");
            };
            if let Err(err) = validate_quantity_for_unit(product.unit, qty) {
                invalid!(quantity_milli => err.to_string());
            }
            Ok(qty)
        }
        ManualMovementType::Saida => {
            let Some(qty) = input.quantity_milli else {
                invalid!(quantity_milli => "Informe a quantidade para saída de estoque.");
            };
            if let Err(err) = validate_quantity_for_unit(product.unit, qty) {
                invalid!(quantity_milli => err.to_string());
            }
            Ok(-qty)
        }
        ManualMovementType::Ajuste => {
            if let Some(target) = input.new_balance_milli {
                if product.unit.is_discrete() && target % QTY_SCALE != 0 {
                    invalid!(new_balance_milli => format!("Unidade {} exige quantidade inteira (sem fração).", product.unit.as_str()));
                }
                let delta = target.checked_sub(product.stock_milli).unwrap_or(0);
                if delta == 0 {
                    invalid!(new_balance_milli => "O novo saldo informado é igual ao saldo atual.");
                }
                Ok(delta)
            } else if let Some(qty) = input.quantity_milli {
                if qty == 0 {
                    invalid!(quantity_milli => "A quantidade do ajuste deve ser diferente de zero.");
                }
                if let Err(err) = validate_quantity_for_unit(product.unit, qty.abs()) {
                    invalid!(quantity_milli => err.to_string());
                }
                Ok(qty)
            } else {
                invalid!(quantity_milli => "Informe a diferença de ajuste ou o novo saldo desejado.");
            }
        }
    }
}

async fn compute_kpis() -> laravel::Result<InventoryKpis> {
    let active_rows: Vec<(i64, i64, i64)> = db::table("products")
        .select(["stock_milli", "min_stock_milli", "cost_price_cents"])
        .filter(col("active").eq(true))
        .get()
        .await?;

    let mut total_active_products: i64 = 0;
    let mut low_stock_count: i64 = 0;
    let mut out_of_stock_count: i64 = 0;
    let mut total_stock_cost_cents: i64 = 0;

    for (stock_milli, min_stock_milli, cost_price_cents) in active_rows {
        total_active_products += 1;
        if stock_milli <= 0 {
            out_of_stock_count += 1;
        } else {
            if stock_milli <= min_stock_milli {
                low_stock_count += 1;
            }
            if cost_price_cents > 0 {
                total_stock_cost_cents =
                    total_stock_cost_cents.saturating_add(line_cost_cents(stock_milli, cost_price_cents)?);
            }
        }
    }

    Ok(InventoryKpis {
        total_active_products,
        low_stock_count,
        out_of_stock_count,
        total_stock_cost_cents,
    })
}
