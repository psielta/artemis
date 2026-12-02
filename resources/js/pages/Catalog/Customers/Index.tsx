import { router, useForm } from '@inertiajs/react';
import { Lock, Pencil, Plus, Search, Trash2, Users, X } from 'lucide-react';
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
    MoneyInput,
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
import { formatBRL, formatDocument } from '@/lib/format';
import type { Customer, Paginated, PersonType } from '@/types/erp';

interface CustomerRow extends Customer {
    open_receivables_cents: number;
    available_credit_cents: number;
}

interface CustomerFilters {
    search?: string | null;
    person_type?: PersonType | null;
    status?: string | null;
}

interface CustomersIndexProps {
    customers: Paginated<CustomerRow>;
    filters: CustomerFilters;
    can_edit_credit_limit: boolean;
    can_delete: boolean;
}

interface CustomerFormData {
    person_type: PersonType;
    name: string;
    document: string;
    phone: string;
    email: string;
    address: string;
    credit_limit_cents: number;
    notes: string;
    active: boolean;
}

export default function CustomersIndex({ customers, filters, can_edit_credit_limit, can_delete }: CustomersIndexProps) {
    const [search, setSearch] = useState(filters.search ?? '');
    const [personType, setPersonType] = useState(filters.person_type ?? 'all');
    const [status, setStatus] = useState(filters.status ?? 'all');

    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<CustomerRow | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);
    const [deleting, setDeleting] = useState(false);

    const form = useForm<CustomerFormData>({
        person_type: 'PF',
        name: '',
        document: '',
        phone: '',
        email: '',
        address: '',
        credit_limit_cents: 0,
        notes: '',
        active: true,
    });

    function applyFilters(nextSearch = search, nextType = personType, nextStatus = status) {
        router.get(
            '/clientes',
            {
                search: nextSearch.trim() || undefined,
                person_type: nextType !== 'all' ? nextType : undefined,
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
        setPersonType('all');
        setStatus('all');
        router.get('/clientes', {}, { preserveState: true, replace: true });
    }

    function openCreate() {
        setEditing(null);
        form.clearErrors();
        form.setData({
            person_type: 'PF',
            name: '',
            document: '',
            phone: '',
            email: '',
            address: '',
            credit_limit_cents: 0,
            notes: '',
            active: true,
        });
        setModalOpen(true);
    }

    function openEdit(customer: CustomerRow) {
        setEditing(customer);
        form.clearErrors();
        form.setData({
            person_type: customer.person_type,
            name: customer.name,
            document: customer.document ? formatDocument(customer.document) : '',
            phone: customer.phone ?? '',
            email: customer.email ?? '',
            address: customer.address ?? '',
            credit_limit_cents: customer.credit_limit_cents,
            notes: customer.notes ?? '',
            active: customer.active,
        });
        setModalOpen(true);
    }

    function handleSave(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => {
            const payload: Record<string, unknown> = {
                person_type: data.person_type,
                name: data.name,
                document: data.document.trim() || null,
                phone: data.phone.trim() || null,
                email: data.email.trim() || null,
                address: data.address.trim() || null,
                notes: data.notes.trim() || null,
            };
            if (can_edit_credit_limit) {
                payload.credit_limit_cents = data.credit_limit_cents;
            }
            if (can_delete && editing) {
                payload.active = data.active;
            }
            return payload;
        });

        if (editing) {
            form.put(`/clientes/${editing.id}`, {
                preserveScroll: true,
                onSuccess: () => setModalOpen(false),
            });
        } else {
            form.post('/clientes', {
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
        router.delete(`/clientes/${deleteTarget.id}`, {
            preserveScroll: true,
            onFinish: () => {
                setDeleting(false);
                setDeleteTarget(null);
            },
        });
    }

    const hasActiveFilters = Boolean(
        filters.search || filters.person_type || (filters.status && filters.status !== 'all'),
    );

    return (
        <AppLayout
            title="Clientes"
            subtitle="Cadastro de clientes PF/PJ, limites de crediário e saldo em aberto"
            actions={
                <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    Novo Cliente
                </Button>
            }
        >
            <div className="space-y-4">
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={handleFilterSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-12">
                            <div className="md:col-span-5">
                                <Input
                                    name="search"
                                    placeholder="Buscar por nome, CPF/CNPJ, telefone ou e-mail..."
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                />
                            </div>
                            <div className="md:col-span-3">
                                <Select
                                    name="person_type"
                                    value={personType}
                                    onChange={(event) => {
                                        const val = event.target.value;
                                        setPersonType(val);
                                        applyFilters(search, val, status);
                                    }}
                                    options={[
                                        { value: 'all', label: 'Todos os tipos (PF/PJ)' },
                                        { value: 'PF', label: 'Pessoa Física (PF)' },
                                        { value: 'PJ', label: 'Pessoa Jurídica (PJ)' },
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
                                        applyFilters(search, personType, val);
                                    }}
                                    options={[
                                        { value: 'all', label: 'Todos status' },
                                        { value: 'active', label: 'Ativos' },
                                        { value: 'inactive', label: 'Inativos' },
                                    ]}
                                />
                            </div>
                            <div className="flex items-center gap-1.5 md:col-span-2">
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
                    {customers.data.length === 0 ? (
                        <EmptyState
                            icon={<Users className="h-6 w-6" />}
                            title="Nenhum cliente encontrado"
                            description={
                                hasActiveFilters
                                    ? 'Ajuste os filtros de busca para visualizar outros clientes.'
                                    : 'Cadastre clientes para identificar vendas no PDV e habilitar compras no crediário.'
                            }
                            action={
                                !hasActiveFilters ? (
                                    <Button onClick={openCreate}>
                                        <Plus className="h-4 w-4" />
                                        Novo Cliente
                                    </Button>
                                ) : undefined
                            }
                        />
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Cliente</TableHeaderCell>
                                        <TableHeaderCell>CPF / CNPJ</TableHeaderCell>
                                        <TableHeaderCell>Contato</TableHeaderCell>
                                        <TableHeaderCell numeric>Limite Crédito</TableHeaderCell>
                                        <TableHeaderCell numeric>Em Aberto</TableHeaderCell>
                                        <TableHeaderCell numeric>Disponível</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {customers.data.map((customer) => (
                                        <TableRow key={customer.id}>
                                            <TableCell>
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-slate-900">
                                                        {customer.name}
                                                    </span>
                                                    <Badge tone={customer.person_type === 'PJ' ? 'blue' : 'slate'}>
                                                        {customer.person_type}
                                                    </Badge>
                                                </div>
                                                {customer.address && (
                                                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                                                        {customer.address}
                                                    </p>
                                                )}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs text-slate-600">
                                                {formatDocument(customer.document)}
                                            </TableCell>
                                            <TableCell>
                                                <p className="text-sm text-slate-700">{customer.phone ?? '—'}</p>
                                                {customer.email && (
                                                    <p className="text-xs text-slate-500">{customer.email}</p>
                                                )}
                                            </TableCell>
                                            <TableCell numeric className="font-medium text-slate-900">
                                                {formatBRL(customer.credit_limit_cents)}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={
                                                    customer.open_receivables_cents > 0
                                                        ? 'font-semibold text-amber-700'
                                                        : 'text-slate-500'
                                                }
                                            >
                                                {formatBRL(customer.open_receivables_cents)}
                                            </TableCell>
                                            <TableCell
                                                numeric
                                                className={
                                                    customer.credit_limit_cents > 0 &&
                                                    customer.available_credit_cents === 0
                                                        ? 'font-semibold text-rose-700'
                                                        : 'font-semibold text-emerald-700'
                                                }
                                            >
                                                {formatBRL(customer.available_credit_cents)}
                                            </TableCell>
                                            <TableCell>
                                                <ActiveBadge active={customer.active} />
                                            </TableCell>
                                            <TableCell numeric>
                                                <div className="inline-flex items-center justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => openEdit(customer)}
                                                        title="Editar cliente"
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                        Editar
                                                    </Button>
                                                    {can_delete && (
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => setDeleteTarget(customer)}
                                                            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                            title="Excluir ou inativar cliente"
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <Pagination paginated={customers} />
                        </>
                    )}
                </Card>
            </div>

            <Modal
                open={modalOpen}
                onClose={() => setModalOpen(false)}
                title={editing ? 'Editar Cliente' : 'Novo Cliente'}
                description="CPF/CNPJ é armazenado automaticamente apenas com dígitos para evitar duplicidades."
                size="lg"
                footer={
                    <>
                        <Button variant="outline" onClick={() => setModalOpen(false)} disabled={form.processing}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="customer-form" loading={form.processing}>
                            {editing ? 'Salvar Alterações' : 'Cadastrar Cliente'}
                        </Button>
                    </>
                }
            >
                <form id="customer-form" onSubmit={handleSave} className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                            <Select
                                label="Tipo de Pessoa"
                                name="person_type"
                                required
                                value={form.data.person_type}
                                onChange={(event) => form.setData('person_type', event.target.value as PersonType)}
                                error={form.errors.person_type}
                                options={[
                                    { value: 'PF', label: 'Pessoa Física (PF)' },
                                    { value: 'PJ', label: 'Pessoa Jurídica (PJ)' },
                                ]}
                            />
                        </div>
                        <div className="sm:col-span-8">
                            <Input
                                label={form.data.person_type === 'PJ' ? 'Razão Social / Nome' : 'Nome Completo'}
                                name="name"
                                required
                                placeholder={
                                    form.data.person_type === 'PJ'
                                        ? 'Ex: Padaria Central Ltda'
                                        : 'Ex: Maria Aparecida Silva'
                                }
                                value={form.data.name}
                                onChange={(event) => form.setData('name', event.target.value)}
                                error={form.errors.name}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Input
                            label={form.data.person_type === 'PJ' ? 'CNPJ' : 'CPF'}
                            name="document"
                            placeholder={form.data.person_type === 'PJ' ? '00.000.000/0000-00' : '000.000.000-00'}
                            value={form.data.document}
                            onChange={(event) => form.setData('document', event.target.value)}
                            error={form.errors.document}
                        />
                        <Input
                            label="Telefone"
                            name="phone"
                            placeholder="(19) 99999-9999"
                            value={form.data.phone}
                            onChange={(event) => form.setData('phone', event.target.value)}
                            error={form.errors.phone}
                        />
                        <Input
                            label="E-mail"
                            name="email"
                            type="email"
                            placeholder="cliente@exemplo.com"
                            value={form.data.email}
                            onChange={(event) => form.setData('email', event.target.value)}
                            error={form.errors.email}
                        />
                    </div>

                    <Input
                        label="Endereço"
                        name="address"
                        placeholder="Rua, número, bairro, cidade/UF"
                        value={form.data.address}
                        onChange={(event) => form.setData('address', event.target.value)}
                        error={form.errors.address}
                    />

                    {can_edit_credit_limit ? (
                        <MoneyInput
                            label="Limite de Crediário"
                            name="credit_limit_cents"
                            valueCents={form.data.credit_limit_cents}
                            onChangeCents={(cents) => form.setData('credit_limit_cents', cents)}
                            error={form.errors.credit_limit_cents}
                            hint="Defina R$ 0,00 para clientes sem autorização de compra no crediário."
                        />
                    ) : (
                        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
                            <div className="flex items-center gap-2 text-slate-600">
                                <Lock className="h-4 w-4 text-slate-400" />
                                <span>
                                    Limite de Crediário:{' '}
                                    <strong className="text-slate-900 tabular-nums">
                                        {formatBRL(editing ? editing.credit_limit_cents : 0)}
                                    </strong>
                                </span>
                            </div>
                            <span className="text-xs text-slate-500">Alteração restrita a gerentes/admin</span>
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <label htmlFor="customer-notes" className="block text-sm font-medium text-slate-700">
                            Observações
                        </label>
                        <textarea
                            id="customer-notes"
                            name="notes"
                            rows={2}
                            placeholder="Anotações internas sobre o cliente..."
                            value={form.data.notes}
                            onChange={(event) => form.setData('notes', event.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-artemis-600 focus:outline-none focus:ring-2 focus:ring-artemis-100"
                        />
                        {form.errors.notes && <p className="text-xs font-medium text-rose-600">{form.errors.notes}</p>}
                    </div>

                    {editing && can_delete && (
                        <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                            <input
                                type="checkbox"
                                checked={form.data.active}
                                onChange={(event) => form.setData('active', event.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                            />
                            <span>Cliente ativo no cadastro</span>
                        </label>
                    )}
                </form>
            </Modal>

            <ConfirmDialog
                open={deleteTarget !== null}
                onClose={() => setDeleteTarget(null)}
                onConfirm={handleConfirmDelete}
                loading={deleting}
                title="Remover ou inativar cliente?"
                description={`O cliente "${deleteTarget?.name}" será excluído permanentemente apenas se não possuir vendas ou contas vinculadas. Caso contrário, será inativado com segurança.`}
                confirmLabel="Confirmar"
            />
        </AppLayout>
    );
}
