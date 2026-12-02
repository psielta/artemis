import { Link, router } from '@inertiajs/react';
import { Eye, Filter, Pencil, Plus, Search, ShoppingBag, Truck, CheckCircle2, Clock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { PurchaseStatusBadge } from '@/components/finance/StatusBadge';
import {
    Button,
    Card,
    CardContent,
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
import { formatBRL, formatDateBR } from '@/lib/format';
import type { Paginated, PurchaseOrder, Supplier } from '@/types/erp';

interface PurchaseKpis {
    open_total_cents: number;
    open_count: number;
    received_month_total_cents: number;
    received_month_count: number;
}

interface PurchaseFilters {
    status?: string | null;
    supplier_id?: number | null;
    search?: string | null;
}

interface PurchasingIndexProps {
    orders: Paginated<PurchaseOrder>;
    kpis: PurchaseKpis;
    suppliers: Supplier[];
    filters: PurchaseFilters;
}

const STATUS_OPTIONS = [
    { value: 'all', label: 'Todos os status' },
    { value: 'draft', label: 'Rascunho' },
    { value: 'ordered', label: 'Pedido Enviado' },
    { value: 'received', label: 'Recebido' },
    { value: 'cancelled', label: 'Cancelado' },
];

export default function PurchasingIndex({ orders, kpis, suppliers, filters }: PurchasingIndexProps) {
    const [status, setStatus] = useState(filters.status ?? 'all');
    const [supplierId, setSupplierId] = useState(filters.supplier_id ? String(filters.supplier_id) : '');
    const [search, setSearch] = useState(filters.search ?? '');

    function applyFilters(event?: FormEvent) {
        event?.preventDefault();
        const params: Record<string, string> = {};
        if (status && status !== 'all') {
            params.status = status;
        }
        if (supplierId) {
            params.supplier_id = supplierId;
        }
        if (search.trim()) {
            params.search = search.trim();
        }
        router.get('/compras', params, { preserveState: true, replace: true });
    }

    function clearFilters() {
        setStatus('all');
        setSupplierId('');
        setSearch('');
        router.get('/compras', {}, { preserveState: true, replace: true });
    }

    const hasFilters = Boolean((filters.status && filters.status !== 'all') || filters.supplier_id || filters.search);

    return (
        <AppLayout
            title="Compras & Entrada de Mercadorias"
            subtitle="Gerencie pedidos de compra, entradas de estoque, atualização de custo e geração de contas a pagar"
            actions={
                <Link href="/compras/nova">
                    <Button>
                        <Plus className="h-4 w-4" />
                        Nova Compra
                    </Button>
                </Link>
            }
        >
            <div className="space-y-6">
                {/* KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Em Aberto (Rascunho/Pedido)
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(kpis.open_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    {kpis.open_count} {kpis.open_count === 1 ? 'pedido pendente' : 'pedidos pendentes'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                                <Clock className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Recebidos no Mês
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-artemis-700 tabular-nums">
                                    {formatBRL(kpis.received_month_total_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                                    {kpis.received_month_count}{' '}
                                    {kpis.received_month_count === 1 ? 'entrada confirmada' : 'entradas confirmadas'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-artemis-50 text-artemis-600">
                                <CheckCircle2 className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Pedidos Filtrados
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{orders.total}</p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    {hasFilters ? 'Com filtros aplicados' : 'Total cadastrado'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                                <ShoppingBag className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Fornecedores Ativos
                                </p>
                                <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                                    {suppliers.filter((s) => s.active).length}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">Disponíveis para compra</p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                                <Truck className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Filters */}
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={applyFilters} className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                            <div className="md:col-span-4">
                                <Input
                                    label="Buscar"
                                    placeholder="Código CMP-..., NF ou fornecedor..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    prefixAddon={<Search className="h-4 w-4" />}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    label="Status"
                                    value={status}
                                    onChange={(e) => setStatus(e.target.value)}
                                    options={STATUS_OPTIONS}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    label="Fornecedor"
                                    value={supplierId}
                                    onChange={(e) => setSupplierId(e.target.value)}
                                    placeholder="Todos os fornecedores"
                                    options={suppliers.map((s) => ({
                                        value: s.id,
                                        label: s.trade_name ? `${s.trade_name} (${s.name})` : s.name,
                                    }))}
                                />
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

                {/* Table */}
                <Card>
                    {orders.data.length === 0 ? (
                        <EmptyState
                            icon={<ShoppingBag className="h-6 w-6" />}
                            title="Nenhum pedido de compra encontrado"
                            description={
                                hasFilters
                                    ? 'Tente ajustar os filtros de busca ou status.'
                                    : 'Cadastre seu primeiro pedido de compra para dar entrada em mercadorias.'
                            }
                            action={
                                hasFilters ? (
                                    <Button variant="outline" onClick={clearFilters}>
                                        Limpar filtros
                                    </Button>
                                ) : (
                                    <Link href="/compras/nova">
                                        <Button>
                                            <Plus className="h-4 w-4" />
                                            Nova Compra
                                        </Button>
                                    </Link>
                                )
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Código</TableHeaderCell>
                                        <TableHeaderCell>Fornecedor</TableHeaderCell>
                                        <TableHeaderCell>NF</TableHeaderCell>
                                        <TableHeaderCell>Emissão</TableHeaderCell>
                                        <TableHeaderCell>1º Vencimento</TableHeaderCell>
                                        <TableHeaderCell numeric>Itens</TableHeaderCell>
                                        <TableHeaderCell numeric>Total</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {orders.data.map((order) => (
                                        <TableRow key={order.id}>
                                            <TableCell>
                                                <Link
                                                    href={`/compras/${order.id}`}
                                                    className="font-mono text-xs font-semibold text-artemis-700 hover:underline"
                                                >
                                                    {order.code}
                                                </Link>
                                            </TableCell>
                                            <TableCell>
                                                <p className="font-medium text-slate-900">
                                                    {order.supplier?.trade_name || order.supplier?.name || '—'}
                                                </p>
                                                {order.supplier?.trade_name && (
                                                    <p className="text-xs text-slate-500">{order.supplier.name}</p>
                                                )}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs text-slate-600">
                                                {order.invoice_number || '—'}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                {formatDateBR(order.issue_date)}
                                            </TableCell>
                                            <TableCell className="whitespace-nowrap">
                                                <span>{formatDateBR(order.due_date)}</span>
                                                {order.installments > 1 && (
                                                    <span className="ml-1.5 text-xs text-slate-500">
                                                        ({order.installments}x)
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell numeric>{order.items?.length ?? 0}</TableCell>
                                            <TableCell numeric className="font-semibold text-slate-900">
                                                {formatBRL(order.total_cents)}
                                            </TableCell>
                                            <TableCell>
                                                <PurchaseStatusBadge status={order.status} />
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    <Link href={`/compras/${order.id}`}>
                                                        <Button variant="outline" size="sm">
                                                            <Eye className="h-3.5 w-3.5" />
                                                            Detalhes
                                                        </Button>
                                                    </Link>
                                                    {(order.status === 'draft' || order.status === 'ordered') && (
                                                        <Link href={`/compras/${order.id}/editar`}>
                                                            <Button variant="ghost" size="sm" title="Editar">
                                                                <Pencil className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </Link>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={orders} />
                        </>
                    )}
                </Card>
            </div>
        </AppLayout>
    );
}
