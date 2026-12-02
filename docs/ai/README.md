# AI Agent Onboarding — Artemis ERP + PDV

Start here when working on **Artemis ERP + PDV** after reading [AGENTS.md](../../AGENTS.md). This directory provides modular, verified reference documentation so any AI coding agent can navigate, modify, extend, and verify the codebase without guessing framework APIs or breaking accounting/inventory/RBAC invariants.

---

## Repository Snapshot (Verified)

| Dimension | Value |
| --- | --- |
| Backend Framework | `laravel-rust = "0.1"` (installed `0.1.4`), Rust edition `2024`, MSRV `1.99`, crate lib name `app` |
| Frontend Stack | Inertia v3 (`@inertiajs/react ^3.8.0`), React `19.3.0`, TypeScript `5.9.3`, Tailwind CSS v4 (`@tailwindcss/vite ^4.3.3`), Vite Plus (`vite-plus 1.8.0`) |
| Database | SQLite default (`database-sqlite`), portable schema & SQL compatible with SQLite + PostgreSQL |
| Migrations & Schema | **21** forward-only migrations (3 framework + **18** ERP/PDV domain tables) |
| Models & Enums | **18** `#[model]` structs, **14** `#[derive(Enum)]` types, **14** `#[policy]` structs, `UserFactory` |
| Routes | **72** Artemis ERP+PDV web routes (+ 4 API/framework/fallback rows = **76** in `laravel route:list`, plus `/up` health check) |
| Inertia Pages | **26** `.tsx` pages under `resources/js/pages/` (PascalCase convention) |
| Automated Tests | **31** Rust tests (5 `domain::money` unit tests + 26 HTTP/integration tests across `tests/*.rs`) |
| Demo Accounts | `admin@artemis.local`, `gerente@artemis.local`, `caixa@artemis.local`, `estoque@artemis.local` — password **`artemis123`** |

---

## Reading Order by Task Type

Load only the guides relevant to your task to stay fast and focused:

### 1. Adding a New ERP Module or Resource
1. [AGENTS.md](../../AGENTS.md) — Core invariants & verification gate
2. [ARCHITECTURE.md](ARCHITECTURE.md) — Route mounting, middleware, handler layout & Inertia props
3. [SCHEMA_AND_SEAMS.md](SCHEMA_AND_SEAMS.md) — Migration portability rules & `src/domain/` seams
4. [FRONTEND_AND_PDV.md](FRONTEND_AND_PDV.md) — `AppLayout` navigation, `components/ui/*` contracts & Tailwind v4 rules
5. [TESTING_AND_WORKFLOW.md](TESTING_AND_WORKFLOW.md) — End-to-end "Adding a New ERP Module" playbook
6. Skills: `.agents/skills/writing-laravel-rust-apps/SKILL.md`, `database-and-models/SKILL.md`, `validation-and-input/SKILL.md`, `inertia-frontend/SKILL.md`

### 2. Modifying PDV, Cash Sessions, or Sale Cancellation Rules
1. [DOMAIN_INVARIANTS.md](DOMAIN_INVARIANTS.md) — Multi-payment/change rules, operator discount cap, crediário limit, cash reconciliation, idempotent sale cancellation
2. [SCHEMA_AND_SEAMS.md](SCHEMA_AND_SEAMS.md) — `cash_registers`, `cash_sessions` partial unique indexes, `sales`, `sale_items`, `sale_payments`, `domain::money`, `domain::codes`, `domain::ledger::*`
3. [FRONTEND_AND_PDV.md](FRONTEND_AND_PDV.md) — `Pos/Index.tsx`, `PaymentModal.tsx`, `posUtils.ts`, `Receipt80mm.tsx`, CSRF `posFetchJson`, keyboard shortcuts, 80mm print CSS
4. [TESTING_AND_WORKFLOW.md](TESTING_AND_WORKFLOW.md) — `tests/pos_test.rs` patterns (`T-BE-04`..`T-BE-08`)

### 3. Adding or Changing Migrations, Models, or Queries
1. [SCHEMA_AND_SEAMS.md](SCHEMA_AND_SEAMS.md) — Existing 18 tables, CHECK constraints, FK `ON DELETE` rules, indexes, enums
2. [AGENTS.md](../../AGENTS.md) — Forward-only migrations, SQLite+PostgreSQL portability, SQLite `.each()` cursor rule, no `#[belongs_to_many]` cycles
3. Framework docs via `sh .agents/skills/writing-laravel-rust-apps/scripts/docs-path.sh` -> read `migrations.md`, `schema.md`, `models.md`, `model-relationships.md`, `queries.md`
4. Skill: `.agents/skills/database-and-models/SKILL.md`

### 4. Modifying Inventory, Purchasing, Finance, Cash Flow, or DRE
1. [DOMAIN_INVARIANTS.md](DOMAIN_INVARIANTS.md) — Weighted average vs last cost, purchase receipt atomicity, DRE formulas (`cmv_estoque` exclusion), cash flow realized vs projected
2. [SCHEMA_AND_SEAMS.md](SCHEMA_AND_SEAMS.md) — `domain::ledger::stock::record_movement`, `domain::ledger::finance::*`, `SystemCategory`
3. [TESTING_AND_WORKFLOW.md](TESTING_AND_WORKFLOW.md) — `tests/catalog_inventory_test.rs` & `tests/purchasing_finance_test.rs` (`T-BE-02`, `T-BE-03`, `T-BE-09`, `T-BE-10`)

### 5. Building or Editing Frontend Pages & UI Components
1. [FRONTEND_AND_PDV.md](FRONTEND_AND_PDV.md) — `AppLayout`, `components/ui/*` contracts (especially `Card.tsx` Tailwind v4 override guard, `MoneyInput`, `QtyInput`), `lib/format.ts`, `types/erp.ts`
2. [ARCHITECTURE.md](ARCHITECTURE.md) — Shared props from `HandleInertiaRequests` and page paths
3. Skill: `.agents/skills/inertia-frontend/SKILL.md`

### 6. Writing or Debugging Tests & E2E Verification
1. [TESTING_AND_WORKFLOW.md](TESTING_AND_WORKFLOW.md) — `#[laravel::test]`, `app.get(...).acting_as(&user)` chaining order, `UserFactory`, seed idempotency, Playwright Chromium E2E pattern
2. Skill: `.agents/skills/testing-laravel-rust-apps/SKILL.md`

---

## Reference Directory

| Document | Scope |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | App bootstrap, request lifecycle, middleware, complete 72-route map, shared Inertia props, page tree |
| [DOMAIN_INVARIANTS.md](DOMAIN_INVARIANTS.md) | Zero-float arithmetic, accounting/DRE/cost formulas, state machines, idempotency locks, full 4-role RBAC matrix |
| [SCHEMA_AND_SEAMS.md](SCHEMA_AND_SEAMS.md) | All 18 domain tables (columns/constraints/indexes), 14 enums, and verified Rust API signatures under `src/domain/` |
| [FRONTEND_AND_PDV.md](FRONTEND_AND_PDV.md) | Inertia v3 + React 19 + Tailwind v4 setup, UI component contracts, PDV keyboard/CSRF/BigInt patterns, 80mm print CSS |
| [TESTING_AND_WORKFLOW.md](TESTING_AND_WORKFLOW.md) | Backend test structure, `UserFactory`, seeder idempotency, Playwright E2E with `/usr/bin/chromium`, new-module playbook |

---

## Framework Documentation Lookup

Always verify exact `laravel-rust 0.1.4` APIs from the bundled crate documentation rather than assuming Laravel PHP behavior:

```sh
DOCS_DIR=$(sh .agents/skills/writing-laravel-rust-apps/scripts/docs-path.sh)
ls "$DOCS_DIR"
```

Do not modify or delete any of the 7 official skills under `.agents/skills/`.
