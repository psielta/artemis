import { Link, router, useForm } from '@inertiajs/react';
import { Barcode, History, Package, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ActiveBadge, calculateMarginBps, StockAlertBadge, unitLabel } from '@/components/catalog/StatusBadge';
import {
    Badge,
    Button,
    Card,
    CardContent,
    ConfirmDialog,
    EmptyState,
    Input,
    Modal,
    MoneyInput,
    Pagination,
    QtyInput,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBps, formatBRL, formatQty } from '@/lib/format';
import type { Category, Paginated, Product, Unit } from '@/types/erp';

interface ProductRow extends Product {
    margin_bps: number;
}

interface ProductFilters {
    search?: string | null;
    category_id?: number | null;
    status?: string | null;
    stock_alert?: string | null;
}

interface ProductsIndexProps {
    products: Paginated<ProductRow>;
    categories: Category[];
    filters: ProductFilters;
    can_manage: boolean;
}

interface ProductFormData {
    category_id: number | null;
    sku: string;
    barcode: string;
    name: string;
    description: string;
    unit: Unit;
    cost_price_cents: number;
    sale_price_cents: number;
    min_stock_milli: number;
    initial_stock_milli: number;
    image_url: string;
    active: boolean;
}

const UNIT_OPTIONS: { value: Unit; label: string }[] = [
    { value: 'UN', label: unitLabel('UN') },
    { value: 'KG', label: unitLabel('KG') },
    { value: 'CX', label: unitLabel('CX') },
    { value: 'LT', label: unitLabel('LT') },
];

export default function ProductsIndex({ products, categories, filters, can_manage }: ProductsIndexProps) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [categoryId, setCategoryId] = useState(filters.category_id ? String(filters.category_id) : '');
    const [status, setStatus] = useState(filters.status ?? 'all');
    const [stockAlert, setStockAlert] = useState(filters.stock_alert ?? 'all');

    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProductRow | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null);
    const [deleting, setDeleting] = useState(false);

    const form = useForm<ProductFormData>({
        category_id: null,
        sku: '',
        barcode: '',
        name: '',
        description: '',
        unit: 'UN',
        cost_price_cents: 0,
        sale_price_cents: 0,
        min_stock_milli: 0,
        initial_stock_milli: 0,
        image_url: '',
        active: true,
    });

    function applyFilters(nextSearch = search, nextCategory = categoryId, nextStatus = status, nextAlert = stockAlert) {
        router.get(
            '/produtos',
            {
                search: nextSearch.trim() || undefined,
                category_id: nextCategory ? Number(nextCategory) : undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
                stock_alert: nextAlert !== 'all' ? nextAlert : undefined,
            },
            { preserveState: true, preserveScroll: true, replace: true },
        );
    }

    function handleFilterSubmit(event: FormEvent) {
        event.preventDefault();
        applyFilters();
    }

    function clearFilters() {
        setSearch('');
        setCategoryId('');
        setStatus('all');
        setStockAlert('all');
        router.get('/produtos', {}, { preserveState: true, replace: true });
    }

    function openCreate() {
        setEditing(null);
        form.clearErrors();
        form.setData({
            category_id: null,
            sku: '',
            barcode: '',
            name: '',
            description: '',
            unit: 'UN',
            cost_price_cents: 0,
            sale_price_cents: 0,
            min_stock_milli: 0,
            initial_stock_milli: 0,
            image_url: '',
            active: true,
        });
        setModalOpen(true);
    }

    function openEdit(product: ProductRow) {
        setEditing(product);
        form.clearErrors();
        form.setData({
            category_id: product.category_id,
            sku: product.sku,
            barcode: product.barcode ?? '',
            name: product.name,
            description: product.description ?? '',
            unit: product.unit,
            cost_price_cents: product.cost_price_cents,
            sale_price_cents: product.sale_price_cents,
            min_stock_milli: product.min_stock_milli,
            initial_stock_milli: 0,
            image_url: product.image_url ?? '',
            active: product.active,
        });
        setModalOpen(true);
    }

    function handleSave(event: FormEvent) {
        event.preventDefault();
        if (editing) {
            form.transform(({ initial_stock_milli: _ignored, ...rest }) => ({
                ...rest,
                barcode: rest.barcode.trim() || null,
                description: rest.description.trim() || null,
                image_url: rest.image_url.trim() || null,
            }));
            form.put(`/produtos/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setModalOpen(false),
            });
        } else {
            form.transform((data) => ({
                ...data,
                barcode: data.barcode.trim() || null,
                description: data.description.trim() || null,
                image_url: data.image_url.trim() || null,
                initial_stock_milli: data.initial_stock_milli > 0 ? data.initial_stock_milli : null,
            }));
            form.post('/produtos', {
                preserveScroll: true,
                onSuccess: () => setModalOpen(false),
            });
        }
    }

    function handleConfirmDelete() {
        if (!deleteTarget) {
            return;
        }
        setDeleting(true);
        router.delete(`/produtos/${deleteTarget.id}`, {
            preserveScroll: true,
            onFinish: () => {
                setDeleting(false);
                setDeleteTarget(null);
            },
        });
    }

    const previewMarginBps = calculateMarginBps(form.data.cost_price_cents, form.data.sale_price_cents);
    const previewProfitCents = form.data.sale_price_cents - form.data.cost_price_cents;
    const hasActiveFilters = Boolean(
        filters.search ||
        filters.category_id ||
        (filters.status && filters.status !== 'all') ||
        (filters.stock_alert && filters.stock_alert !== 'all'),
    );

    return (
        <AppLayout
            title="Produtos"
            subtitle="Catálogo completo com preços, margens, códigos de barras e saldos"
            actions={
                can_manage ? (
                    <Button onClick={openCreate}>
                        <Plus className="h-4 w-4" />
                        Novo Produto
                    </Button>
                ) : undefined
            }
        >
            <div className="space-y-4">
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
                            <div className="md:col-span-4">
                                <Input
                                    name="search"
                                    placeholder="Buscar por nome, SKU ou EAN..."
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
                                        applyFilters(search, val, status, stockAlert);
                                    }}
                                    placeholder="Todas as categorias"
                                    options={categories.map((cat) => ({
                                        value: String(cat.id),
                                        label: cat.active ? cat.name : `${cat.name} (Inativa)`,
                                    }))}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    name="stock_alert"
                                    value={stockAlert}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setStockAlert(val);
                                        applyFilters(search, categoryId, status, val);
                                    }}
                                    options={[
                                        { value: 'all', label: 'Todo estoque' },
                                        { value: 'low', label: 'Estoque baixo' },
                                        { value: 'zero', label: 'Zerados' },
                                    ]}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    name="status"
                                    value={status}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setStatus(val);
                                        applyFilters(search, categoryId, val, stockAlert);
                                    }}
                                    options={[
                                        { value: 'all', label: 'Todos status' },
                                        { value: 'active', label: 'Ativos' },
                                        { value: 'inactive', label: 'Inativos' },
                                    ]}
                                />
                            </div>
                            <div className="flex items-center gap-1.5 md:col-span-1">
                                <Button type="submit" variant="secondary" className="w-full" title="Filtrar">
                                    <Search className="h-4 w-4" />
                                </Button>
                                {hasActiveFilters && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={clearFilters}
                                        title="Limpar filtros"
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                )}
                            </div>
                        </form>
                    </CardContent>
                </Card>

                <Card>
                    {products.data.length === 0 ? (
                        <EmptyState
                            icon={<Package className="h-6 w-6" />}
                            title="Nenhum produto encontrado"
                            description={
                                hasActiveFilters
                                    ? 'Nenhum produto corresponde aos filtros selecionados.'
                                    : 'Cadastre produtos com SKU, código de barras e preços para começar a vender.'
                            }
                            action={
                                can_manage && !hasActiveFilters ? (
                                    <Button onClick={openCreate}>
                                        <Plus className="h-4 w-4" />
                                        Novo Produto
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Produto / Códigos</TableHeaderCell>
                                        <TableHeaderCell>Categoria</TableHeaderCell>
                                        <TableHeaderCell numeric>Custo</TableHeaderCell>
                                        <TableHeaderCell numeric>Venda</TableHeaderCell>
                                        <TableHeaderCell numeric>Margem</TableHeaderCell>
                                        <TableHeaderCell numeric>Estoque</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {products.data.map((product) => (
                                        <TableRow key={product.id}>
                                            <TableCell>
                                                <p className="font-semibold text-slate-900">{product.name}</p>
                                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                                                        {product.sku}
                                                    </span>
                                                    {product.barcode && (
                                                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                                                            <Barcode className="h-3 w-3" />
                                                            {product.barcode}
                                                        </span>
                                                    )}
                                                    <Badge tone="slate">{product.unit}</Badge>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                {product.category ? (
                                                    <span className="text-sm text-slate-700">
                                                        {product.category.name}
                                                    </span>
                                                ) : (
                                                    <span className="text-xs text-slate-400">Sem categoria</span>
                                                )}
                                            </TableCell>
                                            <TableCell numeric className="text-slate-600">
                                                {formatBRL(product.cost_price_cents)}
                                            </TableCell>
                                            <TableCell numeric className="font-semibold text-slate-900">
                                                {formatBRL(product.sale_price_cents)}
                                            </TableCell>
                                            <TableCell numeric>
                                                <Badge
                                                    tone={
                                                        product.margin_bps >= 2500
                                                            ? 'emerald'
                                                            : product.margin_bps > 0
                                                              ? 'amber'
                                                              : 'rose'
                                                    }
                                                    className="tabular-nums"
                                                >
                                                    {formatBps(product.margin_bps)}
                                                </Badge>
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="flex flex-col items-end gap-1">
                                                    <span className="font-semibold text-slate-900 tabular-nums">
                                                        {formatQty(product.stock_milli, product.unit)}
                                                    </span>
                                                    <StockAlertBadge
                                                        stockMilli={product.stock_milli}
                                                        minStockMilli={product.min_stock_milli}
                                                    />
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <ActiveBadge active={product.active} />
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="inline-flex items-center justify-end gap-1">
                                                    <Link
                                                        href={`/estoque?movement_product_id=${product.id}`}
                                                        className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                                        title="Ver histórico de estoque"
                                                    >
                                                        <History className="h-3.5 w-3.5" />
                                                        Ledger
                                                    </Link>
                                                    {can_manage && (
                                                        <>
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => openEdit(product)}
                                                                title="Editar produto"
                                                            >
                                                                <Pencil className="h-3.5 w-3.5" />
                                                                Editar
                                                            </Button>
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                onClick={() => setDeleteTarget(product)}
                                                                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                                title="Inativar ou excluir produto"
                                                            >
                                                                <Trash2 className="h-3.5 w-3.5" />
                                                            </Button>
                                                        </>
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
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar Produto' : 'Novo Produto'}
                description={
                    editing
                        ? 'Para alterar o saldo de estoque, utilize uma movimentação na tela de Estoque.'
                        : 'Todos os preços são armazenados em centavos exatos e quantidades em mili-unidades.'
                }
                size="xl"
                footer={
                    <>
                        <Button variant="outline" onClick={() => setModalOpen(false)} disabled={form.processing}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="product-form" loading={form.processing}>
                            {editing ? 'Salvar Alterações' : 'Cadastrar Produto'}
                        </Button>
                    </>
                }
            >
                <form id="product-form" onSubmit={handleSave} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                        <div className="sm:col-span-8">
                            <Input
                                label="Nome do Produto"
                                name="name"
                                required
                                placeholder="Ex: Refrigerante Cola 2L"
                                value={form.data.name}
                                onChange={(event) => form.setData('name', event.target.value)}
                                error={form.errors.name}
                            />
                        </div>
                        <div className="sm:col-span-4">
                            <Select
                                label="Categoria"
                                name="category_id"
                                value={form.data.category_id ? String(form.data.category_id) : ''}
                                onChange={(event) =>
                                    form.setData('category_id', event.target.value ? Number(event.target.value) : null)
                                }
                                placeholder="Sem categoria"
                                error={form.errors.category_id}
                                options={categories.map((cat) => ({
                                    value: String(cat.id),
                                    label: cat.active ? cat.name : `${cat.name} (Inativa)`,
                                }))}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Input
                            label="SKU"
                            name="sku"
                            required
                            placeholder="Ex: BEB-001"
                            className="uppercase"
                            value={form.data.sku}
                            onChange={(event) => form.setData('sku', event.target.value)}
                            error={form.errors.sku}
                        />
                        <Input
                            label="Código de Barras (EAN)"
                            name="barcode"
                            placeholder="Ex: 7894900011517"
                            value={form.data.barcode}
                            onChange={(event) => form.setData('barcode', event.target.value)}
                            error={form.errors.barcode}
                        />
                        <Select
                            label="Unidade de Medida"
                            name="unit"
                            required
                            value={form.data.unit}
                            onChange={(event) => form.setData('unit', event.target.value as Unit)}
                            error={form.errors.unit}
                            options={UNIT_OPTIONS}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <MoneyInput
                            label="Preço de Custo"
                            name="cost_price_cents"
                            required
                            valueCents={form.data.cost_price_cents}
                            onChangeCents={(cents) => form.setData('cost_price_cents', cents)}
                            error={form.errors.cost_price_cents}
                        />
                        <MoneyInput
                            label="Preço de Venda"
                            name="sale_price_cents"
                            required
                            valueCents={form.data.sale_price_cents}
                            onChangeCents={(cents) => form.setData('sale_price_cents', cents)}
                            error={form.errors.sale_price_cents}
                        />
                        <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2">
                            <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                                Margem Bruta Calculada
                            </span>
                            <div className="mt-1 flex items-baseline justify-between gap-2">
                                <span
                                    className={`text-base font-bold tabular-nums ${
                                        previewMarginBps >= 2500
                                            ? 'text-emerald-700'
                                            : previewMarginBps > 0
                                              ? 'text-amber-700'
                                              : 'text-rose-700'
                                    }`}
                                >
                                    {formatBps(previewMarginBps)}
                                </span>
                                <span className="text-xs text-slate-500 tabular-nums">
                                    Lucro: {formatBRL(previewProfitCents)}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <QtyInput
                            label="Estoque Mínimo (Alerta)"
                            name="min_stock_milli"
                            unit={form.data.unit}
                            valueMilli={form.data.min_stock_milli}
                            onChangeMilli={(milli) => form.setData('min_stock_milli', milli)}
                            error={form.errors.min_stock_milli}
                            hint="Dispara alerta de estoque baixo quando o saldo atingir este limite."
                        />
                        {!editing ? (
                            <QtyInput
                                label="Estoque Inicial (Opcional)"
                                name="initial_stock_milli"
                                unit={form.data.unit}
                                valueMilli={form.data.initial_stock_milli}
                                onChangeMilli={(milli) => form.setData('initial_stock_milli', milli)}
                                error={form.errors.initial_stock_milli}
                                hint="Se maior que zero, gera entrada inicial no ledger de estoque."
                            />
                        ) : (
                            <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2">
                                <span className="text-xs font-medium text-slate-500">Saldo Atual em Estoque</span>
                                <span className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                                    {formatQty(editing.stock_milli, editing.unit)}
                                </span>
                            </div>
                        )}
                    </div>

                    <Input
                        label="URL da Imagem (Opcional)"
                        name="image_url"
                        placeholder="https://..."
                        value={form.data.image_url}
                        onChange={(event) => form.setData('image_url', event.target.value)}
                        error={form.errors.image_url}
                    />

                    <div className="space-y-1.5">
                        <label htmlFor="product-description" className="block text-sm font-medium text-slate-700">
                            Descrição
                        </label>
                        <textarea
                            id="product-description"
                            name="description"
                            rows={2}
                            placeholder="Informações adicionais sobre o produto..."
                            value={form.data.description}
                            onChange={(event) => form.setData('description', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-artemis-600 focus:outline-none focus:ring-2 focus:ring-artemis-100"
                        />
                        {form.errors.description && (
                            <p className="text-xs font-medium text-rose-600">{form.errors.description}</p>
                        )}
                    </div>

                    {editing && (
                        <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                            <input
                                type="checkbox"
                                checked={form.data.active}
                                onChange={(event) => form.setData('active', event.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                            />
                            <span>Produto ativo (disponível para vendas no PDV e compras)</span>
                        </label>
                    )}
                </form>
            </Modal>

            <ConfirmDialog
                open={deleteTarget !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                loading={deleting}
                title="Remover ou inativar produto?"
                description={`O produto "${deleteTarget?.name}" será excluído permanentemente apenas se não possuir movimentações, vendas ou compras vinculadas. Caso possua histórico, será inativado com segurança.`}
                confirmLabel="Confirmar"
            />
        </AppLayout>
    );
}
