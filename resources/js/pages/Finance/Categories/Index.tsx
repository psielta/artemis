import { router, useForm } from '@inertiajs/react';
import { Filter, Lock, Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DreGroupBadge, FinancialKindBadge, dreGroupLabel } from '@/components/finance/StatusBadge';
import {
    Badge,
    Button,
    Card,
    CardContent,
    ConfirmDialog,
    EmptyState,
    Input,
    Modal,
    Select,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import type { DreGroup, FinancialCategory, FinancialKind } from '@/types/erp';

interface FinancialCategoryRow extends FinancialCategory {
    entries_count: number;
}

interface CategoryFilters {
    kind?: string | null;
    dre_group?: string | null;
    active?: string | null;
    search?: string | null;
}

interface FinanceCategoriesIndexProps {
    categories: FinancialCategoryRow[];
    filters: CategoryFilters;
}

const DRE_GROUPS_BY_KIND: Record<FinancialKind, DreGroup[]> = {
    receita: ['outras_receitas', 'receita_vendas'],
    despesa: ['despesa_operacional', 'cmv_estoque', 'estorno'],
};

const ALL_DRE_GROUPS: DreGroup[] = [
    'receita_vendas',
    'estorno',
    'outras_receitas',
    'cmv_estoque',
    'despesa_operacional',
];

export default function FinanceCategoriesIndex({ categories, filters }: FinanceCategoriesIndexProps) {
    const [kindFilter, setKindFilter] = useState(filters.kind ?? 'all');
    const [groupFilter, setGroupFilter] = useState(filters.dre_group ?? 'all');
    const [activeFilter, setActiveFilter] = useState(filters.active ?? 'all');
    const [search, setSearch] = useState(filters.search ?? '');

    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<FinancialCategoryRow | null>(null);
    const [deleting, setDeleting] = useState<FinancialCategoryRow | null>(null);
    const [deletingBusy, setDeletingBusy] = useState(false);

    const form = useForm<{
        code: string;
        name: string;
        kind: FinancialKind;
        dre_group: DreGroup;
        active: boolean;
    }>({
        code: '',
        name: '',
        kind: 'despesa',
        dre_group: 'despesa_operacional',
        active: true,
    });

    function openCreate() {
        setEditing(null);
        form.clearErrors();
        form.setData({
            code: '',
            name: '',
            kind: 'despesa',
            dre_group: 'despesa_operacional',
            active: true,
        });
        setModalOpen(true);
    }

    function openEdit(category: FinancialCategoryRow) {
        setEditing(category);
        form.clearErrors();
        form.setData({
            code: category.code,
            name: category.name,
            kind: category.kind,
            dre_group: category.dre_group,
            active: category.active,
        });
        setModalOpen(true);
    }

    function handleKindChange(nextKind: FinancialKind) {
        const allowed = DRE_GROUPS_BY_KIND[nextKind];
        const nextGroup = allowed.includes(form.data.dre_group) ? form.data.dre_group : allowed[0];
        form.setData((prev) => ({
            ...prev,
            kind: nextKind,
            dre_group: nextGroup,
        }));
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        if (editing) {
            form.put(`/financeiro/categorias/${editing.id}`, {
                onSuccess: () => {
                    setModalOpen(false);
                    setEditing(null);
                },
            });
        } else {
            form.post('/financeiro/categorias', {
                onSuccess: () => setModalOpen(false),
            });
        }
    }

    function handleDeleteConfirm() {
        if (!deleting) {
            return;
        }
        setDeletingBusy(true);
        router.delete(`/financeiro/categorias/${deleting.id}`, {
            onFinish: () => {
                setDeletingBusy(false);
                setDeleting(null);
            },
        });
    }

    function applyFilters(event: FormEvent) {
        event.preventDefault();
        const params: Record<string, string> = {};
        if (kindFilter && kindFilter !== 'all') {
            params.kind = kindFilter;
        }
        if (groupFilter && groupFilter !== 'all') {
            params.dre_group = groupFilter;
        }
        if (activeFilter && activeFilter !== 'all') {
            params.active = activeFilter;
        }
        if (search.trim()) {
            params.search = search.trim();
        }
        router.get('/financeiro/categorias', params, { preserveState: true, replace: true });
    }

    function clearFilters() {
        setKindFilter('all');
        setGroupFilter('all');
        setActiveFilter('all');
        setSearch('');
        router.get('/financeiro/categorias', {}, { preserveState: true, replace: true });
    }

    const hasFilters = Boolean(
        (filters.kind && filters.kind !== 'all') ||
        (filters.dre_group && filters.dre_group !== 'all') ||
        (filters.active && filters.active !== 'all') ||
        filters.search,
    );

    const allowedGroups = DRE_GROUPS_BY_KIND[form.data.kind];

    return (
        <AppLayout
            title="Categorias Financeiras"
            subtitle="Plano de contas gerencial para classificação de receitas, despesas e composição do DRE"
            actions={
                <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    Nova Categoria
                </Button>
            }
        >
            <div className="space-y-6">
                {/* Filter Bar */}
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={applyFilters} className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                            <div className="md:col-span-3">
                                <Input
                                    label="Buscar"
                                    placeholder="Código ou nome..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    prefixAddon={<Search className="h-4 w-4" />}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    label="Tipo"
                                    value={kindFilter}
                                    onChange={(e) => setKindFilter(e.target.value)}
                                    options={[
                                        { value: 'all', label: 'Todos' },
                                        { value: 'receita', label: 'Receita' },
                                        { value: 'despesa', label: 'Despesa' },
                                    ]}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    label="Grupo DRE"
                                    value={groupFilter}
                                    onChange={(e) => setGroupFilter(e.target.value)}
                                    options={[
                                        { value: 'all', label: 'Todos os grupos' },
                                        ...ALL_DRE_GROUPS.map((g) => ({ value: g, label: dreGroupLabel(g) })),
                                    ]}
                                />
                            </div>
                            <div className="md:col-span-2">
                                <Select
                                    label="Situação"
                                    value={activeFilter}
                                    onChange={(e) => setActiveFilter(e.target.value)}
                                    options={[
                                        { value: 'all', label: 'Todas' },
                                        { value: 'active', label: 'Ativas' },
                                        { value: 'inactive', label: 'Inativas' },
                                    ]}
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
                    {categories.length === 0 ? (
                        <EmptyState
                            icon={<Tag className="h-6 w-6" />}
                            title="Nenhuma categoria financeira encontrada"
                            description="Crie categorias personalizadas para detalhar suas despesas e receitas no DRE."
                            action={
                                hasFilters ? (
                                    <Button variant="outline" onClick={clearFilters}>
                                        Limpar filtros
                                    </Button>
                                ) : (
                                    <Button onClick={openCreate}>
                                        <Plus className="h-4 w-4" />
                                        Nova Categoria
                                    </Button>
                                )
                            }
                        />
                    ) : (
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableHeaderCell>Código</TableHeaderCell>
                                    <TableHeaderCell>Nome</TableHeaderCell>
                                    <TableHeaderCell>Tipo</TableHeaderCell>
                                    <TableHeaderCell>Grupo DRE</TableHeaderCell>
                                    <TableHeaderCell numeric>Lançamentos</TableHeaderCell>
                                    <TableHeaderCell>Situação</TableHeaderCell>
                                    <TableHeaderCell numeric>Ações</TableHeaderCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {categories.map((cat) => (
                                    <TableRow key={cat.id}>
                                        <TableCell className="font-mono text-xs font-semibold text-slate-700">
                                            {cat.code}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-slate-900">{cat.name}</span>
                                                {cat.is_system && (
                                                    <Badge tone="slate" className="gap-1">
                                                        <Lock className="h-3 w-3" />
                                                        Sistema
                                                    </Badge>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <FinancialKindBadge kind={cat.kind} />
                                        </TableCell>
                                        <TableCell>
                                            <DreGroupBadge group={cat.dre_group} />
                                        </TableCell>
                                        <TableCell numeric>{cat.entries_count}</TableCell>
                                        <TableCell>
                                            {cat.active ? (
                                                <Badge tone="emerald">Ativa</Badge>
                                            ) : (
                                                <Badge tone="slate">Inativa</Badge>
                                            )}
                                        </TableCell>
                                        <TableCell numeric>
                                            <div className="inline-flex items-center justify-end gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => openEdit(cat)}
                                                    title="Editar categoria"
                                                >
                                                    <Pencil className="h-3.5 w-3.5" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    disabled={cat.is_system || cat.entries_count > 0}
                                                    onClick={() => setDeleting(cat)}
                                                    title={
                                                        cat.is_system
                                                            ? 'Categorias do sistema não podem ser excluídas'
                                                            : cat.entries_count > 0
                                                              ? 'Categoria em uso — inative-a em vez de excluir'
                                                              : 'Excluir categoria'
                                                    }
                                                >
                                                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Card>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => {
                    setModalOpen(false);
                    setEditing(null);
                }}
                title={editing ? 'Editar Categoria Financeira' : 'Nova Categoria Financeira'}
                description={
                    editing?.is_system
                        ? 'Esta é uma categoria do sistema. Código, tipo e grupo DRE são protegidos.'
                        : 'Defina o código, tipo e grupo de classificação no DRE.'
                }
                size="md"
                footer={
                    <>
                        <Button
                            variant="outline"
                            onClick={() => {
                                setModalOpen(false);
                                setEditing(null);
                            }}
                            disabled={form.processing}
                        >
                            Cancelar
                        </Button>
                        <Button type="submit" form="finance-category-form" loading={form.processing}>
                            {editing ? 'Salvar Alterações' : 'Criar Categoria'}
                        </Button>
                    </>
                }
            >
                <form id="finance-category-form" onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                            label="Código"
                            name="code"
                            required
                            maxLength={24}
                            placeholder="Ex: DESP-ALUGUEL"
                            disabled={editing?.is_system}
                            value={form.data.code}
                            onChange={(e) => form.setData('code', e.target.value.toUpperCase())}
                            error={form.errors.code}
                        />

                        <Select
                            label="Tipo"
                            name="kind"
                            required
                            disabled={editing?.is_system}
                            value={form.data.kind}
                            onChange={(e) => handleKindChange(e.target.value as FinancialKind)}
                            error={form.errors.kind}
                            options={[
                                { value: 'despesa', label: 'Despesa' },
                                { value: 'receita', label: 'Receita' },
                            ]}
                        />
                    </div>

                    <Input
                        label="Nome da Categoria"
                        name="name"
                        required
                        maxLength={100}
                        placeholder="Ex: Aluguel e Condomínio"
                        value={form.data.name}
                        onChange={(e) => form.setData('name', e.target.value)}
                        error={form.errors.name}
                    />

                    <Select
                        label="Grupo DRE"
                        name="dre_group"
                        required
                        disabled={editing?.is_system}
                        value={form.data.dre_group}
                        onChange={(e) => form.setData('dre_group', e.target.value as DreGroup)}
                        error={form.errors.dre_group}
                        hint="Categorias de 'CMV / Compra de Estoque' não entram em Despesas Operacionais no DRE."
                        options={allowedGroups.map((g) => ({
                            value: g,
                            label: dreGroupLabel(g),
                        }))}
                    />

                    <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            disabled={editing?.is_system}
                            checked={form.data.active}
                            onChange={(e) => form.setData('active', e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500 disabled:opacity-50"
                        />
                        <span>Categoria ativa para novos lançamentos</span>
                    </label>
                </form>
            </Modal>

            <ConfirmDialog
                open={Boolean(deleting)}
                onClose={() => setDeleting(null)}
                onConfirm={handleDeleteConfirm}
                title="Excluir Categoria Financeira"
                description={
                    deleting ? `Deseja realmente excluir a categoria "${deleting.name}" (${deleting.code})?` : ''
                }
                confirmLabel="Excluir"
                variant="danger"
                loading={deletingBusy}
            />
        </AppLayout>
    );
}
