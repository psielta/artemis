# System Architecture & Route Ownership — Artemis ERP + PDV

This guide documents the end-to-end request lifecycle, middleware chain, all **72 Artemis ERP + PDV web routes** (plus 4 API/framework/fallback routes shown by `laravel route:list`), shared Inertia props, and Inertia page mapping.

---

## 1. Layered Request Lifecycle

```text
HTTP Request
  │
  ▼
src/main.rs ──► src/lib.rs (crate `app`) ──► src/app.rs (`Application::configure()`)
  │
  ├── Health check: GET /up
  ├── API routes (`src/routes/api.rs`): /api/version
  ├── Channels (`src/routes/channels.rs`): POST /broadcasting/auth
  └── Web routes (`src/routes/web.rs`)
        │
        ├── Global Web Middleware:
        │     • Framework session, cookies, CSRF (`PreventRequestForgery`)
        │     • `HandleInertiaRequests` (`src/http/middleware/handle_inertia_requests.rs`)
        │
        ├── Guest Group: `RedirectIfAuthenticated` -> /login
        │
        └── Authenticated Group: `(Authenticate, ensure_active_user)`
              │
              ├── Route-level RBAC middleware: `ensure_role(ADMIN_ONLY | MANAGERS | POS_ROLES | STOCK_ROLES)`
              │
              ▼
            Handler (`src/http/handlers/<domain>/*.rs`)
              ├── Input validation & policy auth: `Valid<T>`, `ValidRequest<T>`, `Query<T>`, `user.authorize(...)`
              ├── Domain seams (`src/domain/{money,rbac,codes,settings,ledger/*}.rs`)
              ├── Models (`src/models/*.rs`) & `db::transaction` / `db::transaction_with_attempts(3, ...)`
              └── Response:
                    • `inertia::render("<Domain>/<Page>", props! { ... })` -> `resources/js/pages/<Domain>/<Page>.tsx`
                    • `inertia::flash("toast"|"error", ...)` + `Redirect::to(...)`
                    • Pure JSON (`Json(...)` / `Created(...)`) for PDV AJAX endpoints & JSON API callers
```

### Bootstrap Details (`src/app.rs`)
- `.with_migrations(laravel::db::migrations!("database/migrations"))` — compiles all 21 Rust migrations via `build.rs`.
- `.with_schema(laravel::db::schema!("database/schema"))`
- `.with_auth(|auth, _| { auth.session::<model::Users<User>>(); })` — session auth backed by `crate::models::User`.
- `.with_routing(...)` — mounts `routes::web::routes`, `routes::api::routes`, `routes::channels::routes`, and `.health("/up")`.
- `.with_middleware(...)` — appends `inertia::middleware(HandleInertiaRequests)` to the `web` group.

### Dual Inertia / Pure-JSON Response Helper (`src/http/handlers/pos/errors.rs`)
POS session, register, and sale-cancellation handlers detect whether the caller is an Inertia visit or a direct JSON client using:

```rust
pub fn wants_pure_json(request: &Request) -> bool {
    request.wants_json() && request.header("x-inertia").is_none()
}
```

- When `wants_pure_json` is `true` (e.g., `fetch` with `Accept: application/json` or `app.post(...).json(...)` in feature tests), handlers return JSON (`200 OK` / `201 Created`).
- Otherwise (Inertia forms/visits), handlers flash a toast via `inertia::flash("toast", ...)` and return a `Redirect`.
- `POST /pdv/vendas` (`pos::sales::store`) always returns `(StatusCode::CREATED, Json(FinalizeSaleResponse))` because `resources/js/pages/Pos/Index.tsx` submits sales via `posFetchJson` to render the 80mm receipt modal in-place without dropping PDV state.

---

## 2. Complete Route Ownership Map

`laravel route:list` outputs **76** route rows: **72** Artemis ERP + PDV web routes across 8 route modules + **4** API/framework/fallback routes (plus `.health("/up")` configured in `src/app.rs`).

### A. Auth & Profile — `src/routes/web.rs` (7 routes)

| Method | URI | Handler (`src/http/handlers/auth.rs`) | Middleware / Auth |
| --- | --- | --- | --- |
| `GET` | `/` | `auth::home` | Public (redirects to `/dashboard` or `/login`) |
| `GET` | `/login` | `auth::show_login` | `RedirectIfAuthenticated` (`#[laravel::auth::page(login)]`) |
| `POST` | `/login` | `auth::login` | `RedirectIfAuthenticated` (rejects inactive users) |
| `POST` | `/logout` | `auth::logout` | `Authenticate`, `ensure_active_user` |
| `GET` | `/perfil` | `auth::show_profile` | `Authenticate`, `ensure_active_user` |
| `PUT` | `/perfil` | `auth::update_profile` | `Authenticate`, `ensure_active_user` |
| `PUT` | `/perfil/senha` | `auth::update_password` | `Authenticate`, `ensure_active_user` |

### B. Dashboard — `src/routes/dashboard.rs` (1 route)

| Method | URI | Handler (`src/http/handlers/dashboard/mod.rs`) | Middleware / Auth |
| --- | --- | --- | --- |
| `GET` | `/dashboard` | `dashboard::index` | All active roles (`#[laravel::auth::page(home)]`; adapts `view_mode`: `"executive"` for Admin/Gerente, `"pos"` for OperadorCaixa, `"stock"` for Estoquista) |

### C. Catalog (Categories, Products, Suppliers, Customers) — `src/routes/catalog.rs` (16 routes)

| Method | URI | Handler (`src/http/handlers/catalog/*`) | Route RBAC | Handler Guards / Notes |
| --- | --- | --- | --- | --- |
| `GET` | `/categorias` | `categories::index` | All active roles | `CategoryPolicy::view_any` |
| `POST` | `/categorias` | `categories::store` | `STOCK_ROLES` | `CategoryPolicy::create` |
| `PUT` | `/categorias/{category}` | `categories::update` | `STOCK_ROLES` | `CategoryPolicy::update` |
| `DELETE` | `/categorias/{category}` | `categories::destroy` | `STOCK_ROLES` | Soft-inactivates if linked products exist |
| `GET` | `/produtos` | `products::index` | All active roles | `ProductPolicy::view_any` |
| `POST` | `/produtos` | `products::store` | `STOCK_ROLES` | Initial stock goes through `record_movement` |
| `PUT` | `/produtos/{product}` | `products::update` | `STOCK_ROLES` | Does not directly mutate `stock_milli` |
| `DELETE` | `/produtos/{product}` | `products::destroy` | `STOCK_ROLES` | Soft-inactivates if referenced in history |
| `GET` | `/fornecedores` | `suppliers::index` | `STOCK_ROLES` | `SupplierPolicy::view_any` |
| `POST` | `/fornecedores` | `suppliers::store` | `STOCK_ROLES` | Normalizes/validates 14-digit CNPJ |
| `PUT` | `/fornecedores/{supplier}` | `suppliers::update` | `STOCK_ROLES` | `SupplierPolicy::update` |
| `DELETE` | `/fornecedores/{supplier}` | `suppliers::destroy` | `STOCK_ROLES` | Soft-inactivates if referenced |
| `GET` | `/clientes` | `customers::index` | `POS_ROLES` | Computes `open_receivables_cents` & `available_credit_cents` |
| `POST` | `/clientes` | `customers::store` | `POS_ROLES` | **Handler guard:** non-zero `credit_limit_cents` or `active: false` requires `MANAGERS` (`403`) |
| `PUT` | `/clientes/{customer}` | `customers::update` | `POS_ROLES` | **Handler guard:** modifying `credit_limit_cents` or `active` requires `MANAGERS` (`403`) |
| `DELETE` | `/clientes/{customer}` | `customers::destroy` | `MANAGERS` | Soft-inactivates if customer has sales/entries |

### D. Inventory — `src/routes/inventory.rs` (2 routes)

| Method | URI | Handler (`src/http/handlers/inventory/stock.rs`) | Route RBAC | Handler Guards / Notes |
| --- | --- | --- | --- | --- |
| `GET` | `/estoque` | `stock::index` | All active roles | Dual paginators (`products_page`, `movements_page`) |
| `POST` | `/estoque/movimentacoes` | `stock::store_movement` | `STOCK_ROLES` | Manual `entrada` / `saida` / `ajuste` via `domain::ledger::stock::record_movement` |

### E. POS, Cash Registers, Cash Sessions & Sales — `src/routes/pos.rs` (16 routes)

All 16 routes sit inside `ensure_role(POS_ROLES)` (`Admin`, `Gerente`, `OperadorCaixa`), with stricter `#[policy]` and handler checks noted below:

| Method | URI | Handler (`src/http/handlers/pos/*`) | Handler Policy / Guard |
| --- | --- | --- | --- |
| `GET` | `/pdv` | `pdv::index` | Renders `Pos/Index` with open session, available registers, active categories & up to 100 products |
| `GET` | `/pdv/produtos` | `pdv::search_products` | JSON search (prioritizes exact `barcode`/`sku` matches) |
| `GET` | `/pdv/clientes` | `pdv::search_customers` | JSON search returning `PosCustomerSummary` with live `available_credit_cents` |
| `POST` | `/pdv/vendas` | `sales::store` | `SalePolicy::create`; enforces open session, unit qty, operator discount cap (`403`), multi-payment/change, crediário limit, atomic stock & finance |
| `GET` | `/caixa` | `sessions::index` | Operators see own history; Managers see all sessions |
| `POST` | `/caixa/terminais` | `registers::store` | **`CashRegisterPolicy::manage` (`MANAGERS` only, `403`)** |
| `PUT` | `/caixa/terminais/{cash_register}` | `registers::update` | **`CashRegisterPolicy::manage` (`MANAGERS` only, `403`)**; blocks deactivation if session open (`409`) |
| `POST` | `/caixa/terminais/{cash_register}/toggle` | `registers::toggle` | **`CashRegisterPolicy::manage` (`MANAGERS` only, `403`)**; blocks deactivation if session open (`409`) |
| `POST` | `/caixa/sessoes` | `sessions::store` | `CashSessionPolicy::open`; rejects busy register/operator (`409`) or inactive register (`422`) |
| `GET` | `/caixa/sessoes/{cash_session}` | `sessions::show` | `CashSessionPolicy::view` (own session or `MANAGERS`) |
| `POST` | `/caixa/sessoes/{cash_session}/movimentos` | `sessions::store_movement` | `CashSessionPolicy::move_cash`; `sangria` capped by live `expected_cash_cents` (`422`) |
| `POST` | `/caixa/sessoes/{cash_session}/fechar` | `sessions::close` | `CashSessionPolicy::close` (own or `MANAGERS`); atomic `WHERE status = 'open'` (`409` on replay) |
| `GET` | `/vendas` | `sales::index` | Operators see own sales only; Managers see all |
| `GET` | `/vendas/{sale}` | `sales::show` | `SalePolicy::view` (own or `MANAGERS`); margin/cost/financial entries only exposed to `MANAGERS` |
| `GET` | `/vendas/{sale}/cupom` | `receipt::show` | `SalePolicy::view`; renders standalone printable `Sales/Receipt` |
| `POST` | `/vendas/{sale}/cancelar` | `sales::cancel` | **`SalePolicy::cancel` (`MANAGERS` only, `403`)**; atomic `WHERE status = 'completed'` (`409` on replay) |

### F. Purchasing — `src/routes/purchasing.rs` (9 routes)

All 9 routes sit inside `ensure_role(STOCK_ROLES)` (`Admin`, `Gerente`, `Estoquista`):

| Method | URI | Handler (`src/http/handlers/purchasing/*`) | Handler Notes |
| --- | --- | --- | --- |
| `GET` | `/compras` | `orders::index` | Paginated orders + open/monthly KPIs |
| `GET` | `/compras/nova` | `orders::create` | Renders `Purchasing/Form` (`order: null`) |
| `POST` | `/compras` | `orders::store` | Creates `draft` or `ordered` PO with `CMP-000001` code |
| `GET` | `/compras/{purchase}` | `orders::show` | Renders `Purchasing/Show` with live weighted/last cost previews & linked payables |
| `GET` | `/compras/{purchase}/editar` | `orders::edit` | Editable only while `draft` or `ordered` |
| `PUT` | `/compras/{purchase}` | `orders::update` | Atomic `WHERE status IN ('draft', 'ordered')` (`409` otherwise) |
| `POST` | `/compras/{purchase}/ordenar` | `transitions::mark_ordered` | Atomic `WHERE status = 'draft'` (`409` otherwise) |
| `POST` | `/compras/{purchase}/cancelar` | `transitions::cancel` | `Estoquista`: `draft` only (`403` on `ordered`); `Admin`/`Gerente`: `draft` or `ordered` |
| `POST` | `/compras/{purchase}/receber` | `receipts::store` | Atomic `WHERE status IN ('draft', 'ordered')` (`409` on replay); updates cost, stock (`compra`), and payables |

### G. Finance, Cash Flow & DRE — `src/routes/finance.rs` (12 routes)

All 12 routes sit under `.prefix("/financeiro").middleware(ensure_role(MANAGERS))` (`Admin`, `Gerente`):

| Method | URI | Handler (`src/http/handlers/finance/*`) | Handler Notes |
| --- | --- | --- | --- |
| `GET` | `/financeiro/contas-pagar` | `entries::payables_index` | Renders `Finance/Entries/Index` (`entry_type: "payable"`) |
| `GET` | `/financeiro/contas-receber` | `entries::receivables_index` | Renders `Finance/Entries/Index` (`entry_type: "receivable"`) |
| `POST` | `/financeiro/lancamentos` | `entries::store` | Manual entry (`mark_as_paid` -> 1 paid entry, or 1..=24 pending installments) |
| `PUT` | `/financeiro/lancamentos/{entry}` | `entries::update` | Atomic `WHERE status = 'pending'` (`409` otherwise) |
| `POST` | `/financeiro/lancamentos/{entry}/baixar` | `entries::settle` | Atomic `WHERE status = 'pending'` -> `paid` (`409` on replay) |
| `POST` | `/financeiro/lancamentos/{entry}/cancelar` | `entries::cancel` | Atomic `WHERE status = 'pending'` -> `cancelled` (`409` on replay) |
| `GET` | `/financeiro/categorias` | `categories::index` | Lists system + custom financial categories with entry counts |
| `POST` | `/financeiro/categorias` | `categories::store` | Validates `kind` <-> `dre_group` compatibility |
| `PUT` | `/financeiro/categorias/{category}` | `categories::update` | Blocks altering `code`/`kind`/`dre_group` or deactivating `is_system` categories (`422`) |
| `DELETE` | `/financeiro/categorias/{category}` | `categories::destroy` | Blocks deleting `is_system` or referenced categories (`422`) |
| `GET` | `/financeiro/fluxo-caixa` | `cashflow::index` | Daily realized (`paid_at`) + projected (`due_date`) cash flow |
| `GET` | `/financeiro/dre` | `dre::index` | Managerial DRE statement & category breakdowns |

### H. Administration — `src/routes/admin.rs` (9 routes)

| Method | URI | Handler (`src/http/handlers/admin/*`) | Route RBAC | Handler Notes |
| --- | --- | --- | --- | --- |
| `GET` | `/usuarios` | `users::index` | `MANAGERS` | Read-only for `Gerente` (`can_manage: false`) |
| `GET` | `/configuracoes` | `settings::show` | `MANAGERS` | Read-only for `Gerente` (`can_edit: false`) |
| `GET` | `/auditoria` | `audit::index` | `MANAGERS` | Filterable audit log (`user_id`, `action`, `entity_type`, `search`, `date_from`, `date_to`) |
| `POST` | `/usuarios` | `users::store` | `ADMIN_ONLY` | Unique lowercase email |
| `PUT` | `/usuarios/{user}` | `users::update` | `ADMIN_ONLY` | Protects self-deactivation & last active admin (`422`) |
| `PATCH` | `/usuarios/{user}` | `users::update` | `ADMIN_ONLY` | Alias of `PUT /usuarios/{user}` |
| `PUT` | `/usuarios/{user}/senha` | `users::update_password` | `ADMIN_ONLY` | Admin password reset |
| `DELETE` | `/usuarios/{user}` | `users::destroy` | `ADMIN_ONLY` | Soft-deactivates (`active = false`); protects self & last active admin (`422`) |
| `PUT` | `/configuracoes` | `settings::update` | `ADMIN_ONLY` | Validates IANA `TimeZone` & 14-digit CNPJ |

### I. API, Framework & Fallback Routes (4 rows in `laravel route:list` + `/up`)

| Method | URI | Source | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/version` | `src/routes/api.rs` | Returns `{ "laravel": laravel::VERSION }` |
| `POST` | `/broadcasting/auth` | `src/routes/channels.rs` / framework | Channel auth endpoint |
| `GET\|POST` | `/_workflow/resume` | `laravel-rust` framework | Workflow resume endpoint |
| `ANY` | `/{fallback}` | `src/routes/web.rs` | `laravel::abort(404)` -> Inertia `Error` page |
| `GET` | `/up` | `src/app.rs` (`.health("/up")`) | Built-in health endpoint |

---

## 3. Shared Inertia Props (`HandleInertiaRequests`)

Defined in `src/http/middleware/handle_inertia_requests.rs` and typed as `SharedPageProps` in `resources/js/types/erp.ts`:

```ts
export interface SharedPageProps {
    [key: string]: unknown;
    name: string;                    // laravel::config().app.name
    auth: {
        user: {
            id: number;
            name: string;
            email: string;
            role: 'admin' | 'gerente' | 'operador_caixa' | 'estoquista';
            active: boolean;
        } | null;
    };
    company: {
        trade_name: string;
        legal_name: string;
        cnpj: string;
        receipt_footer: string;
        allow_negative_stock: boolean;
        max_operator_discount_bps: number;
        default_credit_due_days: number;
        timezone: string;
    };
    flash?: {
        toast?: string | null;       // session keys "toast" or "status"
        error?: string | null;       // session key "error"
    };
}
```

- **Flash dual-source convention:** `AppLayout.tsx` reads **both** `usePage().flash` (populated by `inertia::flash(...)`) **and** `props.flash` (populated by session flash in `HandleInertiaRequests::share`), always checking `typeof === 'string'`.
- **Error page:** `HandleInertiaRequests::error_page()` returns `Some("Error")`, rendering `resources/js/pages/Error.tsx` for HTTP errors (403, 404, 419, 500, etc.).
- **Sensitive fields:** `User.password` and `User.remember_token` carry `#[serde(skip)]`, and `AuthUserProp` exposes only `{ id, name, email, role, active }`.

---

## 4. Inertia Page Component Map (`resources/js/pages/`)

Every `inertia::render("<Domain>/<Page>", ...)` maps 1-to-1 to `resources/js/pages/<Domain>/<Page>.tsx` (PascalCase):

| Inertia Component | File Path | Rendered By |
| --- | --- | --- |
| `Auth/Login`, `Auth/Profile` | `resources/js/pages/Auth/{Login,Profile}.tsx` | `auth::{show_login,show_profile}` |
| `Dashboard/Index` | `resources/js/pages/Dashboard/Index.tsx` | `dashboard::index` |
| `Catalog/Categories/Index` | `resources/js/pages/Catalog/Categories/Index.tsx` | `catalog::categories::index` |
| `Catalog/Products/Index` | `resources/js/pages/Catalog/Products/Index.tsx` | `catalog::products::index` |
| `Catalog/Customers/Index` | `resources/js/pages/Catalog/Customers/Index.tsx` | `catalog::customers::index` |
| `Catalog/Suppliers/Index` | `resources/js/pages/Catalog/Suppliers/Index.tsx` | `catalog::suppliers::index` |
| `Inventory/Index` | `resources/js/pages/Inventory/Index.tsx` | `inventory::stock::index` |
| `Pos/Index` | `resources/js/pages/Pos/Index.tsx` | `pos::pdv::index` |
| `Pos/CashIndex`, `Pos/CashSessionShow` | `resources/js/pages/Pos/{CashIndex,CashSessionShow}.tsx` | `pos::sessions::{index,show}` |
| `Sales/Index`, `Sales/Show`, `Sales/Receipt` | `resources/js/pages/Sales/{Index,Show,Receipt}.tsx` | `pos::sales::{index,show}`, `pos::receipt::show` |
| `Purchasing/Index`, `Purchasing/Form`, `Purchasing/Show` | `resources/js/pages/Purchasing/{Index,Form,Show}.tsx` | `purchasing::orders::{index,create,edit,show}` |
| `Finance/Entries/Index` | `resources/js/pages/Finance/Entries/Index.tsx` | `finance::entries::{payables_index,receivables_index}` |
| `Finance/Categories/Index` | `resources/js/pages/Finance/Categories/Index.tsx` | `finance::categories::index` |
| `Finance/CashFlow/Index` | `resources/js/pages/Finance/CashFlow/Index.tsx` | `finance::cashflow::index` |
| `Finance/Dre/Index` | `resources/js/pages/Finance/Dre/Index.tsx` | `finance::dre::index` |
| `Admin/Users/Index` | `resources/js/pages/Admin/Users/Index.tsx` | `admin::users::index` |
| `Admin/Settings/Index` | `resources/js/pages/Admin/Settings/Index.tsx` | `admin::settings::show` |
| `Admin/Audit/Index` | `resources/js/pages/Admin/Audit/Index.tsx` | `admin::audit::index` |
| `Error`, `Placeholder` | `resources/js/pages/{Error,Placeholder}.tsx` | `HandleInertiaRequests::error_page` / scaffold |
