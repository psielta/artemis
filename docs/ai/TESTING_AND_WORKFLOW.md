# Testing, Seed Idempotency & New-Module Playbook — Artemis ERP + PDV

This guide documents how Artemis ERP + PDV is tested across Rust unit/feature suites, database seed idempotency, and live Chromium E2E verification, plus a step-by-step playbook for safely adding a new ERP module.

---

## 1. Test Suite Architecture (31 Automated Rust Tests)

Run the full suite with `cargo test` (or filter by file/name, e.g., `cargo test pos_test` or `cargo test t_be_09`).

| File | Tests | Scope & Coverage Matrix |
| --- | :---: | --- |
| `src/domain/money.rs` (`#[cfg(test)]`) | 5 | Discrete/fractional unit validation, half-up `i128` rounding, exact installment split, weighted average cost (including negative stock clamp), margin & discount bps |
| `tests/api.rs` | 1 | `/api/version` smoke test |
| `tests/foundation_test.rs` | 5 | Root redirects, auth login/inactive lockouts, RBAC middleware boundaries, atomic `stock::record_movement` & negative-stock policy, finance installments/codes/audit/base seeder |
| `tests/catalog_inventory_test.rs` | 6 | Categories CRUD/slug/soft-inactivation, **T-BE-02** products/units/fractional validation/margins, **T-BE-03** atomic stock & adjustments, customers CPF/CNPJ/receivables, suppliers CNPJ, full catalog/inventory RBAC |
| `tests/pos_test.rs` | 6 | **T-BE-04** cash session conflicts (`409`)/no-session sale (`422`)/sangria cap (`422`), **T-BE-05** closing reconciliation & immutability, **T-BE-06** multi-payment/change/operator discount cap (`403`), **T-BE-07** crediário limit & exact installments, **T-BE-08** idempotent sale cancellation (`409` replay), POS RBAC & Inertia pages |
| `tests/purchasing_finance_test.rs` | 4 | **T-BE-09** purchase receipt -> stock -> weighted avg cost -> payables -> `409` idempotency, draft edit & `LastCost` mode, **T-BE-10** finance settlement (`409` replay)/overdue/categories/cashflow/DRE identities (`cmv_estoque` excluded), purchasing & finance RBAC |
| `tests/dashboard_admin_seed_test.rs` | 4 | **T-BE-01** auth & RBAC across dashboard modes & admin, users CRUD & last-admin protection, company settings & audit filters, **T-BE-11** idempotent demo seeder across all 18 tables & dashboard KPI verification |

---

## 2. `#[laravel::test]` Patterns & `0.1.4` Gotchas

Test configuration lives in `src/testing.rs` (`APP_ENV=testing`, `BCRYPT_ROUNDS=4`, `SESSION_DRIVER=memory`, `CACHE_STORE=memory`, `QUEUE_CONNECTION=sync`, and `.refresh_database()`).

### Critical `laravel-rust 0.1.4` Testing Rules
1. **`.acting_as(&user)` chains AFTER the HTTP verb:**
   ```rust
   use app::models::User;
   use app::seeders;
   use laravel::testing::prelude::*;

   #[laravel::test]
   async fn example_feature_test(app: Application) -> laravel::Result<()> {
       seeders::seed_base().await?;
       let manager = User::factory().gerente().create().await?;

       app.get("/financeiro/dre")
           .acting_as(&manager)
           .await
           .assert_ok()
           .assert_inertia()
           .component("Finance/Dre/Index")
           .has("dre.net_revenue_cents");

       Ok(())
   }
   ```
   *(Do NOT write `app.acting_as(&user).get(...)` — that fails to compile on `laravel-rust 0.1.4`.)*
2. **Use `UserFactory` named states (`src/models/user.rs`):**
   - `User::factory().admin().create().await?`
   - `User::factory().gerente().create().await?`
   - `User::factory().operador_caixa().create().await?`
   - `User::factory().estoquista().create().await?`
   - `User::factory().inactive().create().await?` (default password is `"password"`)
3. **Seed baseline reference rows when needed:**
   - Call `seeders::seed_base().await?` to ensure singleton `company_settings (id = 1)` and the 3 `SystemCategory` rows (`SYS-VENDAS-PDV`, `SYS-ESTORNO-VENDAS`, `SYS-COMPRA-MERCADORIAS`).
   - Call `seeders::database().await?` only when testing the full demo dataset or seed idempotency.
4. **Validation & status assertions:**
   - JSON validation failures: `.assert_unprocessable().assert_invalid(&["field"])`
   - Conflict / idempotency replay: `.assert_status(409)`
   - RBAC denial: `.assert_forbidden()`
   - Inertia component check: `.assert_inertia().component("<Domain>/<Page>").equals("prop.path", value)` — also checks that `resources/js/pages/<Domain>/<Page>.tsx` exists on disk.
5. **No hardcoded auto-increment IDs:** Never assume a created record has `id == 1` (except singleton `company_settings`). Always use the returned `model.id`.
6. **Bind subsystem fakes to named variables:** `let queue = queue::fake();` (never `let _ = queue::fake();`, which drops the fake guard immediately).
7. **Direct domain tests:** Pass `_app: Application` in `#[laravel::test]` to get the isolated `refresh_database()` transaction without sending HTTP requests.

---

## 3. Demo Seeder & Idempotency Contract

- **Entrypoint:** `database/seeders/mod.rs` (`#[seeder(default, without_events)] pub async fn database()`) calls `seed_base()` then `demo::run()` (`database/seeders/demo.rs`).
- **CLI verification:**
  ```sh
  export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"
  laravel migrate:fresh --seed && laravel db:seed
  ```
- **Demo credentials (password `artemis123` for all 4 accounts):**
  - `admin@artemis.local` (`Role::Admin`)
  - `gerente@artemis.local` (`Role::Gerente`)
  - `caixa@artemis.local` (`Role::OperadorCaixa`)
  - `estoque@artemis.local` (`Role::Estoquista`)
- **Verified idempotent row counts across all 18 domain tables** (running `laravel db:seed` twice produces identical counts, verified by `t_be_11_demo_seeder_is_idempotent_and_dashboard_kpis_match_seeded_data` in `tests/dashboard_admin_seed_test.rs`):
  - `company_settings=1`, `users=4`, `audit_logs=12`, `categories=6`, `products=24`, `customers=6`, `suppliers=4`, `stock_movements=96`, `cash_registers=2`, `cash_sessions=3`, `cash_movements=4`, `sales=16`, `sale_items=63`, `sale_payments=17`, `purchase_orders=3`, `purchase_items=10`, `financial_categories=10`, `financial_entries=35`.
- **Rule when modifying `demo.rs`:** Every insert must check for an existing natural key (`email`, `slug`, `sku`, `document`, `cnpj`, `code`, etc.) so running `demo::run()` repeatedly is strictly idempotent and never duplicates stock movements, sales, or financial entries.

---

## 4. Playwright E2E Pattern (System Chromium)

When verifying UI flows, visual layout, CSRF headers, or print views against a live server:

1. Build frontend assets & reset clean demo database:
   ```sh
   export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"
   npm run build
   laravel migrate:fresh --seed
   ```
2. Start server on an isolated port (e.g. `APP_URL=http://127.0.0.1:8088 PORT=8088 cargo run -- serve --port 8088` or `laravel serve --port 8088`), wait for `GET /up` to return `200`.
3. Launch Playwright against the pre-installed system Chromium binary:
   ```js
   const browser = await chromium.launch({
       executablePath: '/usr/bin/chromium',
       headless: true,
   });
   const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
   ```
4. Assert **zero** `console.error`, **zero** `pageerror`, **zero** `5xx` or `419` CSRF responses, and **zero** `NaN` strings in rendered text.
5. Core E2E checklist (`T-E2E-01`..`T-E2E-08`):
   - Login & executive Dashboard KPIs (`admin@artemis.local`)
   - Catalog CRUD + manual inventory movement with reason
   - Full PDV checkout (`caixa@artemis.local`, `F2` -> `2*<EAN>` + `Enter`, `F8` discount, attach customer, `F4` split PIX + Dinheiro, verify change & 80mm receipt modal)
   - Cash `suprimento` + `sangria` + closing with variance report
   - Sale cancellation as manager/admin + stock restoration check
   - Purchase order receipt + weighted cost update + generated payable
   - Financial entry settlement + Cash Flow + DRE identities
   - RBAC UI link hiding + direct route `403` for `operador_caixa` & `estoquista`
6. Stop the server cleanly and reset `storage/app/database.sqlite` via `laravel migrate:fresh --seed`.

---

## 5. Playbook: Safely Adding a New ERP Module

Follow this exact sequence to stay aligned with Artemis ERP + PDV conventions:

1. **Check bundled framework docs first** (`sh .agents/skills/writing-laravel-rust-apps/scripts/docs-path.sh`).
2. **Migration (forward-only, portable):**
   - Run `laravel make:migration create_<module>_table`.
   - Use `i64` `_cents` / `_milli` / `_bps`, `VARCHAR` + `CHECK`, `DATE` for accounting dates, `RESTRICT` FKs on historical records, `active: bool` for soft-inactivation, and appropriate composite indexes.
3. **Model, Enum(s) & Policy (`src/models/<module>.rs`):**
   - Put `#[derive(Enum)]`, `#[model]`, and `#[policy]` in the same file; re-export from `src/models/mod.rs`.
   - Keep relationships acyclic (avoid `#[belongs_to_many]` cycles).
   - Add role helper methods on `User` (`src/models/user.rs`) if introducing a new capability.
4. **Domain Seam (`src/domain/`):**
   - Place shared pure calculations or atomic ledger helpers under `src/domain/`.
   - Never bypass `domain::ledger::stock::record_movement`, `domain::ledger::finance::*`, `domain::codes::*`, or `domain::ledger::audit::record_audit`.
   - Wrap multi-step state changes in `db::transaction` / `db::transaction_with_attempts(3, ...)` with conditional `UPDATE ... WHERE status = ...` + `affected == 1` (`409` on mismatch).
5. **Routes & RBAC (`src/routes/<module>.rs`):**
   - Create `pub fn routes(route: &mut Router)` with `ensure_role(...)` middleware.
   - Export in `src/routes/mod.rs` and mount inside the authenticated group in `src/routes/web.rs`.
6. **Handlers (`src/http/handlers/<module>/`):**
   - Keep CRUD actions lean (`index`, `show`, `create`, `store`, `edit`, `update`, `destroy`); split non-CRUD state transitions into focused sub-modules (like `purchasing/transitions.rs` & `purchasing/receipts.rs`).
   - Validate with `#[laravel::input]` / `#[laravel::query]`, authorize via `user.authorize(...)` / `#[validate(authorize(...))]`, log mutations via `record_audit`, and flash via `inertia::flash("toast", ...)`.
7. **Frontend (`resources/js/`):**
   - Add shared entity interfaces to `resources/js/types/erp.ts`.
   - Create PascalCase pages under `resources/js/pages/<Module>/Index.tsx` wrapped in `AppLayout`, reusing `@/components/ui` (`Card`, `MoneyInput`, `QtyInput`, `Table`, `Badge`, `Pagination`, `Modal`, `ConfirmDialog`) and `@/lib/format`.
   - Add role-filtered sidebar link to `NAV_GROUPS` in `resources/js/layouts/AppLayout.tsx`.
8. **Feature Tests (`tests/<module>_test.rs`):**
   - Test unauthenticated redirect (`302 -> /login`), RBAC boundaries (`403`), validation (`422`), happy path (HTTP + DB + Inertia props + audit log), and idempotent state transitions (`409` replay).
9. **Run Full Verification Gate:**
   ```sh
   export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"
   cargo fmt --check
   cargo clippy --all-targets -- -D warnings
   cargo test
   npm run check && npm run types:check && npm run build
   laravel route:list
   laravel migrate:fresh --seed && laravel db:seed
   ```
