import { router, useForm, usePage } from '@inertiajs/react';
import { KeyRound, Pencil, Plus, Search, ShieldAlert, UserCheck, UserMinus, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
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
import { formatDateTimeBR, roleLabel } from '@/lib/format';
import type { Paginated, Role, SharedPageProps, User } from '@/types/erp';

interface UserFilters {
    search?: string | null;
    role?: string | null;
    active?: string | null;
}

interface UserSummaryCounts {
    total: number;
    active: number;
    inactive: number;
    admins: number;
}

interface UsersIndexProps {
    users: Paginated<User>;
    filters: UserFilters;
    counts: UserSummaryCounts;
    can_manage: boolean;
}

const ROLE_OPTIONS: { value: Role; label: string }[] = [
    { value: 'admin', label: 'Administrador' },
    { value: 'gerente', label: 'Gerente' },
    { value: 'operador_caixa', label: 'Operador de Caixa' },
    { value: 'estoquista', label: 'Estoquista' },
];

function roleTone(role: Role): 'emerald' | 'blue' | 'amber' | 'slate' {
    switch (role) {
        case 'admin':
            return 'emerald';
        case 'gerente':
            return 'blue';
        case 'operador_caixa':
            return 'amber';
        case 'estoquista':
            return 'slate';
    }
}

export default function UsersIndex({ users, filters, counts, can_manage }: UsersIndexProps) {
    const { auth, company } = usePage<SharedPageProps>().props;
    const tz = company.timezone || 'America/Sao_Paulo';

    const [search, setSearch] = useState(filters.search ?? '');
    const [roleFilter, setRoleFilter] = useState(filters.role ?? '');
    const [activeFilter, setActiveFilter] = useState(filters.active ?? '');

    const [createOpen, setCreateOpen] = useState(false);
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [passwordUser, setPasswordUser] = useState<User | null>(null);
    const [deactivatingUser, setDeactivatingUser] = useState<User | null>(null);
    const [deactivating, setDeactivating] = useState(false);
    const [createConfirmError, setCreateConfirmError] = useState<string | null>(null);
    const [createPasswordConfirm, setCreatePasswordConfirm] = useState('');

    const createForm = useForm({
        name: '',
        email: '',
        password: '',
        role: 'operador_caixa' as Role,
        active: true,
    });

    const editForm = useForm({
        name: '',
        email: '',
        role: 'operador_caixa' as Role,
        active: true,
    });

    const passwordForm = useForm({
        password: '',
        password_confirmation: '',
    });

    function applyFilters(event: FormEvent) {
        event.preventDefault();
        router.get(
            '/usuarios',
            {
                search: search.trim() || undefined,
                role: roleFilter || undefined,
                active: activeFilter || undefined,
            },
            { preserveState: true, replace: true },
        );
    }

    function clearFilters() {
        setSearch('');
        setRoleFilter('');
        setActiveFilter('');
        router.get('/usuarios', {}, { preserveState: true, replace: true });
    }

    function openCreateModal() {
        createForm.reset();
        createForm.clearErrors();
        setCreatePasswordConfirm('');
        setCreateConfirmError(null);
        setCreateOpen(true);
    }

    function openEditModal(target: User) {
        editForm.setData({
            name: target.name,
            email: target.email,
            role: target.role,
            active: target.active,
        });
        editForm.clearErrors();
        setEditingUser(target);
    }

    function openPasswordModal(target: User) {
        passwordForm.reset();
        passwordForm.clearErrors();
        setPasswordUser(target);
    }

    function handleCreateSubmit(event: FormEvent) {
        event.preventDefault();
        if (createPasswordConfirm && createForm.data.password !== createPasswordConfirm) {
            setCreateConfirmError('A confirmação de senha não confere.');
            return;
        }
        setCreateConfirmError(null);
        createForm.post('/usuarios', {
            onSuccess: () => {
                setCreateOpen(false);
                createForm.reset();
                setCreatePasswordConfirm('');
            },
        });
    }

    function handleEditSubmit(event: FormEvent) {
        event.preventDefault();
        if (!editingUser) {
            return;
        }
        editForm.put(`/usuarios/${editingUser.id}`, {
            onSuccess: () => setEditingUser(null),
        });
    }

    function handlePasswordSubmit(event: FormEvent) {
        event.preventDefault();
        if (!passwordUser) {
            return;
        }
        passwordForm.put(`/usuarios/${passwordUser.id}/senha`, {
            onSuccess: () => {
                setPasswordUser(null);
                passwordForm.reset();
            },
        });
    }

    function handleConfirmDeactivate() {
        if (!deactivatingUser) {
            return;
        }
        setDeactivating(true);
        router.delete(`/usuarios/${deactivatingUser.id}`, {
            onFinish: () => {
                setDeactivating(false);
                setDeactivatingUser(null);
            },
        });
    }

    return (
        <AppLayout
            title="Usuários & Permissões"
            subtitle="Gerencie contas de acesso, papéis RBAC e status dos operadores"
            actions={
                can_manage ? (
                    <Button onClick={openCreateModal}>
                        <Plus className="h-4 w-4" />
                        Novo Usuário
                    </Button>
                ) : undefined
            }
        >
            <div className="space-y-6">
                {!can_manage && (
                    <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-blue-600" />
                        <span>
                            Modo somente leitura: gerentes podem consultar a equipe, mas apenas administradores podem
                            criar, editar ou desativar usuários.
                        </span>
                    </div>
                )}

                {/* Summary KPIs */}
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    <Card>
                        <CardContent className="p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Total de Usuários
                            </p>
                            <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{counts.total}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent className="p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ativos</p>
                            <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{counts.active}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent className="p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Inativos</p>
                            <p className="mt-1 text-2xl font-bold text-slate-600 tabular-nums">{counts.inactive}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardContent className="p-4">
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                Administradores Ativos
                            </p>
                            <p className="mt-1 text-2xl font-bold text-artemis-700 tabular-nums">{counts.admins}</p>
                        </CardContent>
                    </Card>
                </div>

                {/* Filters */}
                <Card>
                    <CardContent className="p-4">
                        <form onSubmit={applyFilters} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                            <div className="sm:col-span-5">
                                <Input
                                    name="search"
                                    placeholder="Buscar por nome ou e-mail..."
                                    prefixAddon={<Search className="h-4 w-4 text-slate-400" />}
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>
                            <div className="sm:col-span-3">
                                <Select
                                    name="role"
                                    placeholder="Todos os perfis"
                                    value={roleFilter}
                                    onChange={(e) => setRoleFilter(e.target.value)}
                                    options={ROLE_OPTIONS}
                                />
                            </div>
                            <div className="sm:col-span-2">
                                <Select
                                    name="active"
                                    placeholder="Todos os status"
                                    value={activeFilter}
                                    onChange={(e) => setActiveFilter(e.target.value)}
                                    options={[
                                        { value: 'true', label: 'Ativos' },
                                        { value: 'false', label: 'Inativos' },
                                    ]}
                                />
                            </div>
                            <div className="flex items-center gap-2 sm:col-span-2">
                                <Button type="submit" className="w-full">
                                    Filtrar
                                </Button>
                                {(filters.search || filters.role || filters.active) && (
                                    <Button type="button" variant="outline" onClick={clearFilters}>
                                        Limpar
                                    </Button>
                                )}
                            </div>
                        </form>
                    </CardContent>
                </Card>

                {/* Users Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Equipe Cadastrada</CardTitle>
                            <CardDescription>{users.total} registro(s) encontrado(s)</CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="p-0">
                        {users.data.length === 0 ? (
                            <EmptyState
                                icon={<Users className="h-6 w-6" />}
                                title="Nenhum usuário encontrado"
                                description="Ajuste os filtros ou cadastre um novo usuário."
                            />
                        ) : (
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Usuário</TableHeaderCell>
                                        <TableHeaderCell>Perfil</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell>Último Acesso</TableHeaderCell>
                                        {can_manage && <TableHeaderCell className="text-right">Ações</TableHeaderCell>}
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {users.data.map((u) => {
                                        const isSelf = auth.user?.id === u.id;
                                        return (
                                            <TableRow key={u.id}>
                                                <TableCell>
                                                    <div className="flex items-center gap-2.5">
                                                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-artemis-100 text-xs font-bold text-artemis-800">
                                                            {u.name.slice(0, 2).toUpperCase()}
                                                        </div>
                                                        <div>
                                                            <p className="font-medium text-slate-900">
                                                                {u.name}{' '}
                                                                {isSelf && (
                                                                    <span className="ml-1 text-xs font-normal text-artemis-700">
                                                                        (você)
                                                                    </span>
                                                                )}
                                                            </p>
                                                            <p className="text-xs text-slate-500">{u.email}</p>
                                                        </div>
                                                    </div>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge tone={roleTone(u.role)}>{roleLabel(u.role)}</Badge>
                                                </TableCell>
                                                <TableCell>
                                                    <Badge tone={u.active ? 'emerald' : 'rose'}>
                                                        {u.active ? 'Ativo' : 'Inativo'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap text-xs text-slate-500 tabular-nums">
                                                    {formatDateTimeBR(u.last_login_at, tz)}
                                                </TableCell>
                                                {can_manage && (
                                                    <TableCell className="text-right">
                                                        <div className="inline-flex items-center justify-end gap-1">
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                onClick={() => openEditModal(u)}
                                                                title="Editar usuário"
                                                            >
                                                                <Pencil className="h-3.5 w-3.5" />
                                                                Editar
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                onClick={() => openPasswordModal(u)}
                                                                title="Alterar senha"
                                                            >
                                                                <KeyRound className="h-3.5 w-3.5" />
                                                                Senha
                                                            </Button>
                                                            {u.active && !isSelf && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                                                                    onClick={() => setDeactivatingUser(u)}
                                                                    title="Desativar usuário"
                                                                >
                                                                    <UserMinus className="h-3.5 w-3.5" />
                                                                </Button>
                                                            )}
                                                            {!u.active && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="ghost"
                                                                    className="text-emerald-700 hover:bg-emerald-50"
                                                                    onClick={() => openEditModal(u)}
                                                                    title="Reativar usuário"
                                                                >
                                                                    <UserCheck className="h-3.5 w-3.5" />
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                )}
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        )}
                        <Pagination paginated={users} />
                    </CardContent>
                </Card>
            </div>

            {/* Create User Modal */}
            <Modal
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                title="Novo Usuário"
                description="Cadastre um novo colaborador e defina seu perfil de acesso."
                footer={
                    <>
                        <Button variant="outline" onClick={() => setCreateOpen(false)}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="create-user-form" loading={createForm.processing}>
                            Cadastrar Usuário
                        </Button>
                    </>
                }
            >
                <form id="create-user-form" onSubmit={handleCreateSubmit} className="space-y-4">
                    <Input
                        label="Nome Completo"
                        name="name"
                        required
                        value={createForm.data.name}
                        onChange={(e) => createForm.setData('name', e.target.value)}
                        error={createForm.errors.name}
                    />
                    <Input
                        label="E-mail"
                        name="email"
                        type="email"
                        required
                        value={createForm.data.email}
                        onChange={(e) => createForm.setData('email', e.target.value)}
                        error={createForm.errors.email}
                    />
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                            label="Senha Inicial"
                            name="password"
                            type="password"
                            required
                            value={createForm.data.password}
                            onChange={(e) => createForm.setData('password', e.target.value)}
                            error={createForm.errors.password}
                            hint="Mínimo 6 caracteres"
                        />
                        <Input
                            label="Confirmar Senha"
                            name="password_confirmation"
                            type="password"
                            required
                            value={createPasswordConfirm}
                            onChange={(e) => setCreatePasswordConfirm(e.target.value)}
                            error={createConfirmError ?? undefined}
                        />
                    </div>
                    <Select
                        label="Perfil de Acesso (RBAC)"
                        name="role"
                        required
                        value={createForm.data.role}
                        onChange={(e) => createForm.setData('role', e.target.value as Role)}
                        options={ROLE_OPTIONS}
                        error={createForm.errors.role}
                    />
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input
                            type="checkbox"
                            checked={createForm.data.active}
                            onChange={(e) => createForm.setData('active', e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                        />
                        Conta ativa (usuário pode realizar login)
                    </label>
                </form>
            </Modal>

            {/* Edit User Modal */}
            <Modal
                open={editingUser !== null}
                onClose={() => setEditingUser(null)}
                title="Editar Usuário"
                description={editingUser ? `Editando ${editingUser.name} (${editingUser.email})` : undefined}
                footer={
                    <>
                        <Button variant="outline" onClick={() => setEditingUser(null)}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="edit-user-form" loading={editForm.processing}>
                            Salvar Alterações
                        </Button>
                    </>
                }
            >
                <form id="edit-user-form" onSubmit={handleEditSubmit} className="space-y-4">
                    <Input
                        label="Nome Completo"
                        name="name"
                        required
                        value={editForm.data.name}
                        onChange={(e) => editForm.setData('name', e.target.value)}
                        error={editForm.errors.name}
                    />
                    <Input
                        label="E-mail"
                        name="email"
                        type="email"
                        required
                        value={editForm.data.email}
                        onChange={(e) => editForm.setData('email', e.target.value)}
                        error={editForm.errors.email}
                    />
                    <Select
                        label="Perfil de Acesso (RBAC)"
                        name="role"
                        required
                        value={editForm.data.role}
                        onChange={(e) => editForm.setData('role', e.target.value as Role)}
                        options={ROLE_OPTIONS}
                        error={editForm.errors.role}
                    />
                    <div className="space-y-1">
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                                type="checkbox"
                                checked={editForm.data.active}
                                onChange={(e) => editForm.setData('active', e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                            />
                            Conta ativa
                        </label>
                        {editForm.errors.active && (
                            <p className="text-xs font-medium text-rose-600">{editForm.errors.active}</p>
                        )}
                    </div>
                </form>
            </Modal>

            {/* Reset Password Modal */}
            <Modal
                open={passwordUser !== null}
                onClose={() => setPasswordUser(null)}
                title="Redefinir Senha"
                description={passwordUser ? `Definir nova senha para ${passwordUser.name}` : undefined}
                size="sm"
                footer={
                    <>
                        <Button variant="outline" onClick={() => setPasswordUser(null)}>
                            Cancelar
                        </Button>
                        <Button type="submit" form="reset-password-form" loading={passwordForm.processing}>
                            Atualizar Senha
                        </Button>
                    </>
                }
            >
                <form id="reset-password-form" onSubmit={handlePasswordSubmit} className="space-y-4">
                    <Input
                        label="Nova Senha"
                        name="password"
                        type="password"
                        required
                        value={passwordForm.data.password}
                        onChange={(e) => passwordForm.setData('password', e.target.value)}
                        error={passwordForm.errors.password}
                        hint="Mínimo 6 caracteres"
                    />
                    <Input
                        label="Confirmar Nova Senha"
                        name="password_confirmation"
                        type="password"
                        required
                        value={passwordForm.data.password_confirmation}
                        onChange={(e) => passwordForm.setData('password_confirmation', e.target.value)}
                        error={passwordForm.errors.password_confirmation}
                    />
                </form>
            </Modal>

            {/* Deactivate Confirm Dialog */}
            <ConfirmDialog
                open={deactivatingUser !== null}
                onClose={() => setDeactivatingUser(null)}
                onConfirm={handleConfirmDeactivate}
                title="Desativar Usuário"
                description={
                    deactivatingUser
                        ? `Deseja desativar a conta de ${deactivatingUser.name}? O usuário será impedido de acessar o sistema, preservando todo o histórico de vendas e auditoria.`
                        : ''
                }
                confirmLabel="Desativar"
                loading={deactivating}
            />
        </AppLayout>
    );
}
