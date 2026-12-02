import { Link, router } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowDownCircle,
    ArrowUpCircle,
    CalendarClock,
    CheckCircle2,
    Clock,
    Filter,
    Pencil,
    Plus,
    Search,
    XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { EntryFormModal } from '@/components/finance/EntryFormModal';
import { SettleEntryModal } from '@/components/finance/SettleEntryModal';
import { FinancialEntryStatusBadge } from '@/components/finance/StatusBadge';
import {
    Badge,
    Button,
    Card,
    CardContent,
    ConfirmDialog,
    EmptyState,
    Input,
    Pagination,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBRL, formatDateBR, paymentMethodLabel } from '@/lib/format';
import type {
    Customer,
    FinancialCategory,
    FinancialEntry,
    FinancialEntryType,
    Paginated,
    PurchaseOrder,
    Sale,
    Supplier,
} from '@/types/erp';

type EntryWithRelations = FinancialEntry & {
    sale?: Sale | null;
    purchase_order?: PurchaseOrder | null;
};

interface EntrySummaryCards {
    open_total_cents: number;
    open_count: number;
    overdue_total_cents: number;
    overdue_count: number;
    due_7d_total_cents: number;
    due_7d_count: number;
    paid_month_total_cents: number;
    paid_month_count: number;
}

interface EntryFilters {
    status?: string | null;
    category_id?: number | null;
    supplier_id?: number | null;
    customer_id?: number | null;
    from?: string | null;
    to?: string | null;
    search?: string | null;
}

interface FinanceEntriesIndexProps {
    entry_type: FinancialEntryType;
    entries: Paginated<EntryWithRelations>;
    summary: EntrySummaryCards;
    form_categories: FinancialCategory[];
    all_categories: FinancialCategory[];
    suppliers: Supplier[];
    customers: Customer[];
    filters: EntryFilters;
    today: string;
}

export default function FinanceEntriesIndex({
    entry_type,
    entries,
    summary,
    form_categories,
    all_categories,
    suppliers,
    customers,
    filters,
    today,
}: FinanceEntriesIndexProps) {
    const isPayable = entry_type === 'payable';
    const baseUrl = isPayable ? '/financeiro/contas-pagar' : '/financeiro/contas-receber';

    const [status, setStatus] = useState(filters.status ?? 'all');
    const [categoryId, setCategoryId] = useState(filters.category_id ? String(filters.category_id) : '');
    const [partyId, setPartyId] = useState(
        isPayable
            ? filters.supplier_id
                ? String(filters.supplier_id)
                : ''
            : filters.customer_id
              ? String(filters.customer_id)
              : '',
    );
    const [from, setFrom] = useState(filters.from ?? '');
    const [to, setTo] = useState(filters.to ?? '');
    const [search, setSearch] = useState(filters.search ?? '');

    const [formOpen, setFormOpen] = useState(false);
    const [editingEntry, setEditingEntry] = useState<EntryWithRelations | null>(null);
    const [settlingEntry, setSettlingEntry] = useState<EntryWithRelations | null>(null);
    const [cancellingEntry, setCancellingEntry] = useState<EntryWithRelations | null>(null);
    const [cancelling, setCancelling] = useState(false);

    function visitWithFilters(overrides?: Partial<{ status: string }>) {
        const nextStatus = overrides?.status ?? status;
        const params: Record<string, string> = {};
        if (nextStatus && nextStatus !== 'all') {
            params.status = nextStatus;
        }
        if (categoryId) {
            params.category_id = categoryId;
        }
        if (partyId) {
            params[isPayable ? 'supplier_id' : 'customer_id'] = partyId;
        }
        if (from) {
            params.from = from;
        }
        if (to) {
            params.to = to;
        }
        if (search.trim()) {
            params.search = search.trim();
        }
        router.get(baseUrl, params, { preserveState: true, replace: true });
    }

    function handleFilterSubmit(event: FormEvent) {
        event.preventDefault();
        visitWithFilters();
    }

    function clearFilters() {
        setStatus('all');
        setCategoryId('');
        setPartyId('');
        setFrom('');
        setTo('');
        setSearch('');
        router.get(baseUrl, {}, { preserveState: true, replace: true });
    }

    function openCreateModal() {
        setEditingEntry(null);
        setFormOpen(true);
    }

    function openEditModal(entry: EntryWithRelations) {
        setEditingEntry(entry);
        setFormOpen(true);
    }

    function handleCancelConfirm() {
        if (!cancellingEntry) {
            return;
        }
        setCancelling(true);
        router.post(
            `/financeiro/lancamentos/${cancellingEntry.id}/cancelar`,
            {},
            {
                onFinish: () => {
                    setCancelling(false);
                    setCancellingEntry(null);
                },
            },
        );
    }

    const hasFilters = Boolean(
        (filters.status && filters.status !== 'all') ||
        filters.category_id ||
        filters.supplier_id ||
        filters.customer_id ||
        filters.from ||
        filters.to ||
        filters.search,
    );

    const statusTabs = [
        { key: 'all', label: 'Todos' },
        { key: 'pending', label: 'Em Aberto' },
        { key: 'overdue', label: `Vencidos (${summary.overdue_count})` },
        { key: 'paid', label: isPayable ? 'Pagos' : 'Recebidos' },
        { key: 'cancelled', label: 'Cancelados' },
    ];

    return (
        <AppLayout
            title={isPayable ? 'Contas a Pagar' : 'Contas a Receber'}
            subtitle={
                isPayable
                    ? 'Controle fornecedores, despesas operacionais, vencimentos e baixas de pagamento'
                    : 'Acompanhe recebimentos de vendas, crediário, cartão e lançamentos manuais'
            }
            actions={
                <Button onClick={openCreateModal}>
                    <Plus className="h-4 w-4" />
                    {isPayable ? 'Nova Conta a Pagar' : 'Nova Conta a Receber'}
                </Button>
            }
        >
            <div className="space-y-6">
                {/* Summary KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Em Aberto</p>
                                <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(summary.open_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    {summary.open_count}{' '}
                                    {summary.open_count === 1 ? 'título pendente' : 'títulos pendentes'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                                <Clock className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card className={summary.overdue_count > 0 ? 'border-rose-200 bg-rose-50/30' : ''}>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-rose-700">Vencidas</p>
                                <p className="mt-1.5 text-2xl font-bold text-rose-700 tabular-nums">
                                    {formatBRL(summary.overdue_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-rose-600 tabular-nums">
                                    {summary.overdue_count}{' '}
                                    {summary.overdue_count === 1 ? 'título em atraso' : 'títulos em atraso'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                                <AlertTriangle className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Vencendo em 7 dias
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-blue-700 tabular-nums">
                                    {formatBRL(summary.due_7d_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    {summary.due_7d_count}{' '}
                                    {summary.due_7d_count === 1 ? 'título próximo' : 'títulos próximos'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                                <CalendarClock className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    {isPayable ? 'Pagas no Mês' : 'Recebidas no Mês'}
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-artemis-700 tabular-nums">
                                    {formatBRL(summary.paid_month_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    {summary.paid_month_count}{' '}
                                    {summary.paid_month_count === 1 ? 'título liquidado' : 'títulos liquidados'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-artemis-50 text-artemis-600">
                                {isPayable ? (
                                    <ArrowUpCircle className="h-5 w-5" />
                                ) : (
                                    <ArrowDownCircle className="h-5 w-5" />
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Status Tabs + Filter Bar */}
                <Card>
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-3">
                        {statusTabs.map((tab) => {
                            const active = (filters.status ?? 'all') === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => {
                                        setStatus(tab.key);
                                        visitWithFilters({ status: tab.key });
                                    }}
                                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                                        active
                                            ? 'bg-artemis-600 text-white shadow-xs'
                                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    <CardContent className="p-4">
                        <form
                            onSubmit={handleFilterSubmit}
                            className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end"
                        >
                            <div className="md:col-span-3">
                                <Input
                                    label="Buscar"
                                    placeholder={isPayable ? 'Descrição ou fornecedor...' : 'Descrição ou cliente...'}
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    prefixAddon={<Search className="h-4 w-4" />}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    label="Categoria"
                                    value={categoryId}
                                    onChange={(e) => setCategoryId(e.target.value)}
                                    placeholder="Todas"
                                    options={all_categories.map((cat) => ({
                                        value: cat.id,
                                        label: cat.name,
                                    }))}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    label={isPayable ? 'Fornecedor' : 'Cliente'}
                                    value={partyId}
                                    onChange={(e) => setPartyId(e.target.value)}
                                    placeholder="Todos"
                                    options={
                                        isPayable
                                            ? suppliers.map((s) => ({
                                                  value: s.id,
                                                  label: s.trade_name || s.name,
                                              }))
                                            : customers.map((c) => ({
                                                  value: c.id,
                                                  label: c.name,
                                              }))
                                    }
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Input
                                    label="Vencimento de"
                                    type="date"
                                    value={from}
                                    onChange={(e) => setFrom(e.target.value)}
                                />
                            </div>
                            <div className="md:col-span-1">
                                <Input label="Até" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                            </div>
                            <div className="flex gap-2 md:col-span-2">
                                <Button type="submit" className="flex-1">
                                    <Filter className="h-4 w-4" />
                                    Filtrar
                                </Button>
                                {hasFilters && (
                                    <Button type="button" variant="outline" onClick={clearFilters}>
                                        Limpar
                                    </Button>
                                )}
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Entries Table */}
                <Card>
                    {entries.data.length === 0 ? (
                        <EmptyState
                            icon={
                                isPayable ? (
                                    <ArrowUpCircle className="h-6 w-6" />
                                ) : (
                                    <ArrowDownCircle className="h-6 w-6" />
                                )
                            }
                            title={`Nenhum lançamento encontrado em ${isPayable ? 'Contas a Pagar' : 'Contas a Receber'}`}
                            description={
                                hasFilters
                                    ? 'Ajuste ou limpe os filtros para visualizar outros lançamentos.'
                                    : 'Cadastre um lançamento manual para começar.'
                            }
                            action={
                                hasFilters ? (
                                    <Button variant="outline" onClick={clearFilters}>
                                        Limpar filtros
                                    </Button>
                                ) : (
                                    <Button onClick={openCreateModal}>
                                        <Plus className="h-4 w-4" />
                                        {isPayable ? 'Nova Conta a Pagar' : 'Nova Conta a Receber'}
                                    </Button>
                                )
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Descrição / Origem</TableHeaderCell>
                                        <TableHeaderCell>Categoria</TableHeaderCell>
                                        <TableHeaderCell>{isPayable ? 'Fornecedor' : 'Cliente'}</TableHeaderCell>
                                        <TableHeaderCell>Vencimento</TableHeaderCell>
                                        <TableHeaderCell numeric>Valor</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {entries.data.map((entry) => {
                                        const isOverdue =
                                            entry.status === 'pending' &&
                                            entry.due_date.slice(0, 10) < today.slice(0, 10);

                                        return (
                                            <TableRow key={entry.id} className={isOverdue ? 'bg-rose-50/40' : ''}>
                                                <TableCell>
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="font-medium text-slate-900">
                                                            {entry.description}
                                                        </span>
                                                        {entry.installment_total > 1 && (
                                                            <Badge tone="slate">
                                                                {entry.installment_number}/{entry.installment_total}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                                        <span>Comp: {formatDateBR(entry.competence_date)}</span>
                                                        {entry.payment_method && (
                                                            <span>· {paymentMethodLabel(entry.payment_method)}</span>
                                                        )}
                                                        {entry.purchase_order && (
                                                            <Link
                                                                href={`/compras/${entry.purchase_order.id}`}
                                                                className="font-mono text-artemis-700 hover:underline"
                                                            >
                                                                {entry.purchase_order.code}
                                                            </Link>
                                                        )}
                                                        {entry.sale && (
                                                            <Link
                                                                href={`/vendas/${entry.sale.id}`}
                                                                className="font-mono text-artemis-700 hover:underline"
                                                            >
                                                                {entry.sale.code}
                                                            </Link>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-xs text-slate-600">
                                                    {entry.category?.name ?? '—'}
                                                </TableCell>
                                                <TableCell className="text-sm text-slate-700">
                                                    {isPayable
                                                        ? entry.supplier?.trade_name || entry.supplier?.name || '—'
                                                        : entry.customer?.name || '—'}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    <span
                                                        className={
                                                            isOverdue ? 'font-semibold text-rose-700' : 'text-slate-700'
                                                        }
                                                    >
                                                        {formatDateBR(entry.due_date)}
                                                    </span>
                                                    {entry.paid_at && (
                                                        <p className="text-[11px] text-emerald-700">
                                                            Pago em {formatDateBR(entry.paid_at)}
                                                        </p>
                                                    )}
                                                </TableCell>
                                                <TableCell numeric className="font-semibold text-slate-900">
                                                    {formatBRL(entry.amount_cents)}
                                                </TableCell>
                                                <TableCell>
                                                    <FinancialEntryStatusBadge
                                                        status={entry.status}
                                                        dueDate={entry.due_date}
                                                        today={today}
                                                    />
                                                </TableCell>
                                                <TableCell numeric>
                                                    {entry.status === 'pending' ? (
                                                        <div className="inline-flex items-center justify-end gap-1">
                                                            <Button
                                                                size="sm"
                                                                variant="primary"
                                                                onClick={() => setSettlingEntry(entry)}
                                                            >
                                                                <CheckCircle2 className="h-3.5 w-3.5" />
                                                                Baixar
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                title="Editar lançamento"
                                                                onClick={() => openEditModal(entry)}
                                                            >
                                                                <Pencil className="h-3.5 w-3.5" />
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                title="Cancelar lançamento"
                                                                onClick={() => setCancellingEntry(entry)}
                                                            >
                                                                <XCircle className="h-3.5 w-3.5 text-rose-600" />
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-slate-400">—</span>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            <Pagination paginated={entries} />
                        </>
                    )}
                </Card>
            </div>

            <EntryFormModal
                open={formOpen}
                onClose={() => {
                    setFormOpen(false);
                    setEditingEntry(null);
                }}
                entryType={entry_type}
                editingEntry={editingEntry}
                categories={form_categories}
                suppliers={suppliers}
                customers={customers}
                today={today}
            />

            <SettleEntryModal entry={settlingEntry} onClose={() => setSettlingEntry(null)} />

            <ConfirmDialog
                open={Boolean(cancellingEntry)}
                onClose={() => setCancellingEntry(null)}
                onConfirm={handleCancelConfirm}
                title="Cancelar Lançamento Financeiro"
                description={
                    cancellingEntry
                        ? `Confirmar cancelamento de "${cancellingEntry.description}" no valor de ${formatBRL(cancellingEntry.amount_cents)}?`
                        : ''
                }
                confirmLabel="Cancelar Lançamento"
                variant="danger"
                loading={cancelling}
            />
        </AppLayout>
    );
}
