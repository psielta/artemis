import { router, useForm } from '@inertiajs/react';
import { FolderTree, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ActiveBadge } from '@/components/catalog/StatusBadge';
import {
    Button,
    Card,
    CardContent,
    ConfirmDialog,
    EmptyState,
    Input,
    Modal,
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
import type { Category, Paginated } from '@/types/erp';

interface CategoryFilters {
    search?: string | null;
    status?: string | null;
}

interface CategoriesIndexProps {
    categories: Paginated<Category>;
    filters: CategoryFilters;
    can_manage: boolean;
}

interface CategoryFormData {
    name: string;
    description: string;
    active: boolean;
}

export default function CategoriesIndex({ categories, filters, can_manage }: CategoriesIndexProps) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [status, setStatus] = useState(filters.status ?? 'all');

    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<Category | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
    const [deleting, setDeleting] = useState(false);

    const form = useForm<CategoryFormData>({
        name: '',
        description: '',
        active: true,
    });

    function applyFilters(nextSearch = search, nextStatus = status) {
        router.get(
            '/categorias',
            {
                search: nextSearch.trim() || undefined,
                status: nextStatus !== 'all' ? nextStatus : undefined,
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
        setStatus('all');
        router.get('/categorias', {}, { preserveState: true, replace: true });
    }

    function openCreate() {
        setEditing(null);
        form.clearErrors();
        form.setData({ name: '', description: '', active: true });
        setModalOpen(true);
    }

    function openEdit(category: Category) {
        setEditing(category);
        form.clearErrors();
        form.setData({
            name: category.name,
            description: category.description ?? '',
            active: category.active,
        });
        setModalOpen(true);
    }

    function handleSave(event: FormEvent) {
        event.preventDefault();
        if (editing) {
            form.put(`/categorias/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setModalOpen(false),
            });
        } else {
            form.post('/categorias', {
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
        router.delete(`/categorias/${deleteTarget.id}`, {
            preserveScroll: true,
            onFinish: () => {
                setDeleting(false);
                setDeleteTarget(null);
            },
        });
    }

    const hasActiveFilters = Boolean(filters.search || (filters.status && filters.status !== 'all'));

    return (
        <AppLayout
            title="Categorias"
            subtitle="Organize os produtos do catálogo em departamentos e grupos"
            actions={
                can_manage ? (
                    <Button onClick={openCreate}>
                        <Plus className="h-4 w-4" />
                        Nova Categoria
                    </Button>
                ) : undefined
            }
        >
            <div className="space-y-4">
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                            <div className="sm:col-span-6">
                                <Input
                                    name="search"
                                    placeholder="Buscar por nome, slug ou descrição..."
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                />
                            </div>
                            <div className="sm:col-span-3">
                                <Select
                                    name="status"
                                    value={status}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setStatus(val);
                                        applyFilters(search, val);
                                    }}
                                    options={[
                                        { value: 'all', label: 'Todos os status' },
                                        { value: 'active', label: 'Somente ativas' },
                                        { value: 'inactive', label: 'Somente inativas' },
                                    ]}
                                />
                            </div>
                            <div className="flex items-center gap-2 sm:col-span-3">
                                <Button type="submit" variant="secondary" className="flex-1">
                                    Filtrar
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
                    {categories.data.length === 0 ? (
                        <EmptyState
                            icon={<FolderTree className="h-6 w-6" />}
                            title="Nenhuma categoria encontrada"
                            description={
                                hasActiveFilters
                                    ? 'Tente ajustar os filtros de busca para localizar outras categorias.'
                                    : 'Cadastre a primeira categoria para classificar seus produtos.'
                            }
                            action={
                                can_manage && !hasActiveFilters ? (
                                    <Button onClick={openCreate}>
                                        <Plus className="h-4 w-4" />
                                        Nova Categoria
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Categoria</TableHeaderCell>
                                        <TableHeaderCell>Slug</TableHeaderCell>
                                        <TableHeaderCell numeric>Produtos</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        {can_manage && <TableHeaderCell numeric>Ações</TableHeaderCell>}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {categories.data.map((category) => (
                                        <TableRow key={category.id}>
                                            <TableCell>
                                                <p className="font-semibold text-slate-900">{category.name}</p>
                                                {category.description && (
                                                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                                                        {category.description}
                                                    </p>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                                                    {category.slug}
                                                </span>
                                            </TableCell>
                                            <TableCell numeric className="font-medium text-slate-900">
                                                {category.products_count ?? 0}
                                            </TableCell>
                                            <TableCell>
                                                <ActiveBadge active={category.active} />
                                            </TableCell>
                                            {can_manage && (
                                                <TableCell numeric>
                                                    <div className="inline-flex items-center justify-end gap-1">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => openEdit(category)}
                                                            title="Editar categoria"
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                            Editar
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setDeleteTarget(category)}
                                                            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                            title={
                                                                (category.products_count ?? 0) > 0
                                                                    ? 'Inativar categoria'
                                                                    : 'Excluir categoria'
                                                            }
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                            {(category.products_count ?? 0) > 0
                                                                ? 'Inativar'
                                                                : 'Excluir'}
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            )}
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={categories} />
                        </>
                    )}
                </Card>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar Categoria' : 'Nova Categoria'}
                description="O slug identificador é gerado automaticamente de forma única."
                footer={
                    <>
                        <Button variant="outline" onClick={() => setModalOpen(false)} disabled={form.processing}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="category-form" loading={form.processing}>
                            {editing ? 'Salvar Alterações' : 'Criar Categoria'}
                        </Button>
                    </>
                }
            >
                <form id="category-form" onSubmit={handleSave} className="space-y-4">
                    <Input
                        label="Nome da Categoria"
                        name="name"
                        required
                        placeholder="Ex: Bebidas, Padaria & Frios, Limpeza..."
                        value={form.data.name}
                        onChange={(event) => form.setData('name', event.target.value)}
                        error={form.errors.name}
                    />
                    <div className="space-y-1.5">
                        <label htmlFor="category-description" className="block text-sm font-medium text-slate-700">
                            Descrição
                        </label>
                        <textarea
                            id="category-description"
                            name="description"
                            rows={3}
                            placeholder="Descrição opcional da categoria..."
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
                            <span>Categoria ativa no catálogo</span>
                        </label>
                    )}
                </form>
            </Modal>

            <ConfirmDialog
                open={deleteTarget !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                loading={deleting}
                title={(deleteTarget?.products_count ?? 0) > 0 ? 'Inativar categoria?' : 'Excluir categoria?'}
                description={
                    (deleteTarget?.products_count ?? 0) > 0
                        ? `A categoria "${deleteTarget?.name}" possui ${deleteTarget?.products_count} produto(s) vinculado(s) e será inativada para preservar o histórico.`
                        : `Tem certeza que deseja excluir permanentemente a categoria "${deleteTarget?.name}"?`
                }
                confirmLabel={(deleteTarget?.products_count ?? 0) > 0 ? 'Inativar' : 'Excluir'}
            />
        </AppLayout>
    );
}
