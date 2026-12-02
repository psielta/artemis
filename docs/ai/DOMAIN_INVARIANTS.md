# Domain Invariants, Formulas, State Machines & RBAC — Artemis ERP + PDV

Every rule in this document is verified directly against `src/domain/`, `src/models/`, and `src/http/handlers/`. Treat these as strict contracts whenever modifying business logic.

---

## 1. Zero-Float Numeric & Accounting Conventions

**Rule:** Never use `f32` or `f64` in persistence, money calculations, quantities, margins, or cost averaging.

| Concept | Storage Type | Scale & Suffix | Example |
| --- | --- | --- | --- |
| Money (BRL) | `BIGINT` (`i64`) | Centavos, `_cents` | `R$ 12,50` = `1250` |
| Stock / Item Quantity | `BIGINT` (`i64`) | Milli-units (`QTY_SCALE = 1000`), `_milli` | `1 UN` = `1000`, `0,250 KG` = `250` |
| Percentages / Margins / Discount Caps | `BIGINT` (`i64`) | Basis points (`BPS_SCALE = 10_000`), `_bps` | `10,00%` = `1000`, `50,00%` = `5000` |
| Accounting Dates | `DATE` (`civil::Date`) | `YYYY-MM-DD` (`due_date`, `issue_date`, `competence_date`) | `2026-12-02` |
| Event Timestamps | `TIMESTAMP` (`Timestamp`) | UTC epoch/ISO-8601, displayed in `company_settings.timezone` | `America/Sao_Paulo` |

### Unit Quantity Validation (`src/domain/money.rs`)
- **Discrete units (`Unit::Un`, `Unit::Cx`):** `qty_milli > 0 && qty_milli % 1000 == 0`. Rejects fractions (`1500` -> `422 MoneyError::FractionalDiscreteQuantity`).
- **Fractional units (`Unit::Kg`, `Unit::Lt`):** `qty_milli > 0` (up to 3 decimal places).

### Verified Arithmetic Formulas (`src/domain/money.rs`)
All intermediate multiplications use **`i128`** with checked arithmetic to prevent overflow:

1. **Line Gross & Line Cost (half-up rounding):**
   ```text
   line_gross_cents = ((quantity_milli as i128 * unit_price_cents as i128) + 500) / 1000
   line_cost_cents  = ((quantity_milli as i128 * unit_cost_cents  as i128) + 500) / 1000
   ```
   Example: `1,250 KG` (`1250`) × `R$ 39,90` (`3990`) = `4987.5` -> rounds half-up to `4988` (`R$ 49,88`).

2. **Exact Installment Split (`N` in `1..=24` for sales/finance, `1..=12` for purchase orders):**
   ```text
   base = total_cents / N
   rem  = total_cents % N
   part[i] = base + (1 if i < rem else 0)   // for i in 0..N
   ```
   Guarantees `sum(parts) == total_cents`. Example: `10_000` in `3x` -> `[3334, 3333, 3333]`.

3. **Weighted Average Cost on Purchase Receipt (`weighted_avg_cost`):**
   ```text
   old_qty   = max(0, product.stock_milli) as i128
   total_qty = old_qty + qty_in_milli as i128
   new_cost  = ((old_qty * old_cost + qty_in * unit_cost) + (total_qty / 2)) / total_qty
   ```
   - Negative current stock is clamped to `0`, so receiving into negative/zero stock adopts `unit_cost_cents`.
   - Controlled by `company_settings.cost_method`: `CostMethod::WeightedAvg` (default) vs `CostMethod::LastCost` (sets `cost_price_cents = item.unit_cost_cents`).

4. **Gross Margin & Operator Discount Limit (Basis Points):**
   - `margin_bps(cost, sale) = ((sale - cost) * 10_000) / sale` (returns `0` if `sale <= 0`; computed, never persisted).
   - `exceeds_discount_bps(discount, subtotal, max_bps)`: true iff `discount * 10_000 > subtotal * max_bps` (using `i128`, exact cross-multiplication with no division rounding error).

---

## 2. PDV, Multi-Payment, Crediário & Cash Register Rules

Verified in `src/http/handlers/pos/{sales,sessions,errors}.rs`:

### Sale Finalization (`POST /pdv/vendas` — `pos::sales::store`)
Runs inside `db::transaction_with_attempts(3, ...)`:
1. **Open cash session required:** Resolves either requested `cash_session_id` (must be `open`, owned by caller or caller is Manager+) or caller's active open session. Missing -> `422 PosError::NoOpenCashSession`.
2. **Products & quantities:** Every item must exist, be `active = true`, pass `validate_quantity_for_unit`, and have `0 <= item.discount_cents <= line_gross_cents`.
3. **Totals & operator discount cap:**
   - `subtotal_cents = sum(line_gross_cents)`
   - `discount_cents = sum(item.discount_cents) + order_discount_cents` (`<= subtotal_cents`)
   - `total_cents = subtotal_cents - discount_cents` (must be `> 0`)
   - If `user.role == Role::OperadorCaixa` and `exceeds_discount_bps(discount_cents, subtotal_cents, settings.max_operator_discount_bps)` -> **`403 PosError::DiscountExceedsOperatorLimit`**.
4. **Multi-payment & change invariants (`prepare_payments`):**
   - Only POS methods allowed (`PaymentMethod::is_pos_method()`): `dinheiro`, `pix`, `cartao_debito`, `cartao_credito`, `crediario` (`boleto`/`transferencia` rejected with `422`).
   - Installments (`1..=24`) allowed ONLY on `cartao_credito` and `crediario` (`installments > 1` on others -> `422`).
   - **No change on non-cash:** `sum(non_cash) <= total_cents` (`422 NonCashOverpayment` otherwise).
   - **No redundant cash:** if `cash_sum > 0 && non_cash_sum >= total_cents` -> `422 UnnecessaryCashPayment`.
   - **Full coverage:** `paid_cents = non_cash_sum + cash_sum >= total_cents` (`422 InsufficientPayment` otherwise).
   - **Change absorbed by cash line only:** `change_cents = paid_cents - total_cents`; multiple cash entries merge into one `SalePayment` with `net_amount_cents = cash_amount - change_cents`. Therefore `sum(sale_payments.net_amount_cents) == sale.total_cents`.
5. **Crediário credit check:**
   - If `crediario_net_cents > 0`: requires an active `customer_id` (`422 CrediarioRequiresCustomer` / `InactiveCustomer`), and `open_customer_receivables_cents(customer.id) + crediario_net_cents <= customer.credit_limit_cents` (`422 CreditLimitExceeded`).
6. **Atomic writes (all roll back together on any failure, e.g., insufficient stock):**
   - Insert `Sale` with `codes::temp_code("VND")` -> `codes::assign_sale_code(sale.id)` (`VND-000001`).
   - Insert `SaleItem` snapshots (`product_sku`, `product_name`, `unit`, `unit_price_cents`, `unit_cost_cents`, `line_cost_cents`).
   - Aggregate quantities by `product_id` in a `BTreeMap` (deterministic lock order) and call `stock::record_movement` (`StockMovementType::Venda`, negative delta, `allow_inactive: false`).
   - Insert `SalePayment` lines and generate `FinancialEntry` rows under `SystemCategory::SalesPdv`:
     - `Dinheiro` / `Pix` / `CartaoDebito` -> 1 `Receivable` immediately `Paid` (`paid_at = sold_at`, `competence_date = due_date = sale_date`).
     - `CartaoCredito` -> `N` `Pending` `Receivable` installments, `first_due_date = sale_date + 30d`, `interval_days = 30`.
     - `Crediario` -> `N` `Pending` `Receivable` installments, `first_due_date = sale_date + default_credit_due_days`, `interval_days = default_credit_due_days`.
   - Record `sale.completed` audit log.

### Cash Session Totals & Reconciliation (`compute_session_totals`)
For a given `cash_session_id` (considering ONLY `sales.status = 'completed'`):
```text
expected_cash_cents      = opening_balance_cents + sum(net dinheiro) + sum(suprimento) - sum(sangria)
expected_pix_cents       = sum(net pix)
expected_debit_cents     = sum(net cartao_debito)
expected_credit_cents    = sum(net cartao_credito)
expected_crediario_cents = sum(net crediario)
expected_total_cents     = expected_cash + expected_pix + expected_debit + expected_credit + expected_crediario

difference_cash_cents    = counted_cash_cents - expected_cash_cents
difference_total_cents   = counted_total_cents - expected_total_cents
```
- **Sangria guard:** `sangria.amount_cents <= live expected_cash_cents` (`422` validation error on `amount_cents` otherwise).
- **One open session per register & per operator:** enforced both in `sessions::store` (`409`) and at DB level via partial unique indexes `idx_cash_sessions_open_register` and `idx_cash_sessions_open_user`.

---

## 3. State Machines & Idempotency Locks

Every irreversible or once-only transition executes a conditional SQL `UPDATE` inside a transaction and aborts with **`409 Conflict`** if `affected != 1`.

```mermaid
stateDiagram-v2
    state "cash_sessions" as CS {
        [*] --> open: POST /caixa/sessoes (unique per register & user)
        open --> closed: POST /caixa/sessoes/{id}/fechar (WHERE status='open')
        closed --> [*]
    }
    state "sales" as SA {
        [*] --> completed: POST /pdv/vendas
        completed --> cancelled: POST /vendas/{id}/cancelar (WHERE status='completed')
        cancelled --> [*]
    }
    state "purchase_orders" as PO {
        [*] --> draft: POST /compras
        [*] --> ordered: POST /compras (status=ordered)
        draft --> ordered: POST /compras/{id}/ordenar (WHERE status='draft')
        draft --> received: POST /compras/{id}/receber (WHERE status IN 'draft','ordered')
        ordered --> received: POST /compras/{id}/receber
        draft --> cancelled: POST /compras/{id}/cancelar (STOCK_ROLES)
        ordered --> cancelled: POST /compras/{id}/cancelar (MANAGERS only)
        received --> [*]
        cancelled --> [*]
    }
    state "financial_entries" as FE {
        [*] --> pending: Manual / Credit / Crediário / Purchase
        [*] --> paid: Immediate PDV / Manual mark_as_paid
        pending --> paid: POST /financeiro/lancamentos/{id}/baixar (WHERE status='pending')
        pending --> cancelled: POST /financeiro/lancamentos/{id}/cancelar (WHERE status='pending')
        paid --> [*]
        cancelled --> [*]
    }
```

### Exact Side Effects per State Transition

| Transition | Conditional SQL Lock | Atomic Side Effects | Replay Status |
| --- | --- | --- | --- |
| **Close Cash Session** (`sessions::close`) | `UPDATE cash_sessions SET status = 'closed', ... WHERE id = {id} AND status = 'open'` | Persists all `expected_*`, `counted_*`, `difference_*`, `closed_at`, `closed_by`, `closing_notes`; writes `cash_session.closed` audit | `409 Conflict` |
| **Cancel Sale** (`sales::cancel`) | `UPDATE sales SET status = 'cancelled', ... WHERE id = {id} AND status = 'completed'` | Restores stock via `record_movement` (`EstornoVenda`, **`allow_inactive: true`**); marks pending `receivable` entries `cancelled`; for each already-`paid` `receivable`, creates a `Paid` `Payable` contra-entry under `SystemCategory::SalesRefund`; writes `sale.cancelled` audit | `409 Conflict` |
| **Receive Purchase Order** (`purchasing/receipts::store`) | `UPDATE purchase_orders SET status = 'received', ... WHERE id = {id} AND status IN ('draft', 'ordered')` | For each item: computes `new_cost_cents` (`WeightedAvg` or `LastCost`), records `previous_cost_cents`/`new_cost_cents` on `purchase_items`, updates `products.cost_price_cents`, calls `record_movement` (`Compra`, positive delta, `allow_inactive: false`); creates `order.installments` `Pending` `Payable` entries under `SystemCategory::MerchandisePurchase` (`interval_days: 30`, `competence_date = issue_date`, `first_due_date = due_date`); writes `purchase.received` audit | `409 Conflict` |
| **Settle Financial Entry** (`finance/entries::settle`) | `UPDATE financial_entries SET status = 'paid', paid_cents = amount_cents, ... WHERE id = {id} AND status = 'pending'` | Sets `paid_at`, `paid_by`, `payment_method`, merges `notes`; writes `finance.entry.settled` audit | `409 Conflict` |
| **Cancel Financial Entry** (`finance/entries::cancel`) | `UPDATE financial_entries SET status = 'cancelled', ... WHERE id = {id} AND status = 'pending'` | Cancels pending entry; writes `finance.entry.cancelled` audit | `409 Conflict` |

> **Derived status note:** `overdue` ("Vencida") is **not** a stored `financial_entries.status` enum value — it is computed dynamically as `status = 'pending' AND due_date < today`.

---

## 4. Finance, Cash Flow & Managerial DRE Identities

### Cash Flow (`src/http/handlers/finance/cashflow.rs`)
Default window: `[today - 30d, today + 15d]`.
- `opening_balance_cents` = `SUM(CASE WHEN entry_type = 'receivable' THEN paid_cents ELSE -paid_cents END)` for `status = 'paid' AND paid_at < start_ts`.
- **Realized** inflows/outflows bucket `status = 'paid'` entries by `paid_at` (UTC date) using `paid_cents`.
- **Projected** inflows/outflows bucket `status = 'pending'` entries by `due_date` using `amount_cents`.
- `closing_realized_balance_cents = opening_balance_cents + (realized_in - realized_out)`.
- `closing_projected_balance_cents = opening_balance_cents + realized_net + projected_net`.

### Managerial DRE (`src/http/handlers/finance/dre.rs`)
Default window: current month `[first_of_month, last_of_month]` (sales filtered by UTC `[from 00:00, to+1d 00:00)`; financial entries filtered by `competence_date BETWEEN from AND to`).

**Mandatory Accounting Identities:**
```text
gross_revenue_cents     = SUM(sales.subtotal_cents)                                   // all sales in period
discounts_cents         = SUM(sales.discount_cents)                                   // all sales in period
cancellations_cents     = SUM(CASE WHEN status = 'cancelled' THEN total_cents ELSE 0) // cancelled sales in period
net_revenue_cents       = gross_revenue_cents - discounts_cents - cancellations_cents

cmv_cents               = SUM(sale_items.line_cost_cents) WHERE sales.status = 'completed'
gross_profit_cents      = net_revenue_cents - cmv_cents
gross_margin_bps        = margin_bps(cmv_cents, net_revenue_cents)

other_revenues_cents    = SUM(fe.amount_cents) WHERE status != 'cancelled' AND dre_group = 'outras_receitas'
operating_expenses_cents= SUM(fe.amount_cents) WHERE entry_type = 'payable' AND status != 'cancelled' AND dre_group = 'despesa_operacional'

net_result_cents        = gross_profit_cents + other_revenues_cents - operating_expenses_cents
net_margin_bps          = (net_result_cents * 10_000) / net_revenue_cents             // 0 if net_revenue <= 0
```

- **Double-counting prevention:** Payables with `dre_group = 'cmv_estoque'` (including `SYS-COMPRA-MERCADORIAS` generated on purchase receipt) are **strictly excluded** from `operating_expenses_cents` and surfaced separately as `excluded_cmv_purchases_cents` for informational transparency.
- **Category compatibility (`finance/categories.rs`):**
  - `FinancialKind::Receita` -> `DreGroup::ReceitaVendas | DreGroup::OutrasReceitas`
  - `FinancialKind::Despesa` -> `DreGroup::DespesaOperacional | DreGroup::CmvEstoque | DreGroup::Estorno`
  - `is_system = true` categories (`SYS-VENDAS-PDV`, `SYS-ESTORNO-VENDAS`, `SYS-COMPRA-MERCADORIAS`) cannot have their `code`, `kind`, or `dre_group` changed, cannot be deactivated, and cannot be deleted (`422`).

---

## 5. Complete 4-Role RBAC Matrix

Global gate: `ensure_active_user` logs out and aborts `403` for any authenticated user with `active = false`.

| Capability / Module | `admin` | `gerente` | `operador_caixa` | `estoquista` | Enforcement Layer |
| --- | :---: | :---: | :---: | :---: | --- |
| Dashboard (`/dashboard`) | Executive | Executive | POS | Stock | `dashboard::index` |
| Profile (`/perfil`, `/perfil/senha`) | Yes | Yes | Yes | Yes | `Authenticate`, `ensure_active_user` |
| Categories & Products — Read | Yes | Yes | Yes | Yes | `CategoryPolicy` / `ProductPolicy` |
| Categories & Products — Create/Edit/Delete | Yes | Yes | **403** | Yes | `ensure_role(STOCK_ROLES)` |
| Suppliers — Read & CRUD | Yes | Yes | **403** | Yes | `ensure_role(STOCK_ROLES)` |
| Customers — Read / Create / Edit basic fields | Yes | Yes | Yes | **403** | `ensure_role(POS_ROLES)` |
| Customers — Edit `credit_limit_cents` or `active` | Yes | Yes | **403** | **403** | Handler check (`user.can_edit_credit_limit()`) |
| Customers — Delete / Soft-inactivate | Yes | Yes | **403** | **403** | `ensure_role(MANAGERS)` + `CustomerPolicy::delete` |
| Inventory — View balances & ledger (`/estoque`) | Yes | Yes | Yes | Yes | `StockMovementPolicy::view_any` |
| Inventory — Record manual movement | Yes | Yes | **403** | Yes | `ensure_role(STOCK_ROLES)` + `StockMovementPolicy::create` |
| PDV — Operate & Finalize Sales | Yes | Yes | Yes (discount cap) | **403** | `ensure_role(POS_ROLES)` + `SalePolicy::create` |
| PDV — Discount > `max_operator_discount_bps` | Yes | Yes | **403** | **403** | `pos::sales::store` (`PosError::DiscountExceedsOperatorLimit`) |
| Cash Registers — Create / Edit / Toggle | Yes | Yes | **403** | **403** | `CashRegisterPolicy::manage` |
| Cash Sessions — Open / Move / Close own | Yes | Yes | Yes | **403** | `CashSessionPolicy::{open,move_cash,close}` |
| Cash Sessions — View / Move / Close others' | Yes | Yes | **403** | **403** | `CashSessionPolicy::{view,move_cash,close}` |
| Sales — View own / Receipt | Yes | Yes | Yes | **403** | `SalePolicy::view` |
| Sales — View all / Cost & Margin / Financial Entries | Yes | Yes | **403** / Hidden | **403** | `pos::sales::{index,show}` |
| Sales — Cancel & Refund (`POST /vendas/{id}/cancelar`) | Yes | Yes | **403** | **403** | `SalePolicy::cancel` |
| Purchasing — List / Create / Edit / Order / Receive | Yes | Yes | **403** | Yes | `ensure_role(STOCK_ROLES)` |
| Purchasing — Cancel `draft` PO | Yes | Yes | **403** | Yes | `purchasing::transitions::cancel` |
| Purchasing — Cancel `ordered` PO | Yes | Yes | **403** | **403** | `purchasing::transitions::cancel` |
| Finance, Categories, Cash Flow & DRE (`/financeiro/*`) | Yes | Yes | **403** | **403** | `ensure_role(MANAGERS)` |
| Users & Settings — View (`/usuarios`, `/configuracoes`) | Yes | Read-only | **403** | **403** | `ensure_role(MANAGERS)` |
| Audit Log — View (`/auditoria`) | Yes | Yes | **403** | **403** | `ensure_role(MANAGERS)` |
| Users — Create / Edit / Reset Password / Deactivate | Yes* | **403** | **403** | **403** | `ensure_role(ADMIN_ONLY)` (*cannot deactivate self or last active admin -> `422`) |
| Company Settings — Update (`PUT /configuracoes`) | Yes | **403** | **403** | **403** | `ensure_role(ADMIN_ONLY)` |
