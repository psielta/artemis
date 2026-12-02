import { Link, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowDownCircle,
    ArrowRight,
    ArrowUpCircle,
    Boxes,
    CalendarClock,
    CreditCard,
    FileSpreadsheet,
    Package,
    Receipt,
    ShoppingBag,
    ShoppingCart,
    TrendingUp,
    Truck,
    Wallet,
} from 'lucide-react';
import { useState } from 'react';
import {
    Badge,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    EmptyState,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBRL, formatBps, formatDateBR, formatDateTimeBR, formatQty, paymentMethodLabel } from '@/lib/format';
import type { PaymentMethod, PurchaseStatus, SaleStatus, SharedPageProps, StockMovementType } from '@/types/erp';

type DashboardViewMode = 'executive' | 'pos' | 'stock';

interface LowStockProduct {
    id: number;
    sku: string;
    name: string;
    unit: string;
    category_name: string | null;
    stock_milli: number;
    min_stock_milli: number;
    sale_price_cents: number;
}

interface StockAlertsSummary {
    total_active_products: number;
    low_stock_count: number;
    out_of_stock_count: number;
    items: LowStockProduct[];
}

interface ExecutiveKpis {
    sales_today_cents: number;
    sales_today_count: number;
    revenue_month_cents: number;
    sales_month_count: number;
    average_ticket_month_cents: number;
    cmv_month_cents: number;
    gross_profit_month_cents: number;
    gross_margin_bps: number;
    payable_due_7d_cents: number;
    payable_due_7d_count: number;
    payable_overdue_cents: number;
    payable_overdue_count: number;
    receivable_due_7d_cents: number;
    receivable_due_7d_count: number;
    receivable_overdue_cents: number;
    receivable_overdue_count: number;
    open_sessions_count: number;
    pending_purchases_count: number;
}

interface DailyRevenuePoint {
    date: string;
    label: string;
    revenue_cents: number;
    sales_count: number;
}

interface PaymentDistributionRow {
    method: PaymentMethod;
    total_cents: number;
    sales_count: number;
    share_bps: number;
}

interface TopProductRow {
    product_id: number;
    sku: string;
    name: string;
    unit: string;
    quantity_milli: number;
    revenue_cents: number;
    cost_cents: number;
    profit_cents: number;
    margin_bps: number;
}

interface DashboardFinancialItem {
    id: number;
    description: string;
    category_name: string;
    counterparty: string | null;
    amount_cents: number;
    due_date: string;
    is_overdue: boolean;
}

interface OpenSessionSummary {
    id: number;
    register_code: string;
    register_name: string;
    operator_name: string;
    opened_at: string;
    opening_balance_cents: number;
    sales_count: number;
    sales_total_cents: number;
}

interface ExecutiveDashboard {
    kpis: ExecutiveKpis;
    revenue_last_14_days: DailyRevenuePoint[];
    payment_distribution: PaymentDistributionRow[];
    top_products: TopProductRow[];
    upcoming_payables: DashboardFinancialItem[];
    upcoming_receivables: DashboardFinancialItem[];
    open_sessions: OpenSessionSummary[];
}

interface OperatorActiveSession {
    id: number;
    register_code: string;
    register_name: string;
    opened_at: string;
    opening_balance_cents: number;
    sales_count: number;
    sales_total_cents: number;
    suprimento_cents: number;
    sangria_cents: number;
    expected_cash_cents: number;
}

interface OperatorRecentSale {
    id: number;
    code: string;
    total_cents: number;
    status: SaleStatus;
    sold_at: string;
    customer_name: string | null;
}

interface PosDashboard {
    my_sales_today_cents: number;
    my_sales_today_count: number;
    my_average_ticket_today_cents: number;
    open_sessions_count: number;
    active_session: OperatorActiveSession | null;
    my_payment_distribution: PaymentDistributionRow[];
    recent_sales: OperatorRecentSale[];
}

interface PendingPurchaseRow {
    id: number;
    code: string;
    supplier_name: string;
    status: PurchaseStatus;
    issue_date: string;
    due_date: string;
    total_cents: number;
}

interface RecentMovementRow {
    id: number;
    product_name: string;
    product_sku: string;
    unit: string;
    movement_type: StockMovementType;
    quantity_delta_milli: number;
    balance_after_milli: number;
    user_name: string;
    reason: string;
    created_at: string;
}

interface StockDashboard {
    pending_purchases_count: number;
    pending_purchases_total_cents: number;
    movements_last_7_days_count: number;
    pending_purchases: PendingPurchaseRow[];
    recent_movements: RecentMovementRow[];
}

interface DashboardProps {
    view_mode: DashboardViewMode;
    generated_at: string;
    stock_alerts: StockAlertsSummary;
    executive: ExecutiveDashboard | null;
    pos: PosDashboard | null;
    stock: StockDashboard | null;
}

const PAYMENT_BAR_COLORS: Record<string, string> = {
    dinheiro: 'bg-emerald-500',
    pix: 'bg-teal-500',
    cartao_debito: 'bg-blue-500',
    cartao_credito: 'bg-indigo-500',
    crediario: 'bg-amber-500',
};

function movementTypeLabel(type: StockMovementType): string {
    switch (type) {
        case 'entrada':
            return 'Entrada';
        case 'saida':
            return 'Saída';
        case 'ajuste':
            return 'Ajuste';
        case 'venda':
            return 'Venda';
        case 'estorno_venda':
            return 'Estorno';
        case 'compra':
            return 'Compra';
    }
}

function movementBadgeTone(type: StockMovementType): 'emerald' | 'amber' | 'rose' | 'blue' | 'slate' {
    switch (type) {
        case 'entrada':
        case 'compra':
            return 'emerald';
        case 'estorno_venda':
            return 'blue';
        case 'ajuste':
            return 'amber';
        case 'saida':
        case 'venda':
            return 'rose';
    }
}

function Revenue14DaysChart({ data }: { data: DailyRevenuePoint[] }) {
    const [activeIndex, setActiveIndex] = useState<number | null>(null);

    const totalRevenue = data.reduce((sum, item) => sum + item.revenue_cents, 0);
    const totalSales = data.reduce((sum, item) => sum + item.sales_count, 0);
    const maxRevenue = Math.max(...data.map((d) => d.revenue_cents), 100);

    const chartWidth = 680;
    const chartHeight = 230;
    const padLeft = 64;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 34;
    const plotWidth = chartWidth - padLeft - padRight;
    const plotHeight = chartHeight - padTop - padBottom;
    const slotWidth = data.length > 0 ? plotWidth / data.length : plotWidth;
    const barWidth = Math.max(14, Math.min(30, slotWidth * 0.62));

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
        value: Math.round(maxRevenue * ratio),
        y: padTop + plotHeight * (1 - ratio),
    }));

    const hovered = activeIndex !== null ? data[activeIndex] : null;

    return (
        <Card className="lg:col-span-8">
            <CardHeader>
                <div>
                    <CardTitle>Faturamento — Últimos 14 Dias</CardTitle>
                    <CardDescription>
                        Total no período:{' '}
                        <span className="font-semibold text-slate-900 tabular-nums">{formatBRL(totalRevenue)}</span> ·{' '}
                        <span className="tabular-nums">{totalSales}</span> venda(s) concluída(s)
                    </CardDescription>
                </div>
                {hovered ? (
                    <div className="rounded-lg border border-artemis-200 bg-artemis-50 px-3 py-1.5 text-right">
                        <p className="text-[11px] font-medium text-artemis-800">{formatDateBR(hovered.date)}</p>
                        <p className="text-sm font-bold text-artemis-900 tabular-nums">
                            {formatBRL(hovered.revenue_cents)}
                        </p>
                        <p className="text-[11px] text-artemis-700 tabular-nums">{hovered.sales_count} venda(s)</p>
                    </div>
                ) : (
                    <span className="hidden text-xs text-slate-400 sm:inline">
                        Passe o cursor nas barras para detalhar
                    </span>
                )}
            </CardHeader>
            <CardContent className="pt-4">
                <div className="w-full overflow-x-auto">
                    <svg
                        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                        className="h-60 w-full min-w-[520px]"
                        role="img"
                        aria-label="Gráfico de faturamento diário dos últimos 14 dias"
                    >
                        {yTicks.map((tick) => (
                            <g key={tick.value}>
                                <line
                                    x1={padLeft}
                                    x2={chartWidth - padRight}
                                    y1={tick.y}
                                    y2={tick.y}
                                    stroke="#e2e8f0"
                                    strokeDasharray={tick.value === 0 ? undefined : '3 3'}
                                    strokeWidth={1}
                                />
                                <text
                                    x={padLeft - 8}
                                    y={tick.y + 4}
                                    textAnchor="end"
                                    className="fill-slate-400 text-[10px] tabular-nums"
                                >
                                    {tick.value === 0
                                        ? 'R$ 0'
                                        : `R$ ${Math.round(tick.value / 100).toLocaleString('pt-BR')}`}
                                </text>
                            </g>
                        ))}

                        {data.map((point, index) => {
                            const barHeight =
                                point.revenue_cents > 0
                                    ? Math.max(4, (point.revenue_cents / maxRevenue) * plotHeight)
                                    : 2;
                            const x = padLeft + index * slotWidth + (slotWidth - barWidth) / 2;
                            const y = padTop + plotHeight - barHeight;
                            const isToday = index === data.length - 1;
                            const isHovered = activeIndex === index;

                            return (
                                <g
                                    key={point.date}
                                    onMouseEnter={() => setActiveIndex(index)}
                                    onMouseLeave={() => setActiveIndex(null)}
                                    onFocus={() => setActiveIndex(index)}
                                    onBlur={() => setActiveIndex(null)}
                                    tabIndex={0}
                                    className="cursor-pointer outline-none"
                                >
                                    <title>
                                        {formatDateBR(point.date)}: {formatBRL(point.revenue_cents)} (
                                        {point.sales_count} venda(s))
                                    </title>
                                    <rect
                                        x={padLeft + index * slotWidth}
                                        y={padTop}
                                        width={slotWidth}
                                        height={plotHeight}
                                        fill="transparent"
                                    />
                                    <rect
                                        x={x}
                                        y={y}
                                        width={barWidth}
                                        height={barHeight}
                                        rx={4}
                                        className={
                                            point.revenue_cents === 0
                                                ? 'fill-slate-200'
                                                : isHovered
                                                  ? 'fill-artemis-700 transition-colors'
                                                  : isToday
                                                    ? 'fill-artemis-600 transition-colors'
                                                    : 'fill-artemis-500/85 transition-colors'
                                        }
                                    />
                                    <text
                                        x={x + barWidth / 2}
                                        y={chartHeight - 12}
                                        textAnchor="middle"
                                        className={`text-[10px] tabular-nums ${
                                            isToday || isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                                        }`}
                                    >
                                        {point.label}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>
                </div>
            </CardContent>
        </Card>
    );
}

function PaymentDistributionCard({
    rows,
    title = 'Formas de Pagamento (14 dias)',
    subtitle = 'Participação líquida por meio de pagamento',
}: {
    rows: PaymentDistributionRow[];
    title?: string;
    subtitle?: string;
}) {
    const grandTotal = rows.reduce((acc, r) => acc + r.total_cents, 0);

    return (
        <Card className="lg:col-span-4">
            <CardHeader>
                <div>
                    <CardTitle>{title}</CardTitle>
                    <CardDescription>{subtitle}</CardDescription>
                </div>
                <CreditCard className="h-4 w-4 text-slate-400" />
            </CardHeader>
            <CardContent className="space-y-4">
                {grandTotal === 0 ? (
                    <EmptyState
                        title="Sem vendas no período"
                        description="Os meios de pagamento aparecerão assim que houver vendas concluídas."
                    />
                ) : (
                    <>
                        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                            {rows
                                .filter((r) => r.total_cents > 0)
                                .map((row) => (
                                    <div
                                        key={row.method}
                                        style={{ width: `${Math.max(2, row.share_bps / 100)}%` }}
                                        className={PAYMENT_BAR_COLORS[row.method] ?? 'bg-slate-400'}
                                        title={`${paymentMethodLabel(row.method)}: ${formatBRL(row.total_cents)} (${formatBps(row.share_bps)})`}
                                    />
                                ))}
                        </div>
                        <div className="space-y-3">
                            {rows.map((row) => (
                                <div key={row.method} className="space-y-1">
                                    <div className="flex items-center justify-between gap-2 text-sm">
                                        <span className="flex items-center gap-2 font-medium text-slate-700">
                                            <span
                                                className={`h-2.5 w-2.5 rounded-full ${PAYMENT_BAR_COLORS[row.method] ?? 'bg-slate-400'}`}
                                            />
                                            {paymentMethodLabel(row.method)}
                                        </span>
                                        <span className="font-semibold text-slate-900 tabular-nums">
                                            {formatBRL(row.total_cents)}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                            <div
                                                className={`h-full rounded-full ${PAYMENT_BAR_COLORS[row.method] ?? 'bg-slate-400'}`}
                                                style={{ width: `${Math.min(100, row.share_bps / 100)}%` }}
                                            />
                                        </div>
                                        <span className="w-24 text-right tabular-nums">
                                            {formatBps(row.share_bps)} · {row.sales_count}x
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </CardContent>
        </Card>
    );
}

function StockAlertsWidget({ stockAlerts }: { stockAlerts: StockAlertsSummary }) {
    return (
        <Card className="lg:col-span-5">
            <CardHeader>
                <div>
                    <CardTitle>Alertas de Estoque</CardTitle>
                    <CardDescription>
                        <span className="tabular-nums font-medium text-rose-700">
                            {stockAlerts.out_of_stock_count} zerado(s)
                        </span>{' '}
                        ·{' '}
                        <span className="tabular-nums font-medium text-amber-700">
                            {stockAlerts.low_stock_count} baixo(s)
                        </span>
                    </CardDescription>
                </div>
                <Link
                    href="/estoque"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                >
                    Ir para Estoque
                    <ArrowRight className="h-3.5 w-3.5" />
                </Link>
            </CardHeader>
            <CardContent className="p-0">
                {stockAlerts.items.length === 0 ? (
                    <EmptyState
                        title="Estoque saudável"
                        description="Nenhum produto abaixo do estoque mínimo no momento."
                    />
                ) : (
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Produto</TableHeaderCell>
                                <TableHeaderCell numeric>Saldo</TableHeaderCell>
                                <TableHeaderCell numeric>Mínimo</TableHeaderCell>
                                <TableHeaderCell>Status</TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {stockAlerts.items.map((item) => {
                                const isZero = item.stock_milli <= 0;
                                return (
                                    <TableRow key={item.id}>
                                        <TableCell>
                                            <p className="font-medium text-slate-900">{item.name}</p>
                                            <p className="font-mono text-xs text-slate-400">{item.sku}</p>
                                        </TableCell>
                                        <TableCell
                                            numeric
                                            className={
                                                isZero ? 'font-semibold text-rose-700' : 'font-semibold text-amber-700'
                                            }
                                        >
                                            {formatQty(item.stock_milli, item.unit)}
                                        </TableCell>
                                        <TableCell numeric className="text-slate-500">
                                            {formatQty(item.min_stock_milli, item.unit)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge tone={isZero ? 'rose' : 'amber'}>
                                                {isZero ? 'Zerado' : 'Baixo'}
                                            </Badge>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    );
}

function FinancialAlertsWidget({
    title,
    href,
    linkLabel,
    items,
    overdueCount,
    overdueCents,
    due7dCount,
    due7dCents,
    icon,
}: {
    title: string;
    href: string;
    linkLabel: string;
    items: DashboardFinancialItem[];
    overdueCount: number;
    overdueCents: number;
    due7dCount: number;
    due7dCents: number;
    icon: 'payable' | 'receivable';
}) {
    return (
        <Card>
            <CardHeader>
                <div className="flex items-start gap-2.5">
                    {icon === 'payable' ? (
                        <ArrowUpCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-500" />
                    ) : (
                        <ArrowDownCircle className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    )}
                    <div>
                        <CardTitle>{title}</CardTitle>
                        <CardDescription className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="tabular-nums text-rose-700 font-medium">
                                Vencidas: {overdueCount} ({formatBRL(overdueCents)})
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="tabular-nums text-amber-700 font-medium">
                                Próx. 7 dias: {due7dCount} ({formatBRL(due7dCents)})
                            </span>
                        </CardDescription>
                    </div>
                </div>
                <Link
                    href={href}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                >
                    {linkLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                </Link>
            </CardHeader>
            <CardContent className="p-0">
                {items.length === 0 ? (
                    <EmptyState
                        title="Sem pendências nos próximos 7 dias"
                        description="Nenhum lançamento vencido ou a vencer no período."
                    />
                ) : (
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Descrição</TableHeaderCell>
                                <TableHeaderCell>Vencimento</TableHeaderCell>
                                <TableHeaderCell numeric>Valor</TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>
                                        <p className="font-medium text-slate-900">{item.description}</p>
                                        <p className="text-xs text-slate-500">
                                            {item.counterparty ? `${item.counterparty} · ` : ''}
                                            {item.category_name}
                                        </p>
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap">
                                        <div className="flex items-center gap-1.5">
                                            <span className="tabular-nums text-xs font-medium text-slate-700">
                                                {formatDateBR(item.due_date)}
                                            </span>
                                            <Badge tone={item.is_overdue ? 'rose' : 'amber'}>
                                                {item.is_overdue ? 'Vencida' : '7d'}
                                            </Badge>
                                        </div>
                                    </TableCell>
                                    <TableCell numeric className="font-semibold text-slate-900">
                                        {formatBRL(item.amount_cents)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    );
}

export default function DashboardIndex({
    view_mode,
    generated_at,
    stock_alerts,
    executive,
    pos,
    stock,
}: DashboardProps) {
    const { auth, company } = usePage<SharedPageProps>().props;
    const tz = company.timezone || 'America/Sao_Paulo';

    const subtitle =
        view_mode === 'executive'
            ? `Painel gerencial de ${company.trade_name} · Atualizado em ${formatDateTimeBR(generated_at, tz)}`
            : view_mode === 'pos'
              ? `Resumo da frente de caixa — ${auth.user?.name ?? 'Operador'}`
              : `Painel operacional de estoque e compras — ${company.trade_name}`;

    const headerActions =
        view_mode === 'executive' ? (
            <div className="flex items-center gap-2">
                <Link
                    href="/pdv"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-artemis-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-artemis-700"
                >
                    <ShoppingCart className="h-4 w-4" />
                    Abrir PDV
                </Link>
                <Link
                    href="/compras/nova"
                    className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:inline-flex"
                >
                    <ShoppingBag className="h-4 w-4" />
                    Nova Compra
                </Link>
            </div>
        ) : view_mode === 'pos' ? (
            <div className="flex items-center gap-2">
                <Link
                    href="/pdv"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-artemis-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-artemis-700"
                >
                    <ShoppingCart className="h-4 w-4" />
                    Abrir PDV
                </Link>
                <Link
                    href="/caixa"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                    <Wallet className="h-4 w-4" />
                    Meu Caixa
                </Link>
            </div>
        ) : (
            <div className="flex items-center gap-2">
                <Link
                    href="/estoque"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-artemis-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-artemis-700"
                >
                    <Boxes className="h-4 w-4" />
                    Movimentar Estoque
                </Link>
                <Link
                    href="/compras/nova"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                    <ShoppingBag className="h-4 w-4" />
                    Nova Compra
                </Link>
            </div>
        );

    return (
        <AppLayout title="Dashboard" subtitle={subtitle} actions={headerActions}>
            {view_mode === 'executive' && executive && (
                <div className="space-y-6">
                    {/* Primary Executive KPIs */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Vendas Hoje
                                    </span>
                                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-artemis-50 text-artemis-600">
                                        <ShoppingCart className="h-4 w-4" />
                                    </div>
                                </div>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(executive.kpis.sales_today_cents)}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    {executive.kpis.sales_today_count} venda(s) concluída(s) hoje
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Faturamento do Mês
                                    </span>
                                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                                        <TrendingUp className="h-4 w-4" />
                                    </div>
                                </div>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(executive.kpis.revenue_month_cents)}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    Ticket médio:{' '}
                                    <span className="font-semibold text-slate-700">
                                        {formatBRL(executive.kpis.average_ticket_month_cents)}
                                    </span>{' '}
                                    ({executive.kpis.sales_month_count} vendas)
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Lucro Bruto (Mês)
                                    </span>
                                    <Badge tone="emerald">Margem {formatBps(executive.kpis.gross_margin_bps)}</Badge>
                                </div>
                                <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                                    {formatBRL(executive.kpis.gross_profit_month_cents)}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    Receita líquida menos CMV ({formatBRL(executive.kpis.cmv_month_cents)})
                                </p>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Contas (7d + Vencidas)
                                    </span>
                                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                                        <CalendarClock className="h-4 w-4" />
                                    </div>
                                </div>
                                <div className="mt-2 space-y-1 text-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-600">A Pagar:</span>
                                        <span className="font-bold text-rose-700 tabular-nums">
                                            {formatBRL(
                                                executive.kpis.payable_overdue_cents +
                                                    executive.kpis.payable_due_7d_cents,
                                            )}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-slate-600">A Receber:</span>
                                        <span className="font-bold text-emerald-700 tabular-nums">
                                            {formatBRL(
                                                executive.kpis.receivable_overdue_cents +
                                                    executive.kpis.receivable_due_7d_cents,
                                            )}
                                        </span>
                                    </div>
                                </div>
                                <div className="mt-2 flex items-center gap-1.5">
                                    {executive.kpis.payable_overdue_count + executive.kpis.receivable_overdue_count >
                                    0 ? (
                                        <Badge tone="rose">
                                            {executive.kpis.payable_overdue_count +
                                                executive.kpis.receivable_overdue_count}{' '}
                                            vencida(s)
                                        </Badge>
                                    ) : (
                                        <Badge tone="emerald">Em dia</Badge>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Operational Strip: Stock Alerts, Active Cash Sessions, Quick Actions */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                        <Card className="lg:col-span-4">
                            <CardContent className="flex items-center justify-between gap-4 p-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                                        <AlertTriangle className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Alertas de Estoque
                                        </p>
                                        <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                                            {stock_alerts.out_of_stock_count + stock_alerts.low_stock_count}{' '}
                                            <span className="text-xs font-normal text-slate-500">
                                                de {stock_alerts.total_active_products} ativos
                                            </span>
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-col items-end gap-1">
                                    <Badge tone="rose">{stock_alerts.out_of_stock_count} zerado(s)</Badge>
                                    <Badge tone="amber">{stock_alerts.low_stock_count} baixo(s)</Badge>
                                </div>
                            </CardContent>
                        </Card>

                        <Card className="lg:col-span-4">
                            <CardContent className="flex items-center justify-between gap-4 p-4">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                                        <Wallet className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                            Caixas Abertos Agora
                                        </p>
                                        <p className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                                            {executive.kpis.open_sessions_count} terminal(is)
                                        </p>
                                        {executive.open_sessions[0] && (
                                            <p className="text-xs text-slate-500">
                                                {executive.open_sessions[0].register_code} ·{' '}
                                                {executive.open_sessions[0].operator_name}
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <Link
                                    href="/caixa"
                                    className="text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                                >
                                    Gerenciar →
                                </Link>
                            </CardContent>
                        </Card>

                        <Card className="lg:col-span-4">
                            <CardContent className="p-4">
                                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Ações Rápidas
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                    <Link
                                        href="/pdv"
                                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-artemis-300 hover:bg-artemis-50 hover:text-artemis-800"
                                    >
                                        <ShoppingCart className="h-3.5 w-3.5 text-artemis-600" />
                                        Abrir PDV
                                    </Link>
                                    <Link
                                        href="/compras/nova"
                                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-artemis-300 hover:bg-artemis-50 hover:text-artemis-800"
                                    >
                                        <ShoppingBag className="h-3.5 w-3.5 text-blue-600" />
                                        Nova Compra
                                    </Link>
                                    <Link
                                        href="/estoque"
                                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-artemis-300 hover:bg-artemis-50 hover:text-artemis-800"
                                    >
                                        <Boxes className="h-3.5 w-3.5 text-amber-600" />
                                        Mov. Estoque
                                    </Link>
                                    <Link
                                        href="/financeiro/dre"
                                        className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-artemis-300 hover:bg-artemis-50 hover:text-artemis-800"
                                    >
                                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                                        Ver DRE
                                    </Link>
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Charts Row */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <Revenue14DaysChart data={executive.revenue_last_14_days} />
                        <PaymentDistributionCard rows={executive.payment_distribution} />
                    </div>

                    {/* Top 10 Products & Low Stock Alerts */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <Card className="lg:col-span-7">
                            <CardHeader>
                                <div>
                                    <CardTitle>Top 10 Produtos Mais Vendidos</CardTitle>
                                    <CardDescription>Ranking por faturamento nos últimos 30 dias</CardDescription>
                                </div>
                                <Link
                                    href="/produtos"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                                >
                                    Ver Catálogo
                                    <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                            </CardHeader>
                            <CardContent className="p-0">
                                {executive.top_products.length === 0 ? (
                                    <EmptyState
                                        title="Nenhuma venda registrada nos últimos 30 dias"
                                        description="O ranking será preenchido automaticamente conforme vendas forem finalizadas no PDV."
                                    />
                                ) : (
                                    <Table>
                                        <TableHead>
                                            <TableRow>
                                                <TableHeaderCell>#</TableHeaderCell>
                                                <TableHeaderCell>Produto</TableHeaderCell>
                                                <TableHeaderCell numeric>Qtd.</TableHeaderCell>
                                                <TableHeaderCell numeric>Receita</TableHeaderCell>
                                                <TableHeaderCell numeric>Margem</TableHeaderCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {executive.top_products.map((prod, index) => (
                                                <TableRow key={prod.product_id}>
                                                    <TableCell className="w-10 font-semibold text-slate-400 tabular-nums">
                                                        {index + 1}
                                                    </TableCell>
                                                    <TableCell>
                                                        <p className="font-medium text-slate-900">{prod.name}</p>
                                                        <p className="font-mono text-xs text-slate-400">{prod.sku}</p>
                                                    </TableCell>
                                                    <TableCell numeric>
                                                        {formatQty(prod.quantity_milli, prod.unit)}
                                                    </TableCell>
                                                    <TableCell numeric className="font-semibold text-slate-900">
                                                        {formatBRL(prod.revenue_cents)}
                                                    </TableCell>
                                                    <TableCell numeric>
                                                        <Badge tone={prod.margin_bps >= 3000 ? 'emerald' : 'blue'}>
                                                            {formatBps(prod.margin_bps)}
                                                        </Badge>
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </CardContent>
                        </Card>

                        <StockAlertsWidget stockAlerts={stock_alerts} />
                    </div>

                    {/* Financial Actionable Widgets */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        <FinancialAlertsWidget
                            title="Contas a Pagar — Atenção"
                            href="/financeiro/contas-pagar"
                            linkLabel="Ver Contas a Pagar"
                            items={executive.upcoming_payables}
                            overdueCount={executive.kpis.payable_overdue_count}
                            overdueCents={executive.kpis.payable_overdue_cents}
                            due7dCount={executive.kpis.payable_due_7d_count}
                            due7dCents={executive.kpis.payable_due_7d_cents}
                            icon="payable"
                        />
                        <FinancialAlertsWidget
                            title="Contas a Receber — Atenção"
                            href="/financeiro/contas-receber"
                            linkLabel="Ver Contas a Receber"
                            items={executive.upcoming_receivables}
                            overdueCount={executive.kpis.receivable_overdue_count}
                            overdueCents={executive.kpis.receivable_overdue_cents}
                            due7dCount={executive.kpis.receivable_due_7d_count}
                            due7dCents={executive.kpis.receivable_due_7d_cents}
                            icon="receivable"
                        />
                    </div>
                </div>
            )}

            {view_mode === 'pos' && pos && (
                <div className="space-y-6">
                    {/* Active Cash Session Card */}
                    {pos.active_session ? (
                        <Card className="border-emerald-200 bg-emerald-50/40">
                            <CardHeader className="border-emerald-100">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-artemis-600 text-white">
                                        <Wallet className="h-5 w-5" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <CardTitle>
                                                {pos.active_session.register_code} — {pos.active_session.register_name}
                                            </CardTitle>
                                            <Badge tone="emerald">Caixa Aberto</Badge>
                                        </div>
                                        <CardDescription>
                                            Aberto em {formatDateTimeBR(pos.active_session.opened_at, tz)}
                                        </CardDescription>
                                    </div>
                                </div>
                                <Link
                                    href="/pdv"
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-artemis-600 px-4 text-sm font-medium text-white shadow-xs hover:bg-artemis-700"
                                >
                                    <ShoppingCart className="h-4 w-4" />
                                    Ir para o PDV
                                </Link>
                            </CardHeader>
                            <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                                <div>
                                    <p className="text-xs text-slate-500">Fundo Inicial</p>
                                    <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                                        {formatBRL(pos.active_session.opening_balance_cents)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-500">Vendas na Sessão</p>
                                    <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                                        {formatBRL(pos.active_session.sales_total_cents)}{' '}
                                        <span className="text-xs font-normal text-slate-500">
                                            ({pos.active_session.sales_count})
                                        </span>
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-500">Suprimentos</p>
                                    <p className="mt-0.5 text-base font-bold text-blue-700 tabular-nums">
                                        +{formatBRL(pos.active_session.suprimento_cents)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-500">Sangrias</p>
                                    <p className="mt-0.5 text-base font-bold text-rose-700 tabular-nums">
                                        -{formatBRL(pos.active_session.sangria_cents)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-500">Esperado em Gaveta</p>
                                    <p className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                                        {formatBRL(pos.active_session.expected_cash_cents)}
                                    </p>
                                </div>
                            </CardContent>
                        </Card>
                    ) : (
                        <Card className="border-amber-200 bg-amber-50/50">
                            <CardContent className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
                                <div>
                                    <h3 className="text-base font-semibold text-amber-950">
                                        Você não possui nenhum caixa aberto no momento
                                    </h3>
                                    <p className="mt-1 text-sm text-amber-800">
                                        Abra um terminal no módulo de PDV ou Caixa para começar a registrar vendas.
                                    </p>
                                </div>
                                <Link
                                    href="/pdv"
                                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-artemis-600 px-4 text-sm font-medium text-white shadow-xs hover:bg-artemis-700"
                                >
                                    <ShoppingCart className="h-4 w-4" />
                                    Abrir Caixa no PDV
                                </Link>
                            </CardContent>
                        </Card>
                    )}

                    {/* Operator KPIs */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Card>
                            <CardContent className="p-5">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Minhas Vendas Hoje
                                </p>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(pos.my_sales_today_cents)}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    {pos.my_sales_today_count} venda(s) finalizada(s)
                                </p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Meu Ticket Médio Hoje
                                </p>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(pos.my_average_ticket_today_cents)}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">Média por cupom emitido hoje</p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Caixas Abertos na Loja
                                </p>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {pos.open_sessions_count}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">Terminais em operação</p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Produtos em Alerta
                                </p>
                                <p className="mt-2 text-2xl font-bold text-amber-700 tabular-nums">
                                    {stock_alerts.out_of_stock_count + stock_alerts.low_stock_count}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    {stock_alerts.out_of_stock_count} zerado(s) · {stock_alerts.low_stock_count}{' '}
                                    baixo(s)
                                </p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Recent Sales & Payment Breakdown */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <Card className="lg:col-span-8">
                            <CardHeader>
                                <div>
                                    <CardTitle>Minhas Últimas Vendas</CardTitle>
                                    <CardDescription>Cupons registrados pelo seu usuário</CardDescription>
                                </div>
                                <Link
                                    href="/vendas"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                                >
                                    Ver Todas
                                    <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                            </CardHeader>
                            <CardContent className="p-0">
                                {pos.recent_sales.length === 0 ? (
                                    <EmptyState
                                        icon={<Receipt className="h-6 w-6" />}
                                        title="Nenhuma venda registrada"
                                        description="Suas vendas do PDV aparecerão aqui."
                                    />
                                ) : (
                                    <Table>
                                        <TableHead>
                                            <TableRow>
                                                <TableHeaderCell>Código</TableHeaderCell>
                                                <TableHeaderCell>Cliente</TableHeaderCell>
                                                <TableHeaderCell>Data/Hora</TableHeaderCell>
                                                <TableHeaderCell>Status</TableHeaderCell>
                                                <TableHeaderCell numeric>Total</TableHeaderCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {pos.recent_sales.map((sale) => (
                                                <TableRow key={sale.id}>
                                                    <TableCell className="font-mono font-semibold text-slate-900">
                                                        <Link
                                                            href={`/vendas/${sale.id}`}
                                                            className="hover:text-artemis-700"
                                                        >
                                                            {sale.code}
                                                        </Link>
                                                    </TableCell>
                                                    <TableCell>{sale.customer_name ?? 'Consumidor Final'}</TableCell>
                                                    <TableCell className="whitespace-nowrap text-xs text-slate-500 tabular-nums">
                                                        {formatDateTimeBR(sale.sold_at, tz)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge tone={sale.status === 'completed' ? 'emerald' : 'rose'}>
                                                            {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell numeric className="font-semibold text-slate-900">
                                                        {formatBRL(sale.total_cents)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </CardContent>
                        </Card>

                        <PaymentDistributionCard
                            rows={pos.my_payment_distribution}
                            title="Meus Recebimentos Hoje"
                            subtitle="Distribuição das suas vendas de hoje"
                        />
                    </div>
                </div>
            )}

            {view_mode === 'stock' && stock && (
                <div className="space-y-6">
                    {/* Stock KPIs */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Produtos Ativos
                                    </span>
                                    <Package className="h-4 w-4 text-artemis-600" />
                                </div>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {stock_alerts.total_active_products}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">SKUs disponíveis no catálogo</p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Estoque Zerado / Baixo
                                    </span>
                                    <AlertTriangle className="h-4 w-4 text-rose-500" />
                                </div>
                                <p className="mt-2 text-2xl font-bold text-rose-700 tabular-nums">
                                    {stock_alerts.out_of_stock_count} / {stock_alerts.low_stock_count}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">Zerados vs abaixo do mínimo</p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Compras em Aberto
                                    </span>
                                    <ShoppingBag className="h-4 w-4 text-blue-600" />
                                </div>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {stock.pending_purchases_count}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                                    Total previsto: {formatBRL(stock.pending_purchases_total_cents)}
                                </p>
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                        Movimentações (7d)
                                    </span>
                                    <Boxes className="h-4 w-4 text-emerald-600" />
                                </div>
                                <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                                    {stock.movements_last_7_days_count}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">Registros no livro de estoque</p>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Quick Actions for Estoquista */}
                    <Card>
                        <CardContent className="flex flex-wrap items-center gap-2 p-4">
                            <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Ações Rápidas:
                            </span>
                            <Link
                                href="/estoque"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-artemis-50 hover:text-artemis-800"
                            >
                                <Boxes className="h-3.5 w-3.5 text-artemis-600" />
                                Movimentar Estoque
                            </Link>
                            <Link
                                href="/compras/nova"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-artemis-50 hover:text-artemis-800"
                            >
                                <ShoppingBag className="h-3.5 w-3.5 text-blue-600" />
                                Nova Compra
                            </Link>
                            <Link
                                href="/produtos"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-artemis-50 hover:text-artemis-800"
                            >
                                <Package className="h-3.5 w-3.5 text-amber-600" />
                                Produtos
                            </Link>
                            <Link
                                href="/fornecedores"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-artemis-50 hover:text-artemis-800"
                            >
                                <Truck className="h-3.5 w-3.5 text-slate-600" />
                                Fornecedores
                            </Link>
                        </CardContent>
                    </Card>

                    {/* Low Stock + Pending Purchases */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        <StockAlertsWidget stockAlerts={stock_alerts} />

                        <Card className="lg:col-span-7">
                            <CardHeader>
                                <div>
                                    <CardTitle>Pedidos de Compra Aguardando Recebimento</CardTitle>
                                    <CardDescription>Pedidos em rascunho ou enviados ao fornecedor</CardDescription>
                                </div>
                                <Link
                                    href="/compras"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                                >
                                    Ver Compras
                                    <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                            </CardHeader>
                            <CardContent className="p-0">
                                {stock.pending_purchases.length === 0 ? (
                                    <EmptyState
                                        title="Nenhum pedido pendente"
                                        description="Todos os pedidos de compra foram recebidos."
                                    />
                                ) : (
                                    <Table>
                                        <TableHead>
                                            <TableRow>
                                                <TableHeaderCell>Pedido</TableHeaderCell>
                                                <TableHeaderCell>Fornecedor</TableHeaderCell>
                                                <TableHeaderCell>Vencimento</TableHeaderCell>
                                                <TableHeaderCell>Status</TableHeaderCell>
                                                <TableHeaderCell numeric>Total</TableHeaderCell>
                                            </TableRow>
                                        </TableHead>
                                        <TableBody>
                                            {stock.pending_purchases.map((po) => (
                                                <TableRow key={po.id}>
                                                    <TableCell className="font-mono font-semibold text-slate-900">
                                                        <Link
                                                            href={`/compras/${po.id}`}
                                                            className="hover:text-artemis-700"
                                                        >
                                                            {po.code}
                                                        </Link>
                                                    </TableCell>
                                                    <TableCell>{po.supplier_name}</TableCell>
                                                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                                                        {formatDateBR(po.due_date)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge tone={po.status === 'ordered' ? 'blue' : 'slate'}>
                                                            {po.status === 'ordered' ? 'Pedido' : 'Rascunho'}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell numeric className="font-semibold text-slate-900">
                                                        {formatBRL(po.total_cents)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                )}
                            </CardContent>
                        </Card>
                    </div>

                    {/* Recent Stock Movements */}
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Últimas Movimentações de Estoque</CardTitle>
                                <CardDescription>
                                    Histórico recente de entradas, saídas, vendas e compras
                                </CardDescription>
                            </div>
                            <Link
                                href="/estoque"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-artemis-700 hover:text-artemis-800"
                            >
                                Histórico Completo
                                <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                        </CardHeader>
                        <CardContent className="p-0">
                            {stock.recent_movements.length === 0 ? (
                                <EmptyState
                                    title="Sem movimentações registradas"
                                    description="As movimentações de estoque aparecerão aqui."
                                />
                            ) : (
                                <Table>
                                    <TableHead>
                                        <TableRow>
                                            <TableHeaderCell>Data/Hora</TableHeaderCell>
                                            <TableHeaderCell>Produto</TableHeaderCell>
                                            <TableHeaderCell>Tipo</TableHeaderCell>
                                            <TableHeaderCell numeric>Variação</TableHeaderCell>
                                            <TableHeaderCell numeric>Saldo Final</TableHeaderCell>
                                            <TableHeaderCell>Responsável</TableHeaderCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {stock.recent_movements.map((mv) => (
                                            <TableRow key={mv.id}>
                                                <TableCell className="whitespace-nowrap text-xs text-slate-500 tabular-nums">
                                                    {formatDateTimeBR(mv.created_at, tz)}
                                                </TableCell>
                                                <TableCell>
                                                    <p className="font-medium text-slate-900">{mv.product_name}</p>
                                                    <p className="text-xs text-slate-400">{mv.reason}</p>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge tone={movementBadgeTone(mv.movement_type)}>
                                                        {movementTypeLabel(mv.movement_type)}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell
                                                    numeric
                                                    className={
                                                        mv.quantity_delta_milli > 0
                                                            ? 'font-semibold text-emerald-700'
                                                            : 'font-semibold text-rose-700'
                                                    }
                                                >
                                                    {mv.quantity_delta_milli > 0 ? '+' : ''}
                                                    {formatQty(mv.quantity_delta_milli, mv.unit)}
                                                </TableCell>
                                                <TableCell numeric>
                                                    {formatQty(mv.balance_after_milli, mv.unit)}
                                                </TableCell>
                                                <TableCell className="text-xs text-slate-600">{mv.user_name}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}
        </AppLayout>
    );
}
