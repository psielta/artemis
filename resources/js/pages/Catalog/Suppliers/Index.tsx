import { router, useForm } from '@inertiajs/react';
import { Pencil, Plus, Search, Trash2, Truck, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ActiveBadge } from '@/components/catalog/StatusBadge';
import {
    Badge,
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
import { formatDocument } from '@/lib/format';
import type { Paginated, Supplier } from '@/types/erp';

interface SupplierFilters {
    search?: string | null;
    status?: string | null;
}

interface SuppliersIndexProps {
    suppliers: Paginated<Supplier>;
    filters: SupplierFilters;
}

interface SupplierFormData {
    name: string;
    trade_name: string;
    cnpj: string;
    contact_name: string;
    phone: string;
    email: string;
    address: string;
    payment_terms_days: number;
    notes: string;
    active: boolean;
}

export default function SuppliersIndex({ suppliers, filters }: SuppliersIndexProps) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [status, setStatus] = useState(filters.status ?? 'all');

    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<Supplier | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);
    const [deleting, setDeleting] = useState(false);

    const form = useForm<SupplierFormData>({
        name: '',
        trade_name: '',
        cnpj: '',
        contact_name: '',
        phone: '',
        email: '',
        address: '',
        payment_terms_days: 30,
        notes: '',
        active: true,
    });

    function applyFilters(nextSearch = search, nextStatus = status) {
        router.get(
            '/fornecedores',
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
        router.get('/fornecedores', {}, { preserveState: true, replace: true });
    }

    function openCreate() {
        setEditing(null);
        form.clearErrors();
        form.setData({
            name: '',
            trade_name: '',
            cnpj: '',
            contact_name: '',
            phone: '',
            email: '',
            address: '',
            payment_terms_days: 30,
            notes: '',
            active: true,
        });
        setModalOpen(true);
    }

    function openEdit(supplier: Supplier) {
        setEditing(supplier);
        form.clearErrors();
        form.setData({
            name: supplier.name,
            trade_name: supplier.trade_name ?? '',
            cnpj: supplier.cnpj ? formatDocument(supplier.cnpj) : '',
            contact_name: supplier.contact_name ?? '',
            phone: supplier.phone ?? '',
            email: supplier.email ?? '',
            address: supplier.address ?? '',
            payment_terms_days: supplier.payment_terms_days,
            notes: supplier.notes ?? '',
            active: supplier.active,
        });
        setModalOpen(true);
    }

    function handleSave(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => ({
            ...data,
            trade_name: data.trade_name.trim() || null,
            cnpj: data.cnpj.trim() || null,
            contact_name: data.contact_name.trim() || null,
            phone: data.phone.trim() || null,
            email: data.email.trim() || null,
            address: data.address.trim() || null,
            notes: data.notes.trim() || null,
        }));

        if (editing) {
            form.put(`/fornecedores/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setModalOpen(false),
            });
        } else {
            form.post('/fornecedores', {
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
        router.delete(`/fornecedores/${deleteTarget.id}`, {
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
            title="Fornecedores"
            subtitle="Distribuidores e parceiros comerciais para pedidos de compra"
            actions={
                <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    Novo Fornecedor
                </Button>
            }
        >
            <div className="space-y-4">
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                            <div className="sm:col-span-6">
                                <Input
                                    name="search"
                                    placeholder="Buscar por razão social, nome fantasia, CNPJ ou contato..."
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
                                        { value: 'active', label: 'Somente ativos' },
                                        { value: 'inactive', label: 'Somente inativos' },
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
                    {suppliers.data.length === 0 ? (
                        <EmptyState
                            icon={<Truck className="h-6 w-6" />}
                            title="Nenhum fornecedor encontrado"
                            description={
                                hasActiveFilters
                                    ? 'Ajuste os filtros para encontrar outros fornecedores.'
                                    : 'Cadastre seus fornecedores para emitir pedidos de compra e controlar prazos de pagamento.'
                            }
                            action={
                                !hasActiveFilters ? (
                                    <Button onClick={openCreate}>
                                        <Plus className="h-4 w-4" />
                                        Novo Fornecedor
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Fornecedor</TableHeaderCell>
                                        <TableHeaderCell>CNPJ</TableHeaderCell>
                                        <TableHeaderCell>Contato</TableHeaderCell>
                                        <TableHeaderCell numeric>Prazo Padrão</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {suppliers.data.map((supplier) => (
                                        <TableRow key={supplier.id}>
                                            <TableCell>
                                                <p className="font-semibold text-slate-900">{supplier.name}</p>
                                                {supplier.trade_name && (
                                                    <p className="mt-0.5 text-xs text-slate-500">
                                                        Fantasia: {supplier.trade_name}
                                                    </p>
                                                )}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs text-slate-600">
                                                {formatDocument(supplier.cnpj)}
                                            </TableCell>
                                            <TableCell>
                                                <p className="text-sm text-slate-700">
                                                    {supplier.contact_name ?? supplier.phone ?? '—'}
                                                </p>
                                                {(supplier.phone || supplier.email) && (
                                                    <p className="text-xs text-slate-500">
                                                        {[supplier.phone, supplier.email].filter(Boolean).join(' • ')}
                                                    </p>
                                                )}
                                            </TableCell>
                                            <TableCell numeric>
                                                <Badge tone="blue" className="tabular-nums">
                                                    {supplier.payment_terms_days === 0
                                                        ? 'À vista'
                                                        : `${supplier.payment_terms_days} dias`}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                <ActiveBadge active={supplier.active} />
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="inline-flex items-center justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => openEdit(supplier)}
                                                        title="Editar fornecedor"
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                        Editar
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => setDeleteTarget(supplier)}
                                                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                        title="Excluir ou inativar fornecedor"
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={suppliers} />
                        </>
                    )}
                </Card>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar Fornecedor' : 'Novo Fornecedor'}
                description="O CNPJ é normalizado automaticamente (14 dígitos) e validado quanto à unicidade."
                size="lg"
                footer={
                    <>
                        <Button variant="outline" onClick={() => setModalOpen(false)} disabled={form.processing}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="supplier-form" loading={form.processing}>
                            {editing ? 'Salvar Alterações' : 'Cadastrar Fornecedor'}
                        </Button>
                    </>
                }
            >
                <form id="supplier-form" onSubmit={handleSave} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                            label="Razão Social"
                            name="name"
                            required
                            placeholder="Ex: Distribuidora Paulista de Bebidas Ltda"
                            value={form.data.name}
                            onChange={(event) => form.setData('name', event.target.value)}
                            error={form.errors.name}
                        />
                        <Input
                            label="Nome Fantasia"
                            name="trade_name"
                            placeholder="Ex: Paulista Bebidas"
                            value={form.data.trade_name}
                            onChange={(event) => form.setData('trade_name', event.target.value)}
                            error={form.errors.trade_name}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Input
                            label="CNPJ"
                            name="cnpj"
                            placeholder="00.000.000/0000-00"
                            value={form.data.cnpj}
                            onChange={(event) => form.setData('cnpj', event.target.value)}
                            error={form.errors.cnpj}
                        />
                        <Input
                            label="Pessoa de Contato"
                            name="contact_name"
                            placeholder="Ex: João Vendas"
                            value={form.data.contact_name}
                            onChange={(event) => form.setData('contact_name', event.target.value)}
                            error={form.errors.contact_name}
                        />
                        <Input
                            label="Prazo de Pagamento"
                            name="payment_terms_days"
                            type="number"
                            min={0}
                            max={365}
                            required
                            suffixAddon="dias"
                            className="tabular-nums text-right"
                            value={String(form.data.payment_terms_days)}
                            onChange={(event) =>
                                form.setData('payment_terms_days', Math.max(0, Number(event.target.value) || 0))
                            }
                            error={form.errors.payment_terms_days}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                            label="Telefone"
                            name="phone"
                            placeholder="(11) 3333-4444"
                            value={form.data.phone}
                            onChange={(event) => form.setData('phone', event.target.value)}
                            error={form.errors.phone}
                        />
                        <Input
                            label="E-mail"
                            name="email"
                            type="email"
                            placeholder="pedidos@fornecedor.com.br"
                            value={form.data.email}
                            onChange={(event) => form.setData('email', event.target.value)}
                            error={form.errors.email}
                        />
                    </div>

                    <Input
                        label="Endereço"
                        name="address"
                        placeholder="Logradouro, número, bairro, cidade/UF"
                        value={form.data.address}
                        onChange={(event) => form.setData('address', event.target.value)}
                        error={form.errors.address}
                    />

                    <div className="space-y-1.5">
                        <label htmlFor="supplier-notes" className="block text-sm font-medium text-slate-700">
                            Observações
                        </label>
                        <textarea
                            id="supplier-notes"
                            name="notes"
                            rows={2}
                            placeholder="Condições comerciais, dias de entrega, pedido mínimo..."
                            value={form.data.notes}
                            onChange={(event) => form.setData('notes', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-artemis-600 focus:outline-none focus:ring-2 focus:ring-artemis-100"
                        />
                        {form.errors.notes && <p className="text-xs font-medium text-rose-600">{form.errors.notes}</p>}
                    </div>

                    {editing && (
                        <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                            <input
                                type="checkbox"
                                checked={form.data.active}
                                onChange={(event) => form.setData('active', event.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                            />
                            <span>Fornecedor ativo para novos pedidos de compra</span>
                        </label>
                    )}
                </form>
            </Modal>

            <ConfirmDialog
                open={deleteTarget !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                loading={deleting}
                title="Remover ou inativar fornecedor?"
                description={`O fornecedor "${deleteTarget?.name}" será excluído permanentemente apenas se não possuir compras ou lançamentos financeiros vinculados. Caso contrário, será inativado com segurança.`}
                confirmLabel="Confirmar"
            />
        </AppLayout>
    );
}
