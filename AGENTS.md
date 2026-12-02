# Artemis ERP + PDV — AI Agent Guide

Full-stack retail **ERP + Point of Sale (PDV)** application built with **Laravel for Rust (`laravel-rust 0.1.4`)**, **Inertia v3**, **React 19**, **TypeScript 5.9**, **Tailwind CSS v4**, **Vite Plus**, and **SQLite** (designed for SQLite + PostgreSQL portability).

> **First rule:** Never guess Laravel for Rust APIs from Laravel PHP, Axum, Diesel, or SeaORM. Locate and read the exact version-matched framework Markdown docs bundled in Cargo's registry cache before writing backend code:
>
> ```sh
> sh .agents/skills/writing-laravel-rust-apps/scripts/docs-path.sh
> ```

---

## Documentation Index

Start with this file, then load the focused guide for your task:

- [docs/ai/README.md](docs/ai/README.md) — Task-based agent onboarding map & reading order
- [docs/ai/ARCHITECTURE.md](docs/ai/ARCHITECTURE.md) — Request lifecycle, all 72 ERP+PDV routes, RBAC boundaries & shared Inertia props
- [docs/ai/DOMAIN_INVARIANTS.md](docs/ai/DOMAIN_INVARIANTS.md) — Zero-float formulas, PDV/cash/purchasing/finance/DRE state machines & RBAC matrix
- [docs/ai/SCHEMA_AND_SEAMS.md](docs/ai/SCHEMA_AND_SEAMS.md) — All 18 domain tables, constraints/indexes & verified `src/domain/` API signatures
- [docs/ai/FRONTEND_AND_PDV.md](docs/ai/FRONTEND_AND_PDV.md) — Inertia v3, React 19, Tailwind v4, `components/ui/*` contracts, PDV shortcuts & 80mm print CSS
- [docs/ai/TESTING_AND_WORKFLOW.md](docs/ai/TESTING_AND_WORKFLOW.md) — `#[laravel::test]` patterns, seed idempotency, Chromium E2E & playbook for new modules
- [llms.txt](llms.txt) — Compact machine-readable documentation index

---

## Quick Repository Map

| Path | Responsibility |
| --- | --- |
| `src/lib.rs`, `src/main.rs` | Crate root (`[lib] name = "app"` — **keep `app`** so `tests/*` imports `app::*`) & binary entrypoint |
| `src/app.rs` | `Application::configure()`: migrations, schema, session auth (`User`), routes, health `/up`, `HandleInertiaRequests` |
| `src/domain/` | **Canonical business seams** — `money.rs`, `rbac.rs`, `codes.rs`, `settings.rs`, `ledger/{stock,finance,audit}.rs` |
| `src/models/` | 18 `#[model]` structs, 14 `#[derive(Enum)]` types, `#[policy]` structs & `UserFactory` (re-exported in `src/models/mod.rs`) |
| `src/routes/` | Modular route registration: `web.rs` mounts `dashboard`, `catalog`, `inventory`, `pos`, `purchasing`, `finance`, `admin`; plus `api.rs` & `channels.rs` |
| `src/http/handlers/` | Resource-oriented handlers grouped by domain: `auth.rs`, `dashboard/`, `catalog/`, `inventory/`, `pos/`, `purchasing/`, `finance/`, `admin/` |
| `src/http/middleware/` | `handle_inertia_requests.rs` — shared props (`name`, `auth.user`, `company`, `flash`) & `Error` page |
| `src/config/`, `src/console/`, `src/events/`, `src/listeners/` | App config structs, CLI commands, events & listeners |
| `src/testing.rs` | Test application builder with `.refresh_database()`, memory session/cache, `BCRYPT_ROUNDS=4` |
| `database/migrations/` | 21 forward-only Rust migrations (3 framework + 18 ERP/PDV tables) compiled via `build.rs` |
| `database/seeders/` | `mod.rs` (`seed_base`, `database`) and `demo.rs` (idempotent PT-BR retail demo dataset) |
| `resources/js/pages/` | 26 PascalCase Inertia React pages (`Auth/`, `Dashboard/`, `Catalog/`, `Inventory/`, `Pos/`, `Sales/`, `Purchasing/`, `Finance/`, `Admin/`, `Error.tsx`) |
| `resources/js/layouts/AppLayout.tsx` | Role-filtered PT-BR sidebar shell, mobile drawer, flash toast bar (`defaultCollapsed` & `fullBleed` for PDV) |
| `resources/js/components/ui/` | Shared UI primitives (`Badge`, `Button`, `Card*`, `ConfirmDialog`, `EmptyState`, `Input`, `Modal`, `MoneyInput`, `Pagination`, `QtyInput`, `Select`, `Table*`) |
| `resources/js/components/{catalog,pos,finance}/` | Domain components (including `PaymentModal`, `Receipt80mm`, `posUtils`, `CashFlowChart`, `StockMovementModal`) |
| `resources/js/lib/format.ts` & `resources/js/types/erp.ts` | BRL/qty/bps/date/CPF/CNPJ formatters & parsers; TypeScript types mirroring Rust models and `Paginated<T>` |
| `resources/css/app.css` | Tailwind CSS v4 `@import 'tailwindcss'`, `@theme` Artemis Emerald palette, `tabular-nums`, 80mm `@media print` rules |
| `tests/` | Integration test suites (`api.rs`, `foundation_test.rs`, `catalog_inventory_test.rs`, `pos_test.rs`, `purchasing_finance_test.rs`, `dashboard_admin_seed_test.rs`) |
| `.agents/skills/` | 7 official Laravel for Rust framework skills — **do not delete or overwrite** |

---

## Non-Negotiable Engineering Invariants

Violating any rule below breaks accounting accuracy, inventory integrity, or concurrency safety:

1. **Zero floats (`f32` / `f64`) in persistence or financial/inventory math.**
   - Money is always `BIGINT` (`i64`) in BRL centavos with `_cents` suffix (`R$ 12,50` = `1250`).
   - Quantities are always `BIGINT` (`i64`) in milli-units (`QTY_SCALE = 1000`) with `_milli` suffix (`1 UN` = `1000`, `0,250 KG` = `250`).
   - Percentages/margins/discount caps are integer basis points (`BPS_SCALE = 10_000`, `1000 = 10,00%`) with `_bps` suffix.
   - Discrete units (`Unit::Un`, `Unit::Cx`) MUST satisfy `qty_milli > 0 && qty_milli % 1000 == 0`. Fractional units (`Unit::Kg`, `Unit::Lt`) require `qty_milli > 0`. Always validate via `domain::money::validate_quantity_for_unit`.
   - Use `domain::money` helpers (`line_gross_cents`, `line_cost_cents`, `split_installments`, `weighted_avg_cost`, `margin_bps`, `exceeds_discount_bps`) which compute intermediate products in `i128` with half-up rounding.
2. **All stock mutations MUST go exclusively through `domain::ledger::stock::record_movement`.**
   - Never run a direct `UPDATE products SET stock_milli = ...` anywhere in handlers, seeders, or jobs.
   - `record_movement` executes an atomic conditional `UPDATE ... RETURNING stock_milli`, enforces `company_settings.allow_negative_stock`, records `balance_before_milli` / `quantity_delta_milli` / `balance_after_milli` in `stock_movements`, and joins any active `db::transaction(...)` via savepoints.
   - Pass `allow_inactive: true` ONLY for sale cancellation restocks (`StockMovementType::EstornoVenda`) or initial stock on product creation.
3. **Sequential business codes (`VND-000001`, `CMP-000001`) MUST use `domain::codes`.**
   - Inside a transaction: insert with `codes::temp_code("VND")` / `codes::temp_code("CMP")`, then call `codes::assign_sale_code(id)` / `codes::assign_purchase_code(id)` in the same transaction. Zero race conditions, 100% SQLite + PostgreSQL portable.
4. **Idempotent state transitions MUST use conditional `UPDATE ... WHERE status = ...` + `affected == 1`.**
   - Never rely solely on a pre-check `SELECT` before changing `sales.status`, `cash_sessions.status`, `purchase_orders.status`, or `financial_entries.status`.
   - Execute an atomic conditional `UPDATE` inside `db::transaction` / `db::transaction_with_attempts(3, ...)` and abort with **`409 Conflict`** whenever `affected != 1`.
5. **SQLite + PostgreSQL portability is mandatory.**
   - Never use PostgreSQL-only `ENUM` types (use `VARCHAR` + `CHECK` constraints) or `ILIKE` (use `LOWER(col) LIKE LOWER({pattern}) ESCAPE '!'`).
   - Accounting dates (`due_date`, `issue_date`, `competence_date`) use `DATE` (`laravel::time::civil::Date`); instants use UTC `Timestamp`, formatted on display in `company_settings.timezone` (`America/Sao_Paulo`).
   - Use `db::transaction_with_attempts(3, ...)` for contended multi-row writes (sales, sale cancellations, purchase receipts). Sort product updates in a `BTreeMap` by `product_id` to prevent lock-order deadlocks.
6. **Soft-inactivation & audit trail.**
   - Foreign keys on historical tables use `ON DELETE RESTRICT`. Records referenced by sales, stock movements, purchase orders, or financial entries MUST be soft-inactivated (`active = false`) instead of deleted.
   - Record sensitive mutations (auth logins, catalog/user/settings changes, stock movements, cash sessions/movements, sales/cancellations, purchases, financial entries/settlements) via `domain::ledger::audit::record_audit` inside the same transaction.
7. **DRE double-counting guard.**
   - Merchandise purchase payables MUST use `SystemCategory::MerchandisePurchase` (`dre_group = 'cmv_estoque'`). DRE computes COGS (`cmv_cents`) from `sale_items.line_cost_cents` of completed sales and **excludes** `cmv_estoque` from `operating_expenses_cents`.

---

## RBAC Summary (4 Roles — Always Enforced Server-Side)

UI navigation hiding in `AppLayout.tsx` is convenience only. Every route and mutation MUST be enforced server-side via `domain::rbac::{ensure_active_user, ensure_role}` plus `#[policy]` and handler checks:

| Role (`Role`) | Access Scope | Key Restrictions (403) |
| --- | --- | --- |
| `admin` | Full ERP + PDV + Administration | Cannot deactivate self or deactivate/demote the last active admin (`422`) |
| `gerente` | Dashboard (executive), PDV, Cash (can close others' sessions & manage registers), Sales (view all & cancel), Catalog, Inventory, Purchasing (can cancel `ordered`), Finance & DRE, read-only Users/Settings/Audit | Cannot create/edit/deactivate users or update company settings (`403`) |
| `operador_caixa` | Dashboard (POS mode), PDV, Cash (own sessions), Sales (own only), Customers (create/edit without changing `credit_limit_cents` or `active`), read-only Products/Categories/Inventory | Discount capped by `company_settings.max_operator_discount_bps` (default `1000` = 10%); cannot cancel sales, manage cash registers, edit customer credit limits, delete customers, mutate catalog/stock, or access Suppliers, Purchasing, Finance, or Admin (`403`) |
| `estoquista` | Dashboard (stock mode), Catalog (Products, Categories, Suppliers), Inventory movements, Purchasing (create/edit/order/receive; cancel `draft` only) | Cannot cancel `ordered` purchases (`403`); cannot access PDV, Cash, Sales, Customers, Finance, or Admin (`403`) |

---

## Verified `laravel-rust 0.1.4` & Tailwind v4 Gotchas

1. **Test auth chaining order (`laravel-rust 0.1.4`):** Chain `.acting_as(&user)` **AFTER** the HTTP method — `app.get("/pdv").acting_as(&user).await` and `app.post("/pdv/vendas").acting_as(&user).json(...).await`. (Do **not** write `app.acting_as(&user).get(...)`, even though `.agents/skills/testing-laravel-rust-apps/SKILL.md` shows that older snippet.)
2. **Validation assertions in tests:** Use `.assert_unprocessable().assert_invalid(&["field"])` for JSON requests.
3. **Inertia assertions verify `.tsx` files exist:** `.assert_inertia().component("Sales/Show")` checks that `resources/js/pages/Sales/Show.tsx` exists on disk. Always use PascalCase folders matching `inertia::render(...)`.
4. **Vite Plus linter (`npm run check`):** `vite.config.ts` sets `denyWarnings: true, typeAware: true, typeCheck: true`. Even a single lint warning fails `npm run check`. Run `npm run check:fix` before verifying.
5. **Tailwind CSS v4 specificity in `Card.tsx`:** In Tailwind v4's stylesheet output, `.bg-white` can override `.bg-slate-900` or tinted `bg-*` classes regardless of HTML class order. `resources/js/components/ui/Card.tsx` guards defaults (`HAS_BG`, `HAS_BORDER_COLOR`, `HAS_TEXT_COLOR`, `HAS_PADDING`) — preserve this pattern in any reusable UI wrapper. Keep `whitespace-nowrap` on `Badge` and numeric `TableCell`.
6. **Avoid `#[belongs_to_many]` cycles:** Relation cycles in `belongs_to_many` cause exponential Rust compile times in `laravel-rust 0.1.x` (`laravel/rust-framework#545`). Keep model relations acyclic.
7. **SQLite transaction cursor rule:** Never run another database query inside a `.each()` closure during an active transaction (the cursor holds the SQLite connection). Materialize rows with `.select()` / `.get()` first.
8. **No automatic soft-delete scope on `#[model]`:** `#[model]` does not auto-filter deleted rows; filter `Model::active.eq(true)` explicitly.
9. **Forward-only migrations:** There is no `down()` rollback. Add a new forward migration (`laravel make:migration <name>`) for any schema change; never edit already-deployed migrations. If a migration reads external files, run `touch src/app.rs` before `cargo test` so `refresh_database()` refreshes cached test DBs.
10. **Shell PATH for CLI:** Ensure `export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"` when invoking `cargo`, `rustc`, or `laravel` in non-login shells.

---

## Laravel for Rust Conventions

- Check sibling files before adding new code and match the application's existing patterns.
- Organize cleanly by domain; keep a model, its model-specific enums, its `#[policy]`, and its `#[factory]` in the same `src/models/<domain>.rs` file and re-export from `src/models/mod.rs`.
- Keep handlers lean and resource-oriented using standard CRUD actions (`index`, `show`, `create`, `store`, `edit`, `update`, `destroy`). When an operation does not fit those verbs (e.g., `purchasing/receipts.rs`, `purchasing/transitions.rs`), create a focused sub-resource handler module rather than adding custom verbs indiscriminately.
- Write expressive, direct, idiomatic Rust. Favor clear domain names, short cohesive functions, and shallow structure over speculative repositories or abstract wrappers. Use comments sparingly—only for non-obvious *why*.
- Keep tests focused on app behavior using real HTTP feature tests (`#[laravel::test]`) against the real test database with subsystem fakes (`queue::fake`, `mail::fake`, etc.); do not test framework internals.

---

## Commands & Verification Checklist

Run the full verification gate before finishing any code change:

```sh
export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"

# Backend
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test

# Frontend
npm run check           # vp check (lint + format + type-aware, denyWarnings: true)
npm run types:check     # tsc --noEmit
npm run build           # vp build (or npm run build:ssr for SSR)

# Database & Routes (when changing migrations, seeders, or routes)
laravel route:list
laravel migrate:fresh --seed && laravel db:seed
```

Other helpful commands:
- Filter tests: `cargo test pos_test` or `cargo test t_be_08`
- Format Rust: `cargo fmt`
- Auto-fix frontend lint/format: `npm run check:fix`
- App CLI fallback (if `laravel` CLI is absent): `cargo run -- <command>` (e.g. `cargo run -- route:list`)
- Local full-stack dev server: `npm run dev` (runs server, queue worker, and Vite dev server)

---

## Built-in Framework Skills (`.agents/skills/`)

Load the relevant skill under `.agents/skills/` before editing that layer (keep all 7 built-in skills intact):

- `writing-laravel-rust-apps` (`.agents/skills/writing-laravel-rust-apps/SKILL.md`) — Locating version-matched framework docs via `scripts/docs-path.sh`, app structure, resource handlers, and Rust style.
- `database-and-models` (`.agents/skills/database-and-models/SKILL.md`) — Models, typed queries, relationships, forward-only migrations, schema builder, and factories.
- `validation-and-input` (`.agents/skills/validation-and-input/SKILL.md`) — Typed request bodies (`Valid<T>`, `ValidRequest<T>`), query structs (`Query<T>`), authorization hooks, and custom rules.
- `auth-and-authorization` (`.agents/skills/auth-and-authorization/SKILL.md`) — Session/request authentication, auth pages, `#[policy]` structs, and permission checks.
- `queues-and-workflows` (`.agents/skills/queues-and-workflows/SKILL.md`) — Queued jobs, durable workflows, events, listeners, and scheduled tasks.
- `testing-laravel-rust-apps` (`.agents/skills/testing-laravel-rust-apps/SKILL.md`) — Feature tests, database/factory/seeder setup, subsystem fakes, and direct job/scheduled tests. *(Remember the `0.1.4` chaining order: `app.get(...).acting_as(&user)`.)*
- `inertia-frontend` (`.agents/skills/inertia-frontend/SKILL.md`) — Inertia v3 + React + TypeScript pages, forms, shared props, Tailwind v4, and Vite Plus assets.
