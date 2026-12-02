import { router, usePage } from '@inertiajs/react';
import { AlertTriangle, ArrowLeftRight, Boxes, Coins, History, Package, PackageX, Search, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { MovementTypeBadge, StockAlertBadge } from '@/components/catalog/StatusBadge';
import { type ProductMovementOption, StockMovementModal } from '@/components/catalog/StockMovementModal';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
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
import { formatBRL, formatDateTimeBR, formatQty } from '@/lib/format';
import type { Category, Paginated, Product, SharedPageProps, StockMovement, StockMovementType } from '@/types/erp';

interface InventoryKpis {
    total_active_products: number;
    low_stock_count: number;
    out_of_stock_count: number;
    total_stock_cost_cents: number;
}

interface InventoryProductRow extends Product {
    stock_value_cents: number;
}

interface InventoryFilters {
    search?: string | null;
    category_id?: number | null;
    stock_filter?: string | null;
    status?: string | null;
    movement_product_id?: number | null;
    movement_type?: StockMovementType | null;
    movement_search?: string | null;
}

interface InventoryIndexProps {
    kpis: InventoryKpis;
    products: Paginated<InventoryProductRow>;
    movements: Paginated<StockMovement>;
    categories: Category[];
    all_products: ProductMovementOption[];
    filters: InventoryFilters;
    can_manage: boolean;
}

const MOVEMENT_TYPE_OPTIONS: { value: string; label: string }[] = [
    { value: '', label: 'Todos os tipos' },
    { value: 'entrada', label: 'Entrada manual' },
    { value: 'saida', label: 'Saída manual' },
    { value: 'ajuste', label: 'Ajuste de inventário' },
    { value: 'venda', label: 'Venda PDV' },
    { value: 'estorno_venda', label: 'Estorno de venda' },
    { value: 'compra', label: 'Compra (Recebimento)' },
];

export default function InventoryIndex({
    kpis,
    products,
    movements,
    categories,
    all_products,
    filters,
    can_manage,
}: InventoryIndexProps) {
    const { company } = usePage<SharedPageProps>().props;

    const [search, setSearch] = useState(filters.search ?? '');
    const [categoryId, setCategoryId] = useState(filters.category_id ? String(filters.category_id) : '');
    const [stockFilter, setStockFilter] = useState(filters.stock_filter ?? 'all');
    const [status, setStatus] = useState(filters.status ?? 'active');

    const [movProductId, setMovProductId] = useState(
        filters.movement_product_id ? String(filters.movement_product_id) : '',
    );
    const [movType, setMovType] = useState<string>(filters.movement_type ?? '');
    const [movSearch, setMovSearch] = useState(filters.movement_search ?? '');

    const [modalOpen, setModalOpen] = useState(false);
    const [modalProductId, setModalProductId] = useState<number | null>(null);

    function visitWithFilters(overrides: Partial<Record<string, string | number | undefined>> = {}) {
        const params: Record<string, string | number | undefined> = {
            search: search.trim() || undefined,
            category_id: categoryId ? Number(categoryId) : undefined,
            stock_filter: stockFilter !== 'all' ? stockFilter : undefined,
            status: status !== 'active' ? status : undefined,
            movement_product_id: movProductId ? Number(movProductId) : undefined,
            movement_type: movType || undefined,
            movement_search: movSearch.trim() || undefined,
            ...overrides,
        };

        router.get('/estoque', params, {
            preserveState: true,
            preserveScroll: true,
            replace: true,
        });
    }

    function handleProductFilterSubmit(event: FormEvent) {
        event.preventDefault();
        visitWithFilters();
    }

    function handleMovementFilterSubmit(event: FormEvent) {
        event.preventDefault();
        visitWithFilters();
    }

    function selectStockFilter(next: 'all' | 'low' | 'zero') {
        setStockFilter(next);
        visitWithFilters({ stock_filter: next !== 'all' ? next : undefined });
    }

    function filterHistoryByProduct(productId: number) {
        const next = String(productId);
        setMovProductId(next);
        visitWithFilters({ movement_product_id: productId });
        const ledger = document.getElementById('stock-ledger-section');
        ledger?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function openMovementModal(productId: number | null = null) {
        setModalProductId(productId);
        setModalOpen(true);
    }

    function clearProductFilters() {
        setSearch('');
        setCategoryId('');
        setStockFilter('all');
        setStatus('active');
        visitWithFilters({
            search: undefined,
            category_id: undefined,
            stock_filter: undefined,
            status: undefined,
        });
    }

    function clearMovementFilters() {
        setMovProductId('');
        setMovType('');
        setMovSearch('');
        visitWithFilters({
            movement_product_id: undefined,
            movement_type: undefined,
            movement_search: undefined,
        });
    }

    const hasProductFilters = Boolean(
        filters.search ||
        filters.category_id ||
        (filters.stock_filter && filters.stock_filter !== 'all') ||
        (filters.status && filters.status !== 'active'),
    );

    const hasMovementFilters = Boolean(filters.movement_product_id || filters.movement_type || filters.movement_search);

    return (
        <AppLayout
            title="Controle de Estoque"
            subtitle="Posição atual de saldos, alertas de reposição e histórico imutável de movimentações"
            actions={
                can_manage ? (
                    <Button onClick={() => openMovementModal(null)}>
                        <ArrowLeftRight className="h-4 w-4" />
                        Nova Movimentação
                    </Button>
                ) : undefined
            }
        >
            <div className="space-y-6">
                {/* KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <Card>
                        <CardContent className="flex items-center justify-between p-4">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Itens Ativos
                                </p>
                                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                                    {kpis.total_active_products}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">Produtos no catálogo ativo</p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-artemis-50 text-artemis-700">
                                <Package className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>

                    <button type="button" onClick={() => selectStockFilter('low')} className="text-left">
                        <Card
                            className={`transition-colors hover:border-amber-300 ${
                                stockFilter === 'low' ? 'border-amber-400 ring-1 ring-amber-300' : ''
                            }`}
                        >
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Estoque Baixo
                                    </p>
                                    <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                                        {kpis.low_stock_count}
                                    </p>
                                    <p className="mt-0.5 text-xs text-slate-500">Abaixo ou igual ao mínimo</p>
                                </div>
                                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                            </CardContent>
                        </Card>
                    </button>

                    <button type="button" onClick={() => selectStockFilter('zero')} className="text-left">
                        <Card
                            className={`transition-colors hover:border-rose-300 ${
                                stockFilter === 'zero' ? 'border-rose-400 ring-1 ring-rose-300' : ''
                            }`}
                        >
                            <CardContent className="flex items-center justify-between p-4">
                                <div>
                                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Zerados / Sem Estoque
                                    </p>
                                    <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                                        {kpis.out_of_stock_count}
                                    </p>
                                    <p className="mt-0.5 text-xs text-slate-500">Saldo menor ou igual a zero</p>
                                </div>
                                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
                                    <PackageX className="h-5 w-5" />
                                </div>
                            </CardContent>
                        </Card>
                    </button>

                    <Card>
                        <CardContent className="flex items-center justify-between p-4">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Valor em Estoque (Custo)
                                </p>
                                <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                                    {formatBRL(kpis.total_stock_cost_cents)}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    Política negativa: {company.allow_negative_stock ? 'Permitida' : 'Bloqueada'}
                                </p>
                            </div>
                            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                                <Coins className="h-5 w-5" />
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Section 1: Saldo Atual */}
                <Card>
                    <CardHeader className="flex-col items-start gap-3 sm:flex-row sm:items-center">
                        <div>
                            <CardTitle>Posição Atual de Estoque</CardTitle>
                            <CardDescription>
                                Saldos atualizados atomicamente a cada venda, compra ou ajuste manual.
                            </CardDescription>
                        </div>
                        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                            {(
                                [
                                    { key: 'all', label: 'Todos' },
                                    { key: 'low', label: 'Estoque Baixo' },
                                    { key: 'zero', label: 'Zerados' },
                                ] as const
                            ).map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => selectStockFilter(tab.key)}
                                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                                        stockFilter === tab.key
                                            ? 'bg-white text-slate-900 shadow-xs'
                                            : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </CardHeader>

                    <CardContent className="border-b border-slate-100 p-4">
                        <form onSubmit={handleProductFilterSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
                            <div className="md:col-span-5">
                                <Input
                                    name="search"
                                    placeholder="Buscar produto por nome, SKU ou código de barras..."
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    name="category_id"
                                    value={categoryId}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setCategoryId(val);
                                        visitWithFilters({ category_id: val ? Number(val) : undefined });
                                    }}
                                    placeholder="Todas as categorias"
                                    options={categories.map((cat) => ({
                                        value: String(cat.id),
                                        label: cat.name,
                                    }))}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    name="status"
                                    value={status}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setStatus(val);
                                        visitWithFilters({ status: val !== 'active' ? val : undefined });
                                    }}
                                    options={[
                                        { value: 'active', label: 'Ativos' },
                                        { value: 'inactive', label: 'Inativos' },
                                        { value: 'all', label: 'Todos status' },
                                    ]}
                                />
                            </div>
                            <div className="flex items-center gap-1.5 md:col-span-2">
                                <Button type="submit" variant="secondary" className="flex-1">
                                    Filtrar
                                </Button>
                                {hasProductFilters && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={clearProductFilters}
                                        title="Limpar filtros de saldo"
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                        </form>
                    </CardContent>

                    {products.data.length === 0 ? (
                        <EmptyState
                            icon={<Boxes className="h-6 w-6" />}
                            title="Nenhum item encontrado com os filtros atuais"
                            description="Ajuste os filtros acima para visualizar outros produtos do estoque."
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Produto</TableHeaderCell>
                                        <TableHeaderCell>Categoria</TableHeaderCell>
                                        <TableHeaderCell numeric>Saldo Atual</TableHeaderCell>
                                        <TableHeaderCell numeric>Mínimo</TableHeaderCell>
                                        <TableHeaderCell numeric>Custo Unit.</TableHeaderCell>
                                        <TableHeaderCell numeric>Valor Estoque</TableHeaderCell>
                                        <TableHeaderCell>Situação</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {products.data.map((product) => (
                                        <TableRow key={product.id}>
                                            <TableCell>
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-slate-900">{product.name}</span>
                                                    {!product.active && <Badge tone="slate">Inativo</Badge>}
                                                </div>
                                                <p className="mt-0.5 font-mono text-xs text-slate-500">
                                                    {product.sku}
                                                    {product.barcode ? ` • ${product.barcode}` : ''}
                                                </p>
                                            </TableCell>
                                            <TableCell className="text-slate-600">
                                                {product.category?.name ?? '—'}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={`font-bold ${
                                                    product.stock_milli <= 0
                                                        ? 'text-rose-700'
                                                        : product.min_stock_milli > 0 &&
                                                            product.stock_milli <= product.min_stock_milli
                                                          ? 'text-amber-700'
                                                          : 'text-slate-900'
                                                }`}
                                            >
                                                {formatQty(product.stock_milli, product.unit)}
                                            </TableCell>
                                            <TableCell numeric className="text-slate-500">
                                                {formatQty(product.min_stock_milli, product.unit)}
                                            </TableCell>
                                            <TableCell numeric className="text-slate-600">
                                                {formatBRL(product.cost_price_cents)}
                                            </TableCell>
                                            <TableCell numeric className="font-medium text-slate-900">
                                                {formatBRL(product.stock_value_cents)}
                                            </TableCell>
                                            <TableCell>
                                                <StockAlertBadge
                                                    stockMilli={product.stock_milli}
                                                    minStockMilli={product.min_stock_milli}
                                                />
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="inline-flex items-center justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => filterHistoryByProduct(product.id)}
                                                        title="Filtrar histórico por este produto"
                                                    >
                                                        <History className="h-3.5 w-3.5" />
                                                        Histórico
                                                    </Button>
                                                    {can_manage && product.active && (
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() => openMovementModal(product.id)}
                                                        >
                                                            <ArrowLeftRight className="h-3.5 w-3.5" />
                                                            Movimentar
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={products} />
                        </>
                    )}
                </Card>

                {/* Section 2: Histórico de Movimentações (Ledger) */}
                <div id="stock-ledger-section">
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Histórico de Movimentações (Ledger)</CardTitle>
                                <CardDescription>
                                    Registro append-only com saldo anterior, variação exata, saldo resultante e
                                    responsável.
                                </CardDescription>
                            </div>
                        </CardHeader>

                        <CardContent className="border-b border-slate-100 p-4">
                            <form
                                onSubmit={handleMovementFilterSubmit}
                                className="grid grid-cols-1 gap-3 md:grid-cols-12"
                            >
                                <div className="md:col-span-4">
                                    <Select
                                        name="movement_product_id"
                                        value={movProductId}
                                        onChange={(event) => {
                                            const val = event.target.value;
                                            setMovProductId(val);
                                            visitWithFilters({
                                                movement_product_id: val ? Number(val) : undefined,
                                            });
                                        }}
                                        placeholder="Todos os produtos"
                                        options={all_products.map((p) => ({
                                            value: String(p.id),
                                            label: `${p.name} (${p.sku})`,
                                        }))}
                                    />
                                </div>
                                <div className="md:col-span-3">
                                    <Select
                                        name="movement_type"
                                        value={movType}
                                        onChange={(event) => {
                                            const val = event.target.value;
                                            setMovType(val);
                                            visitWithFilters({ movement_type: val || undefined });
                                        }}
                                        options={MOVEMENT_TYPE_OPTIONS}
                                    />
                                </div>
                                <div className="md:col-span-3">
                                    <Input
                                        name="movement_search"
                                        placeholder="Buscar documento ou motivo..."
                                        value={movSearch}
                                        onChange={(event) => setMovSearch(event.target.value)}
                                        prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                    />
                                </div>
                                <div className="flex items-center gap-1.5 md:col-span-2">
                                    <Button type="submit" variant="secondary" className="flex-1">
                                        Filtrar
                                    </Button>
                                    {hasMovementFilters && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={clearMovementFilters}
                                            title="Limpar filtros do histórico"
                                        >
                                            <X className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                            </form>
                        </CardContent>

                        {movements.data.length === 0 ? (
                            <EmptyState
                                icon={<History className="h-6 w-6" />}
                                title="Nenhuma movimentação registrada"
                                description={
                                    hasMovementFilters
                                        ? 'Nenhuma movimentação encontrada para os filtros selecionados.'
                                        : 'Entradas, saídas, ajustes, vendas e compras aparecerão aqui com trilha completa.'
                                }
                            />
                        ) : (
                            <>
                                <Table>
                                    <TableHead>
                                        <TableRow>
                                            <TableHeaderCell>Data / Hora</TableHeaderCell>
                                            <TableHeaderCell>Produto</TableHeaderCell>
                                            <TableHeaderCell>Tipo</TableHeaderCell>
                                            <TableHeaderCell numeric>Anterior</TableHeaderCell>
                                            <TableHeaderCell numeric>Variação</TableHeaderCell>
                                            <TableHeaderCell numeric>Saldo Após</TableHeaderCell>
                                            <TableHeaderCell numeric>Custo Unit.</TableHeaderCell>
                                            <TableHeaderCell>Responsável</TableHeaderCell>
                                            <TableHeaderCell>Documento / Motivo</TableHeaderCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {movements.data.map((movement) => {
                                            const unit = movement.product?.unit;
                                            const isPositive = movement.quantity_delta_milli > 0;
                                            return (
                                                <TableRow key={movement.id}>
                                                    <TableCell className="whitespace-nowrap text-xs text-slate-600 tabular-nums">
                                                        {formatDateTimeBR(movement.created_at, company.timezone)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <p className="font-medium text-slate-900">
                                                            {movement.product?.name ?? `#${movement.product_id}`}
                                                        </p>
                                                        {movement.product?.sku && (
                                                            <p className="font-mono text-[11px] text-slate-500">
                                                                {movement.product.sku}
                                                            </p>
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <MovementTypeBadge type={movement.movement_type} />
                                                    </TableCell>
                                                    <TableCell numeric className="text-slate-500">
                                                        {formatQty(movement.balance_before_milli, unit)}
                                                    </TableCell>
                                                    <TableCell
                                                        numeric
                                                        className={`font-bold ${
                                                            isPositive ? 'text-emerald-700' : 'text-rose-700'
                                                        }`}
                                                    >
                                                        {isPositive ? '+' : ''}
                                                        {formatQty(movement.quantity_delta_milli, unit)}
                                                    </TableCell>
                                                    <TableCell numeric className="font-semibold text-slate-900">
                                                        {formatQty(movement.balance_after_milli, unit)}
                                                    </TableCell>
                                                    <TableCell numeric className="text-slate-600">
                                                        {formatBRL(movement.unit_cost_cents)}
                                                    </TableCell>
                                                    <TableCell className="whitespace-nowrap text-xs text-slate-700">
                                                        {movement.user?.name ?? `Usuário #${movement.user_id}`}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {movement.document_number && (
                                                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                                                                    {movement.document_number}
                                                                </span>
                                                            )}
                                                            {movement.reference_type && (
                                                                <span className="text-[11px] text-slate-400">
                                                                    {movement.reference_type}
                                                                    {movement.reference_id
                                                                        ? ` #${movement.reference_id}`
                                                                        : ''}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="mt-0.5 text-xs text-slate-700">
                                                            {movement.reason}
                                                        </p>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                                <Pagination paginated={movements} />
                            </>
                        )}
                    </Card>
                </div>
            </div>

            {can_manage && (
                <StockMovementModal
                    open={modalOpen}
                    onClose={() => setModalOpen(false)}
                    products={all_products}
                    initialProductId={modalProductId}
                    allowNegativeStock={company.allow_negative_stock}
                />
            )}
        </AppLayout>
    );
}
