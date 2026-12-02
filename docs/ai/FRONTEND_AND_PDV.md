# Frontend, UI Contracts & PDV UX — Artemis ERP + PDV

This guide documents the **Inertia v3 + React 19 + TypeScript 5.9 + Tailwind CSS v4 + Vite Plus** frontend architecture, reusable UI contracts, PDV keyboard/CSRF patterns, and 80mm thermal receipt print rules.

---

## 1. Tooling, Config & Strict Linting

- **Entry points:** `resources/views/app.html` -> `resources/js/app.tsx` -> `resources/js/pages/<Component>.tsx` (PascalCase).
- **Path alias (`tsconfig.json`):** `@/*` resolves to `./resources/js/*`. Always import shared modules via `@/components/ui`, `@/layouts/AppLayout`, `@/lib/format`, and `@/types/erp`.
- **Vite Plus (`vite.config.ts`):**
  - `lint.options`: `{ denyWarnings: true, typeAware: true, typeCheck: true }` — **warnings fail `npm run check`**.
  - `fmt`: `printWidth: 120`, `tabWidth: 4`, `singleQuote: true` (ignores `**/*.md` and `resources/views/**`).
  - Commands: `npm run check:fix` -> `npm run check` -> `npm run types:check` -> `npm run build`.
- **Tailwind CSS v4 (`resources/css/app.css`):**
  - Uses `@import 'tailwindcss';` and `@theme` tokens (`--color-artemis-50` through `--color-artemis-900`, primary emerald `#059669` = `artemis-600`). Do **not** create a `tailwind.config.js`.
  - Sets `table { font-variant-numeric: tabular-nums; }` globally and exposes `.tabular-nums` for aligned currency/quantity columns.
  - Excludes Rust/storage trees via `@source not '../../src'; @source not '../../storage'; @source not '../../target';`.

---

## 2. `AppLayout` (`resources/js/layouts/AppLayout.tsx`)

Wrap every authenticated ERP/PDV page (except standalone printable `/vendas/{sale}/cupom` and `/login`) in `AppLayout`:

```ts
export interface AppLayoutProps {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
    defaultCollapsed?: boolean; // Set true on Pos/Index for maximum cashier workspace
    fullBleed?: boolean;        // Set true on Pos/Index to remove outer main padding
    children: ReactNode;
}
```

- **Role-aware navigation:** `NAV_GROUPS` filters menu items against `auth.user.role` (`ALL_ROLES`, `POS_ROLES`, `STOCK_ROLES`, `MANAGERS`). Never rely on sidebar hiding for security — backend RBAC middleware & policies enforce actual authorization.
- **Dual flash handling:** Reads both `usePage().flash` (`inertia::flash(...)`) and `page.props.flash` (session flash) with runtime `typeof === 'string'` checks, rendering dismissible emerald (`toast`) and rose (`error`) banners.
- **Navigation links:** Always use Inertia `<Link>` (never raw `<a>`) for internal routes. Use `router.post('/logout')` for logout.
- **Print safety:** Sidebar, mobile drawer, top header, flash banners, and footer all include `.no-print`.

---

## 3. Shared UI Library Contracts (`resources/js/components/ui/`)

Import from `@/components/ui` (`resources/js/components/ui/index.ts`):

| Component | Key Props & Contract |
| --- | --- |
| `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` | **Tailwind v4 override guard:** `Card.tsx` checks `className` with regexes (`HAS_BG`, `HAS_BORDER_COLOR`, `HAS_TEXT_COLOR`, `HAS_PADDING`) and omits default `bg-white`, `border-slate-200`, `text-slate-900`, `p-5`, etc. whenever the caller passes an override. **Why:** in Tailwind v4's generated stylesheet, `.bg-white` can override `.bg-slate-900` or tinted `bg-*` classes regardless of class-list order (caught on `/login` and tinted KPI cards). Preserve this pattern in any new wrapper. |
| `MoneyInput` | `valueCents: number`, `onChangeCents: (cents: number) => void`, `label?`, `name?`, `error?`, `hint?`, `required?`, `disabled?`, `placeholder?`. Prefix addon `R$`, right-aligned `tabular-nums`, parses PT-BR input via `parseMoneyToCents` — **always exchanges integer cents, never floats**. |
| `QtyInput` | `unit: Unit`, `valueMilli: number`, `onChangeMilli: (milli: number) => void`, `allowNegative?: boolean`, `label?`, `name?`, `error?`, `hint?`, `required?`, `disabled?`. Suffix addon `{unit}`, `inputMode` switches `numeric` (`UN`/`CX`) vs `decimal` (`KG`/`LT`), automatically rounds discrete units to multiples of `1000`. |
| `Badge` | `tone?: 'emerald' \| 'amber' \| 'rose' \| 'blue' \| 'slate'`. Includes `whitespace-nowrap` so status pills never wrap across lines in narrow tables. |
| `Table`, `TableHead`, `TableBody`, `TableRow`, `TableHeaderCell`, `TableCell` | `TableHeaderCell` & `TableCell` accept `numeric?: boolean`. Numeric cells automatically apply `text-right tabular-nums whitespace-nowrap` (prevents splitting `4,000 KG` or `R$ 1.250,00`). |
| `Button` | `variant?: 'primary' \| 'secondary' \| 'danger' \| 'ghost' \| 'outline'`, `size?: 'sm' \| 'md' \| 'lg'`, `loading?: boolean`, default `type="button"`. |
| `Input`, `Select` | Support `label`, `error`, `hint`, `required` (`Input` adds `prefixAddon`/`suffixAddon` + `forwardRef`; `Select` accepts `options?: SelectOption[]` or `children`). |
| `Modal`, `ConfirmDialog` | `Modal` handles `Escape` key & backdrop click, sizes `sm\|md\|lg\|xl\|2xl`, wrapped in `.no-print`. `ConfirmDialog` wraps `Modal` (`variant?: 'danger' \| 'primary'`, `loading`). |
| `Pagination` | Accepts `paginated: Paginated<T>` (matches `laravel::pagination::Paginator`), translates `Previous`/`Next` to `Anterior`/`Próxima`, uses `<Link preserveScroll>`. |
| `EmptyState` | `icon?`, `title`, `description?`, `action?`. |

---

## 4. Formatters, Parsers & Shared Types

### `resources/js/lib/format.ts`
- **Display formatters:**
  - `formatBRL(cents)` — PT-BR currency (`R$ 1.250,00`); handles `null`/`undefined`/`NaN` safely (`R$ 0,00`, never `NaN`).
  - `formatQty(milli, unit?)` — renders integer for discrete `UN`/`CX` multiples of `1000` (`2 UN`), 3 decimals otherwise (`1,250 KG`).
  - `formatBps(bps)` — `2500` -> `25,00%`.
  - `formatDateBR(isoDate)` — `YYYY-MM-DD` -> `DD/MM/YYYY` (regex avoids UTC timezone off-by-one shifts).
  - `formatDateTimeBR(isoTimestamp, timeZone = 'America/Sao_Paulo')` — `DD/MM/YYYY, HH:mm`.
  - `formatDocument(doc)` — formats 11-digit CPF or 14-digit CNPJ.
  - `roleLabel(role)`, `paymentMethodLabel(method)` — PT-BR labels for all roles and 7 payment methods.
- **Integer parsers:**
  - `parseMoneyToCents(input)` — integer string-splitting parser (handles `1.250,50`, `1250.50`, `R$ 12,5`, negatives) without floating-point precision loss.
  - `parseQtyToMilli(input)` — integer string-splitting parser (`1,25` -> `1250`, `0.250` -> `250`).

### `resources/js/types/erp.ts`
Mirrors all 18 Rust models, all 14 enums (plus `PosPaymentMethod`), `SharedPageProps`, and `Paginated<T>`. Keep page-specific prop interfaces inside each page `.tsx` file; keep cross-module entity interfaces in `erp.ts`.

---

## 5. PDV Architecture, Shortcuts & CSRF Pattern

Key files: `resources/js/pages/Pos/Index.tsx`, `resources/js/components/pos/{posUtils.ts,PaymentModal.tsx,Receipt80mm.tsx}`.

### Client-Side Integer Math (`resources/js/components/pos/posUtils.ts`)
Mirrors `src/domain/money.rs` using JavaScript `BigInt` so cart previews match backend `i128` calculations to the exact centavo:
- `computeLineGrossCents(quantityMilli, unitPriceCents)` -> `Number((BigInt(qty) * BigInt(price) + 500n) / 1000n)`
- `exceedsDiscountBps(discountCents, subtotalCents, maxBps)` -> exact `BigInt` cross-multiplication
- `discountPercentBps(discountCents, subtotalCents)`
- `isDiscreteUnit(unit)`, `isValidQuantityForUnit(unit, qtyMilli)`
- `parseOmniboxInput(raw)` — parses `<qty>*<ean|sku|name>` (e.g. `2*7894900011517` or `0,350*789...`) into `{ qtyMilli, query, hasExplicitQty }`.

### Keyboard Shortcuts
- **Global on `/pdv` (when a cash session is open):**
  - **`F2`** — Focus & select product omnibox (closes modals if open)
  - **`F4`** — Open `PaymentModal` (when cart is non-empty and `total > 0`)
  - **`F8`** — Focus & select global order discount input
  - **`Escape`** — Closes receipt modal (starts new sale), closes omnibox/customer dropdown, or opens clear-cart confirmation
  - **`Enter`** (inside omnibox) — Resolves exact barcode/SKU locally or queries `/pdv/produtos` and adds item(s) to cart
- **Inside `PaymentModal` (`resources/js/components/pos/PaymentModal.tsx`):**
  - **`1`–`5`** (when not typing in an input, or with `Alt+1..5`) — Selects payment method: `1` Dinheiro, `2` PIX, `3` Débito, `4` Crédito, `5` Crediário
  - **`Escape`** — Closes modal
  - Quick cash buttons when Dinheiro is active: `Exato`, `+R$ 10`, `+R$ 20`, `+R$ 50`, `+R$ 100`.

### CSRF Pattern for Raw JSON `fetch` vs Inertia Requests
- **Standard forms/mutations:** Prefer Inertia `<Form>`, `useForm`, or `router.{post,put,patch,delete}` — Inertia handles CSRF cookies (`XSRF-TOKEN`) and validation error bags automatically.
- **PDV AJAX JSON endpoints (`/pdv/produtos`, `/pdv/clientes`, `POST /pdv/vendas`):** Use `posFetchJson<T>(url, init)` in `resources/js/components/pos/posUtils.ts`, which:
  1. Reads the `XSRF-TOKEN` cookie via `readXsrfToken()` (URI-decoded).
  2. Sets `Accept: 'application/json'`, `Content-Type: 'application/json'` (when `body` is present), and `X-XSRF-TOKEN: token`.
  3. Sends `credentials: 'same-origin'`.
  Never call bare `fetch('/pdv/vendas', { method: 'POST', ... })` without `X-XSRF-TOKEN` and `credentials: 'same-origin'`, or `PreventRequestForgery` will reject the request with `419`.

---

## 6. 80mm Thermal Receipt `@media print` Conventions

Defined in `resources/css/app.css`, `resources/js/components/pos/Receipt80mm.tsx`, and `resources/js/pages/Sales/Receipt.tsx`:

- **Thermal receipt container:** class `.receipt-80mm` (`width: 80mm`, monospace `11px`, black on white, `data-testid="receipt-80mm"`).
- **Hide chrome on print:** Add `.no-print` to any navigation, modal backdrop, toolbar, or action button that must not appear on the printed slip.
- **`@media print` rules (`resources/css/app.css`):**
  - `@page { size: 80mm auto; margin: 0; }`
  - Forces white background / black ink on `html, body`.
  - Sets `.no-print { display: none !important; }`.
  - Locks `.receipt-80mm` to `width: 80mm !important; padding: 4mm !important;` with zero border/shadow.
- **Printing entrypoints:**
  - Directly from the post-sale completion modal on `/pdv` (renders `Receipt80mm` outside/with clean print container or links to `/vendas/{sale}/cupom`).
  - Standalone receipt route `GET /vendas/{sale}/cupom` -> `resources/js/pages/Sales/Receipt.tsx` with `window.print()`.
