import { Link, router, usePage } from '@inertiajs/react';
import { Eye, Filter, Printer, Receipt, RotateCcw, Search, ShoppingCart } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
    Badge,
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
import { formatBRL, formatDateTimeBR, paymentMethodLabel } from '@/lib/format';
import type { Paginated, Sale, SharedPageProps } from '@/types/erp';

interface SalesFilters {
    q?: string | null;
    status?: string | null;
    from?: string | null;
    to?: string | null;
}

interface SalesListSummary {
    total_count: number;
    completed_count: number;
    cancelled_count: number;
    completed_total_cents: number;
}

interface SalesIndexProps {
    sales: Paginated<Sale>;
    filters: SalesFilters;
    summary: SalesListSummary;
    can_see_all: boolean;
}

export default function SalesIndex({ sales, filters, summary, can_see_all }: SalesIndexProps) {
    const { company } = usePage<SharedPageProps>().props;

    const [q, setQ] = useState(filters.q ?? '');
    const [status, setStatus] = useState(filters.status ?? '');
    const [from, setFrom] = useState(filters.from ?? '');
    const [to, setTo] = useState(filters.to ?? '');

    function handleFilter(event: FormEvent) {
        event.preventDefault();
        const params: Record<string, string> = {};
        if (q.trim()) {
            params.q = q.trim();
        }
        if (status) {
            params.status = status;
        }
        if (from) {
            params.from = from;
        }
        if (to) {
            params.to = to;
        }
        router.get('/vendas', params, { preserveState: true, replace: true });
    }

    function handleReset() {
        setQ('');
        setStatus('');
        setFrom('');
        setTo('');
        router.get('/vendas', {}, { preserveState: false, replace: true });
    }

    return (
        <AppLayout
            title="Vendas"
            subtitle={
                can_see_all
                    ? 'Histórico completo de vendas, reimpressão de cupons e estornos'
                    : 'Histórico das suas vendas realizadas no PDV'
            }
            actions={
                <Link href="/pdv">
                    <Button size="sm">
                        <ShoppingCart className="h-4 w-4" />
                        Abrir PDV
                    </Button>
                </Link>
            }
        >
            <div className="space-y-5">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Faturamento Concluído (Filtro)</p>
                            <p className="mt-1 text-2xl font-bold text-artemis-700">
                                {formatBRL(summary.completed_total_cents)}
                            </p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Vendas Concluídas</p>
                            <p className="mt-1 text-2xl font-bold text-slate-900">{summary.completed_count}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Vendas Canceladas</p>
                            <p className="mt-1 text-2xl font-bold text-rose-700">{summary.cancelled_count}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Total de Registros</p>
                            <p className="mt-1 text-2xl font-bold text-slate-900">{summary.total_count}</p>
                        </CardContent>
                    </Card>
                </div>

                {/* Filters */}
                <Card>
                    <CardContent>
                        <form
                            onSubmit={handleFilter}
                            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12 lg:items-end"
                        >
                            <div className="lg:col-span-4">
                                <Input
                                    label="Buscar código ou cliente"
                                    value={q}
                                    onChange={(e) => setQ(e.target.value)}
                                    placeholder="Ex.: VND-000001 ou nome/CPF"
                                />
                            </div>
                            <div className="lg:col-span-2">
                                <Select
                                    label="Status"
                                    value={status}
                                    onChange={(e) => setStatus(e.target.value)}
                                    options={[
                                        { value: '', label: 'Todos' },
                                        { value: 'completed', label: 'Concluídas' },
                                        { value: 'cancelled', label: 'Canceladas' },
                                    ]}
                                />
                            </div>
                            <div className="lg:col-span-2">
                                <Input label="De" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                            </div>
                            <div className="lg:col-span-2">
                                <Input label="Até" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                            </div>
                            <div className="flex items-center gap-2 lg:col-span-2">
                                <Button type="submit" className="flex-1">
                                    <Filter className="h-3.5 w-3.5" />
                                    Filtrar
                                </Button>
                                <Button type="button" variant="outline" onClick={handleReset} title="Limpar filtros">
                                    <RotateCcw className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Sales Table */}
                <Card>
                    {sales.data.length === 0 ? (
                        <CardContent>
                            <EmptyState
                                icon={<Receipt className="h-6 w-6" />}
                                title="Nenhuma venda encontrada"
                                description="Ajuste os filtros ou registre uma nova venda no PDV."
                                action={
                                    <div className="flex gap-2">
                                        {(filters.q || filters.status || filters.from || filters.to) && (
                                            <Button variant="outline" onClick={handleReset}>
                                                <Search className="h-4 w-4" />
                                                Limpar Filtros
                                            </Button>
                                        )}
                                        <Link href="/pdv">
                                            <Button>Ir para o PDV</Button>
                                        </Link>
                                    </div>
                                }
                            />
                        </CardContent>
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Código</TableHeaderCell>
                                        <TableHeaderCell>Data / Hora</TableHeaderCell>
                                        <TableHeaderCell>Cliente</TableHeaderCell>
                                        {can_see_all && <TableHeaderCell>Operador</TableHeaderCell>}
                                        <TableHeaderCell>Pagamentos</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Desconto</TableHeaderCell>
                                        <TableHeaderCell numeric>Total</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {sales.data.map((sale) => (
                                        <TableRow key={sale.id}>
                                            <TableCell>
                                                <Link
                                                    href={`/vendas/${sale.id}`}
                                                    className="font-mono text-xs font-bold text-artemis-700 hover:underline"
                                                >
                                                    {sale.code}
                                                </Link>
                                            </TableCell>
                                            <TableCell className="text-xs tabular-nums">
                                                {formatDateTimeBR(sale.sold_at, company.timezone)}
                                            </TableCell>
                                            <TableCell className="font-medium text-slate-900">
                                                {sale.customer?.name ?? 'Consumidor Final'}
                                            </TableCell>
                                            {can_see_all && (
                                                <TableCell className="text-xs text-slate-600">
                                                    {sale.user?.name ?? `Usuário #${sale.user_id}`}
                                                </TableCell>
                                            )}
                                            <TableCell>
                                                <div className="flex flex-wrap gap-1">
                                                    {(sale.payments ?? []).map((pm) => (
                                                        <Badge key={pm.id} tone="slate">
                                                            {paymentMethodLabel(pm.method)}
                                                            {pm.installments > 1 ? ` ${pm.installments}x` : ''}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <Badge tone={sale.status === 'completed' ? 'emerald' : 'rose'}>
                                                    {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell numeric className="text-xs text-slate-500">
                                                {sale.discount_cents > 0 ? `-${formatBRL(sale.discount_cents)}` : '—'}
                                            </TableCell>
                                            <TableCell numeric className="font-bold text-slate-900">
                                                {formatBRL(sale.total_cents)}
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="flex items-center justify-end gap-1.5">
                                                    <Link href={`/vendas/${sale.id}`}>
                                                        <Button variant="outline" size="sm">
                                                            <Eye className="h-3.5 w-3.5" />
                                                            Ver
                                                        </Button>
                                                    </Link>
                                                    <Link href={`/vendas/${sale.id}/cupom`} target="_blank">
                                                        <Button variant="ghost" size="sm" title="Imprimir Cupom 80mm">
                                                            <Printer className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </Link>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={sales} />
                        </>
                    )}
                </Card>
            </div>
        </AppLayout>
    );
}
