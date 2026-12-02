# Database Schema & Verified `src/domain/` Seams — Artemis ERP + PDV

This guide documents all **18 ERP + PDV domain tables** (plus 3 framework migrations = 21 total), all **14 `#[derive(Enum)]` types**, and the exact verified Rust API signatures under `src/domain/`.

---

## 1. Migration Inventory & Portability Rules

- Migrations live in `database/migrations/` and are compiled into the binary via `build.rs` and `laravel::db::migrations!("database/migrations")` in `src/app.rs`.
- **3 framework migrations:** `0001_01_01_000000_create_users_table.rs` (`users`, `sessions`), `0001_01_01_000001_create_cache_table.rs` (`laravel::cache::tables!()`), `0001_01_01_000002_create_jobs_table.rs` (`laravel::queue::tables!()`).
- **18 domain migrations:** `2026_01_01_000001` through `2026_01_01_000018`.
- **Portability:** All schemas work identically on **SQLite** and **PostgreSQL** — `VARCHAR` + `CHECK` (no native Postgres `ENUM`), `BIGINT` (`i64`) for money/quantities, `DATE` for accounting dates, `TIMESTAMP` for UTC instants, `LOWER(col) LIKE LOWER({pat}) ESCAPE '!'` for search, and `ON DELETE RESTRICT` on historical references.
- **Forward-only:** Never edit already-deployed migrations; generate new changes with `laravel make:migration <name>`.

---

## 2. All 18 Domain Tables (`database/migrations/2026_01_01_000001..18`)

| # | Table & Model | Key Columns & Defaults | Foreign Keys & Delete Policy | CHECK Constraints & Key Indexes |
| --- | --- | --- | --- | --- |
| 1 | `company_settings`<br>`CompanySettings` | Singleton `id = 1`, `trade_name(160)`, `legal_name(160)`, `cnpj(18)`, `state_registration?`, `phone?`, `email?`, `address?`, `city?`, `state(2)?`, `zip_code?`, `receipt_footer`, `allow_negative_stock=false`, `cost_method='weighted_avg'`, `max_operator_discount_bps=1000`, `default_credit_due_days=30`, `timezone='America/Sao_Paulo'`, `updated_at` | — | `cost_method IN ('weighted_avg','last_cost')`, `max_operator_discount_bps BETWEEN 0 AND 10000`, `default_credit_due_days >= 0` |
| 2 | `users`<br>`User` *(extended in `000002`)* | `id`, `name`, `email UNIQUE`, `email_verified_at?`, `password`, `remember_token?`, `role='operador_caixa'`, `active=true`, `last_login_at?`, `created_at`, `updated_at` | — | `role IN ('admin','gerente','operador_caixa','estoquista')`; indexes `(role)`, `(active)` |
| 3 | `audit_logs`<br>`AuditLog` | `id`, `user_id?`, `action(64)`, `entity_type(48)`, `entity_id?`, `summary`, `metadata_json?`, `ip_address(45)?`, `created_at` | `user_id -> users` (`SET NULL`) | Indexes `(entity_type, entity_id)`, `(user_id, created_at)`, `(created_at)` |
| 4 | `categories`<br>`Category` | `id`, `name(100) UNIQUE`, `slug(120) UNIQUE`, `description?`, `active=true`, `created_at`, `updated_at` | — | `UNIQUE(name)`, `UNIQUE(slug)` |
| 5 | `products`<br>`Product` | `id`, `category_id?`, `sku(50) UNIQUE`, `barcode(32)? UNIQUE`, `name(160)`, `description?`, `unit='UN'`, `cost_price_cents=0`, `sale_price_cents`, `stock_milli=0`, `min_stock_milli=0`, `image_url(500)?`, `active=true`, `created_at`, `updated_at` | `category_id -> categories` (`SET NULL`) | `unit IN ('UN','KG','CX','LT')`, `cost_price_cents >= 0`, `sale_price_cents > 0`, `min_stock_milli >= 0`; indexes `(name)`, `(category_id)`, `(active, stock_milli, min_stock_milli)` |
| 6 | `customers`<br>`Customer` | `id`, `person_type='PF'`, `name(160)`, `document(18)? UNIQUE`, `phone?`, `email?`, `address?`, `credit_limit_cents=0`, `notes?`, `active=true`, `created_at`, `updated_at` | — | `person_type IN ('PF','PJ')`, `credit_limit_cents >= 0`; indexes `(name)`, `(active)` |
| 7 | `suppliers`<br>`Supplier` | `id`, `name(160)`, `trade_name(160)?`, `cnpj(18)? UNIQUE`, `contact_name?`, `phone?`, `email?`, `address?`, `payment_terms_days=30`, `notes?`, `active=true`, `created_at`, `updated_at` | — | `payment_terms_days >= 0`; index `(name)` |
| 8 | `stock_movements`<br>`StockMovement` | `id`, `product_id`, `user_id`, `movement_type(24)`, `quantity_delta_milli`, `balance_before_milli`, `balance_after_milli`, `unit_cost_cents=0`, `reference_type(32)?`, `reference_id?`, `document_number(64)?`, `reason`, `created_at` | `product_id -> products` (`RESTRICT`), `user_id -> users` (`RESTRICT`) | `movement_type IN ('entrada','saida','ajuste','venda','estorno_venda','compra')`, `quantity_delta_milli != 0`; indexes `(product_id, created_at)`, `(movement_type, created_at)`, `(reference_type, reference_id)` |
| 9 | `cash_registers`<br>`CashRegister` | `id`, `code(20) UNIQUE`, `name(80)`, `active=true`, `created_at`, `updated_at` | — | `UNIQUE(code)` |
| 10 | `cash_sessions`<br>`CashSession` | `id`, `cash_register_id`, `user_id`, `closed_by?`, `status='open'`, `opening_balance_cents`, `opened_at`, `closed_at?`, `expected_{cash,pix,debit,credit,crediario}_cents?`, `counted_{cash,pix,debit,credit,crediario}_cents?`, `difference_{cash,total}_cents?`, `opening_notes?`, `closing_notes?`, `created_at`, `updated_at` | `cash_register_id -> cash_registers`, `user_id -> users`, `closed_by -> users` (all `RESTRICT`) | `status IN ('open','closed')`, `opening_balance_cents >= 0`; index `(status, opened_at)`; **partial unique indexes:** `idx_cash_sessions_open_register` on `(cash_register_id) WHERE status = 'open'` and `idx_cash_sessions_open_user` on `(user_id) WHERE status = 'open'` |
| 11 | `cash_movements`<br>`CashMovement` | `id`, `cash_session_id`, `user_id`, `movement_type(16)`, `amount_cents`, `reason`, `created_at` | `cash_session_id -> cash_sessions`, `user_id -> users` (all `RESTRICT`) | `movement_type IN ('suprimento','sangria')`, `amount_cents > 0`; index `(cash_session_id, created_at)` |
| 12 | `sales`<br>`Sale` | `id`, `code(24) UNIQUE`, `cash_session_id`, `user_id`, `customer_id?`, `status='completed'`, `subtotal_cents`, `order_discount_cents=0`, `discount_cents=0`, `total_cents`, `total_cost_cents=0`, `paid_cents`, `change_cents=0`, `notes?`, `sold_at`, `cancelled_at?`, `cancelled_by?`, `cancel_reason?`, `created_at`, `updated_at` | `cash_session_id`, `user_id`, `customer_id`, `cancelled_by` (all `RESTRICT`) | `status IN ('completed','cancelled')`, `subtotal_cents > 0`, `total_cents > 0`, discounts/cost/paid/change `>= 0`; indexes `(sold_at)`, `(cash_session_id, status)`, `(customer_id, sold_at)`, `(status, sold_at)` |
| 13 | `sale_items`<br>`SaleItem` | `id`, `sale_id`, `product_id`, `product_sku(50)`, `product_name(160)`, `unit(8)`, `quantity_milli`, `unit_price_cents`, `unit_cost_cents`, `line_gross_cents`, `discount_cents=0`, `line_total_cents`, `line_cost_cents`, `created_at` | `sale_id -> sales` (`CASCADE`), `product_id -> products` (`RESTRICT`) | `quantity_milli > 0`, `unit_price_cents > 0`, `line_gross_cents > 0`, cost/discount/line_total `>= 0`; indexes `(sale_id)`, `(product_id)` |
| 14 | `sale_payments`<br>`SalePayment` | `id`, `sale_id`, `method(20)`, `amount_cents`, `change_cents=0`, `net_amount_cents`, `installments=1`, `created_at` | `sale_id -> sales` (`CASCADE`) | `method IN ('dinheiro','pix','cartao_debito','cartao_credito','crediario')`, `amount_cents > 0`, `change_cents >= 0`, `net_amount_cents > 0`, `installments BETWEEN 1 AND 24`; indexes `(sale_id)`, `(method)` |
| 15 | `purchase_orders`<br>`PurchaseOrder` | `id`, `code(24) UNIQUE`, `supplier_id`, `user_id`, `received_by?`, `invoice_number(64)?`, `status='draft'`, `issue_date`, `due_date`, `received_at?`, `total_cents=0`, `installments=1`, `notes?`, `created_at`, `updated_at` | `supplier_id`, `user_id`, `received_by` (all `RESTRICT`) | `status IN ('draft','ordered','received','cancelled')`, `total_cents >= 0`, `installments BETWEEN 1 AND 12`; indexes `(supplier_id, status)`, `(status, issue_date)` |
| 16 | `purchase_items`<br>`PurchaseItem` | `id`, `purchase_order_id`, `product_id`, `quantity_milli`, `unit_cost_cents`, `line_total_cents`, `previous_cost_cents?`, `new_cost_cents?`, `created_at` | `purchase_order_id -> purchase_orders` (`CASCADE`), `product_id -> products` (`RESTRICT`) | `quantity_milli > 0`, `unit_cost_cents > 0`, `line_total_cents > 0`; indexes `(purchase_order_id)`, `(product_id)` |
| 17 | `financial_categories`<br>`FinancialCategory` | `id`, `code(24) UNIQUE`, `name(100) UNIQUE`, `kind(16)`, `dre_group(32)`, `is_system=false`, `active=true`, `created_at`, `updated_at` | — | `kind IN ('receita','despesa')`, `dre_group IN ('receita_vendas','estorno','outras_receitas','cmv_estoque','despesa_operacional')` |
| 18 | `financial_entries`<br>`FinancialEntry` | `id`, `entry_type(16)`, `category_id`, `description(200)`, `customer_id?`, `supplier_id?`, `sale_id?`, `purchase_order_id?`, `cash_session_id?`, `user_id`, `payment_method(20)?`, `installment_number=1`, `installment_total=1`, `amount_cents`, `paid_cents=0`, `status='pending'`, `competence_date`, `due_date`, `paid_at?`, `paid_by?`, `notes?`, `created_at`, `updated_at` | All 8 FKs (`category_id`, `customer_id`, `supplier_id`, `sale_id`, `purchase_order_id`, `cash_session_id`, `user_id`, `paid_by`) use `RESTRICT` | `entry_type IN ('payable','receivable')`, `payment_method IS NULL OR IN (7 methods)`, `amount_cents > 0`, `paid_cents >= 0`, `status IN ('pending','paid','cancelled')`; indexes `(entry_type, status, due_date)`, `(status, paid_at)`, `(competence_date, category_id)`, `(sale_id)`, `(purchase_order_id)`, `(customer_id, status)`, `(supplier_id, status)` |

---

## 3. All 14 `#[derive(Enum)]` Types (`src/models/`)

> **Watch the casing:** `Unit` and `PersonType` serialize as **`UPPERCASE`**; all other 12 enums serialize as **`snake_case`**.

| Enum | File | Serialized DB / JSON Values | Helper Methods |
| --- | --- | --- | --- |
| `Role` | `src/models/user.rs` | `"admin"`, `"gerente"`, `"operador_caixa"`, `"estoquista"` | `as_str()`, `label()` |
| `CostMethod` | `src/models/company_settings.rs` | `"weighted_avg"`, `"last_cost"` | — |
| `Unit` | `src/models/catalog.rs` | **`"UN"`, `"KG"`, `"CX"`, `"LT"`** | `is_discrete()`, `as_str()` |
| `PersonType` | `src/models/catalog.rs` | **`"PF"`, `"PJ"`** | — |
| `StockMovementType` | `src/models/stock_movement.rs` | `"entrada"`, `"saida"`, `"ajuste"`, `"venda"`, `"estorno_venda"`, `"compra"` | — |
| `CashSessionStatus` | `src/models/cash.rs` | `"open"`, `"closed"` | — |
| `CashMovementType` | `src/models/cash.rs` | `"suprimento"`, `"sangria"` | — |
| `SaleStatus` | `src/models/sale.rs` | `"completed"`, `"cancelled"` | — |
| `PaymentMethod` | `src/models/sale.rs` | `"dinheiro"`, `"pix"`, `"cartao_debito"`, `"cartao_credito"`, `"crediario"`, `"boleto"`, `"transferencia"` | `is_pos_method()`, `allows_installments()`, `as_str()` |
| `PurchaseStatus` | `src/models/purchase_order.rs` | `"draft"`, `"ordered"`, `"received"`, `"cancelled"` | — |
| `FinancialKind` | `src/models/finance.rs` | `"receita"`, `"despesa"` | — |
| `DreGroup` | `src/models/finance.rs` | `"receita_vendas"`, `"estorno"`, `"outras_receitas"`, `"cmv_estoque"`, `"despesa_operacional"` | — |
| `FinancialEntryType` | `src/models/finance.rs` | `"payable"`, `"receivable"` | — |
| `FinancialEntryStatus` | `src/models/finance.rs` | `"pending"`, `"paid"`, `"cancelled"` | — |

---

## 4. Verified `src/domain/` API Signatures

All `domain::ledger::*` functions join any active outer `db::transaction(...)` automatically (inner `db::transaction` creates a nested savepoint in `laravel-rust`).

### `src/domain/money.rs`
```rust
pub const QTY_SCALE: i64 = 1000;
pub const BPS_SCALE: i64 = 10_000;

#[derive(Debug, thiserror::Error, Status, PartialEq, Eq)]
pub enum MoneyError {
    NonPositiveQuantity,                         // 422
    FractionalDiscreteQuantity { unit: &'static str }, // 422
    InvalidAmount,                               // 422
    InvalidInstallments,                         // 422
    Overflow,                                    // 422
}

pub fn validate_quantity_for_unit(unit: Unit, qty_milli: i64) -> Result<(), MoneyError>;
pub fn line_gross_cents(quantity_milli: i64, unit_price_cents: i64) -> Result<i64, MoneyError>;
pub fn line_cost_cents(quantity_milli: i64, unit_cost_cents: i64) -> Result<i64, MoneyError>;
pub fn split_installments(total_cents: i64, count: i32) -> Result<Vec<i64>, MoneyError>;
pub fn weighted_avg_cost(
    old_stock_milli: i64,
    old_cost_cents: i64,
    qty_in_milli: i64,
    unit_cost_cents: i64,
) -> Result<i64, MoneyError>;
pub fn margin_bps(cost_price_cents: i64, sale_price_cents: i64) -> i64;
pub fn exceeds_discount_bps(discount_cents: i64, subtotal_cents: i64, max_bps: i64) -> bool;
```

### `src/domain/rbac.rs`
```rust
pub const ADMIN_ONLY: &[Role]  = &[Role::Admin];
pub const MANAGERS: &[Role]    = &[Role::Admin, Role::Gerente];
pub const POS_ROLES: &[Role]   = &[Role::Admin, Role::Gerente, Role::OperadorCaixa];
pub const STOCK_ROLES: &[Role] = &[Role::Admin, Role::Gerente, Role::Estoquista];
pub const ALL_ROLES: &[Role]   = &[Role::Admin, Role::Gerente, Role::OperadorCaixa, Role::Estoquista];

#[middleware]
pub async fn ensure_active_user(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response>;

#[middleware]
pub async fn ensure_role(
    auth: Auth<User>,
    request: Request,
    next: Next,
    allowed: &'static [Role],
) -> laravel::Result<Response>;
```

### `src/domain/codes.rs`
```rust
pub fn temp_code(prefix: &str) -> String;                       // "{prefix}-T-<12-char-ulid>"
pub fn format_code(prefix: &str, id: i64) -> String;            // "{prefix}-{id:06}"
pub async fn assign_sale_code(sale_id: i64) -> laravel::Result<String>;           // "VND-000001"
pub async fn assign_purchase_code(purchase_order_id: i64) -> laravel::Result<String>; // "CMP-000001"
```

### `src/domain/settings.rs`
```rust
#[derive(Clone, Debug, Serialize)]
pub struct CompanySnapshot {
    pub trade_name: String,
    pub legal_name: String,
    pub cnpj: String,
    pub receipt_footer: String,
    pub allow_negative_stock: bool,
    pub cost_method: CostMethod,
    pub max_operator_discount_bps: i64,
    pub default_credit_due_days: i32,
    pub timezone: String,
}

pub async fn current_company_settings() -> laravel::Result<CompanySnapshot>; // reads id=1 or Default
pub async fn ensure_company_settings() -> laravel::Result<CompanySettings>;  // idempotent insert id=1
```

### `src/domain/ledger/stock.rs`
```rust
#[derive(Debug, thiserror::Error, Status)]
pub enum StockError {
    ZeroDelta,                                                                       // 422
    EmptyReason,                                                                     // 422
    ProductNotFound(i64),                                                            // 404
    InactiveProduct { product_name: String },                                        // 422
    InsufficientStock { product_name: String, available_milli: i64, requested_milli: i64 }, // 422
}

pub struct MoveStockCmd {
    pub product_id: i64,
    pub user_id: i64,
    pub movement_type: StockMovementType,
    pub quantity_delta_milli: i64,
    pub unit_cost_cents: Option<i64>, // defaults to product.cost_price_cents
    pub reference_type: Option<String>,
    pub reference_id: Option<i64>,
    pub document_number: Option<String>,
    pub reason: String,
    pub allow_inactive: bool,         // false normally; true for EstornoVenda or product init
}

pub async fn record_movement(cmd: MoveStockCmd) -> laravel::Result<StockMovement>;
```

### `src/domain/ledger/finance.rs`
```rust
#[derive(Debug, thiserror::Error, Status)]
pub enum FinanceError {
    NonPositiveAmount,  // 422
    NegativePaidAmount, // 422
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SystemCategory {
    SalesPdv,            // SYS-VENDAS-PDV         (Receita / ReceitaVendas)
    SalesRefund,         // SYS-ESTORNO-VENDAS     (Despesa / Estorno)
    MerchandisePurchase, // SYS-COMPRA-MERCADORIAS (Despesa / CmvEstoque)
}

impl SystemCategory {
    pub fn spec(self) -> (&'static str, &'static str, FinancialKind, DreGroup);
}

pub async fn resolve_system_category(kind: SystemCategory) -> laravel::Result<FinancialCategory>;
pub async fn ensure_system_categories() -> laravel::Result<()>;

pub struct CreateEntryCmd {
    pub entry_type: FinancialEntryType,
    pub category_id: i64,
    pub description: String,
    pub customer_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub sale_id: Option<i64>,
    pub purchase_order_id: Option<i64>,
    pub cash_session_id: Option<i64>,
    pub user_id: i64,
    pub payment_method: Option<PaymentMethod>,
    pub installment_number: i32,
    pub installment_total: i32,
    pub amount_cents: i64,
    pub paid_cents: i64,
    pub status: FinancialEntryStatus,
    pub competence_date: Date,
    pub due_date: Date,
    pub paid_at: Option<Timestamp>,
    pub paid_by: Option<i64>,
    pub notes: Option<String>,
}
pub async fn create_entry(cmd: CreateEntryCmd) -> laravel::Result<FinancialEntry>;

pub struct CreateInstallmentsCmd {
    pub entry_type: FinancialEntryType,
    pub category_id: i64,
    pub description_prefix: String,
    pub customer_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub sale_id: Option<i64>,
    pub purchase_order_id: Option<i64>,
    pub cash_session_id: Option<i64>,
    pub user_id: i64,
    pub payment_method: Option<PaymentMethod>,
    pub total_cents: i64,
    pub installments: i32,
    pub competence_date: Date,
    pub first_due_date: Date,
    pub interval_days: i64,
    pub notes: Option<String>,
}
pub async fn create_installments(cmd: CreateInstallmentsCmd) -> laravel::Result<Vec<FinancialEntry>>;

pub async fn open_customer_receivables_cents(customer_id: i64) -> laravel::Result<i64>;
```

### `src/domain/ledger/audit.rs`
```rust
pub struct AuditCmd {
    pub user_id: Option<i64>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<i64>,
    pub summary: String,
    pub metadata: Option<serde_json::Value>,
    pub ip_address: Option<String>,
}

pub async fn record_audit(cmd: AuditCmd) -> laravel::Result<AuditLog>;
```
