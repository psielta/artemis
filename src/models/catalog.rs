use laravel::auth::policy;
use laravel::model::{BelongsTo, HasMany, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use crate::models::{PurchaseOrder, Sale, StockMovement, User};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "UPPERCASE")]
pub enum Unit {
    Un,
    Kg,
    Cx,
    Lt,
}

impl Unit {
    pub fn is_discrete(self) -> bool {
        matches!(self, Self::Un | Self::Cx)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Un => "UN",
            Self::Kg => "KG",
            Self::Cx => "CX",
            Self::Lt => "LT",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "UPPERCASE")]
pub enum PersonType {
    Pf,
    Pj,
}

#[model]
pub struct Category {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub description: Option<String>,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub products: HasMany<Product>,
}

pub struct CategoryPolicy;

#[policy]
impl CategoryPolicy {
    pub fn view_any(user: &User) -> bool {
        user.active
    }

    pub fn create(user: &User) -> bool {
        user.can_manage_catalog()
    }

    pub fn update(user: &User, _category: &Category) -> bool {
        user.can_manage_catalog()
    }

    pub fn delete(user: &User, _category: &Category) -> bool {
        user.can_manage_catalog()
    }
}

#[model]
pub struct Product {
    pub id: i64,
    pub category_id: Option<i64>,
    pub sku: String,
    pub barcode: Option<String>,
    pub name: String,
    pub description: Option<String>,
    #[default]
    pub unit: Unit,
    #[default]
    pub cost_price_cents: i64,
    pub sale_price_cents: i64,
    #[default]
    pub stock_milli: i64,
    #[default]
    pub min_stock_milli: i64,
    pub image_url: Option<String>,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub category: BelongsTo<Option<Category>>,
    #[has_many]
    pub stock_movements: HasMany<StockMovement>,
}

pub struct ProductPolicy;

#[policy]
impl ProductPolicy {
    pub fn view_any(user: &User) -> bool {
        user.active
    }

    pub fn view(user: &User, _product: &Product) -> bool {
        user.active
    }

    pub fn create(user: &User) -> bool {
        user.can_manage_catalog()
    }

    pub fn update(user: &User, _product: &Product) -> bool {
        user.can_manage_catalog()
    }

    pub fn delete(user: &User, _product: &Product) -> bool {
        user.can_manage_catalog()
    }
}

#[model]
pub struct Customer {
    pub id: i64,
    #[default]
    pub person_type: PersonType,
    pub name: String,
    pub document: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    #[default]
    pub credit_limit_cents: i64,
    pub notes: Option<String>,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub sales: HasMany<Sale>,
}

pub struct CustomerPolicy;

#[policy]
impl CustomerPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn view(user: &User, _customer: &Customer) -> bool {
        user.can_use_pos()
    }

    pub fn create(user: &User) -> bool {
        user.can_use_pos()
    }

    pub fn update(user: &User, _customer: &Customer) -> bool {
        user.can_use_pos()
    }

    pub fn update_credit_limit(user: &User, _customer: &Customer) -> bool {
        user.can_edit_credit_limit()
    }

    pub fn delete(user: &User, _customer: &Customer) -> bool {
        user.is_manager_or_above()
    }
}

#[model]
pub struct Supplier {
    pub id: i64,
    pub name: String,
    pub trade_name: Option<String>,
    pub cnpj: Option<String>,
    pub contact_name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    #[default]
    pub payment_terms_days: i32,
    pub notes: Option<String>,
    #[default]
    pub active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many]
    pub purchase_orders: HasMany<PurchaseOrder>,
}

pub struct SupplierPolicy;

#[policy]
impl SupplierPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_manage_catalog()
    }

    pub fn view(user: &User, _supplier: &Supplier) -> bool {
        user.can_manage_catalog()
    }

    pub fn create(user: &User) -> bool {
        user.can_manage_catalog()
    }

    pub fn update(user: &User, _supplier: &Supplier) -> bool {
        user.can_manage_catalog()
    }

    pub fn delete(user: &User, _supplier: &Supplier) -> bool {
        user.can_manage_catalog()
    }
}
