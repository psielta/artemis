import { Link, router, useForm, usePage } from '@inertiajs/react';
import {
    ArrowDownCircle,
    ArrowUpCircle,
    CheckCircle2,
    Eye,
    Lock,
    Pencil,
    Plus,
    Power,
    ShoppingCart,
    Unlock,
    Wallet,
} from 'lucide-react';
import { useState } from 'react';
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
import { formatBRL, formatDateTimeBR } from '@/lib/format';
import type { CashMovement, CashSession, Paginated, SharedPageProps } from '@/types/erp';

interface OpenSessionSummary {
    id: number;
    user_id: number;
    operator_name: string;
    opened_at: string;
    opening_balance_cents: number;
    expected_cash_cents: number;
    expected_total_cents: number;
    completed_sales_count: number;
}

interface RegisterWithStatus {
    id: number;
    code: string;
    name: string;
    active: boolean;
    open_session: OpenSessionSummary | null;
}

interface SessionTotals {
    opening_balance_cents: number;
    sales_cash_net_cents: number;
    suprimento_cents: number;
    sangria_cents: number;
    expected_cash_cents: number;
    expected_pix_cents: number;
    expected_debit_cents: number;
    expected_credit_cents: number;
    expected_crediario_cents: number;
    expected_total_cents: number;
    completed_sales_count: number;
    cancelled_sales_count: number;
    completed_sales_total_cents: number;
}

interface ActiveSessionView {
    session: CashSession;
    totals: SessionTotals;
    movements: CashMovement[];
}

interface CashIndexProps {
    registers: RegisterWithStatus[];
    my_open_session: ActiveSessionView | null;
    sessions: Paginated<CashSession>;
    can_manage_registers: boolean;
    can_close_others: boolean;
}

export default function CashIndex({ registers, my_open_session, sessions, can_manage_registers }: CashIndexProps) {
    const { company } = usePage<SharedPageProps>().props;

    // Modals state
    const [openModalOpen, setOpenModalOpen] = useState(false);
    const [movementModalOpen, setMovementModalOpen] = useState(false);
    const [closeModalOpen, setCloseModalOpen] = useState(false);
    const [registerModalOpen, setRegisterModalOpen] = useState(false);
    const [editingRegister, setEditingRegister] = useState<RegisterWithStatus | null>(null);

    const freeActiveRegisters = registers.filter((r) => r.active && !r.open_session);

    const openForm = useForm({
        cash_register_id: freeActiveRegisters[0]?.id ? String(freeActiveRegisters[0].id) : '',
        opening_balance_cents: 0,
        opening_notes: '',
        redirect_to: '/caixa',
    });

    const movementForm = useForm({
        movement_type: 'suprimento' as 'suprimento' | 'sangria',
        amount_cents: 0,
        reason: '',
    });

    const closeForm = useForm({
        counted_cash_cents: my_open_session?.totals.expected_cash_cents ?? 0,
        counted_pix_cents: my_open_session?.totals.expected_pix_cents ?? 0,
        counted_debit_cents: my_open_session?.totals.expected_debit_cents ?? 0,
        counted_credit_cents: my_open_session?.totals.expected_credit_cents ?? 0,
        counted_crediario_cents: my_open_session?.totals.expected_crediario_cents ?? 0,
        closing_notes: '',
    });

    const registerForm = useForm({
        code: '',
        name: '',
        active: true,
    });

    function openSessionModalFor(registerId?: number) {
        openForm.clearErrors();
        openForm.setData({
            cash_register_id: String(registerId ?? freeActiveRegisters[0]?.id ?? ''),
            opening_balance_cents: 0,
            opening_notes: '',
            redirect_to: '/caixa',
        });
        setOpenModalOpen(true);
    }

    function openMovementModal(kind: 'suprimento' | 'sangria') {
        movementForm.clearErrors();
        movementForm.setData({
            movement_type: kind,
            amount_cents: 0,
            reason: '',
        });
        setMovementModalOpen(true);
    }

    function openCloseModal() {
        if (!my_open_session) {
            return;
        }
        closeForm.clearErrors();
        closeForm.setData({
            counted_cash_cents: my_open_session.totals.expected_cash_cents,
            counted_pix_cents: my_open_session.totals.expected_pix_cents,
            counted_debit_cents: my_open_session.totals.expected_debit_cents,
            counted_credit_cents: my_open_session.totals.expected_credit_cents,
            counted_crediario_cents: my_open_session.totals.expected_crediario_cents,
            closing_notes: '',
        });
        setCloseModalOpen(true);
    }

    function openNewRegisterModal() {
        setEditingRegister(null);
        registerForm.clearErrors();
        registerForm.setData({ code: '', name: '', active: true });
        setRegisterModalOpen(true);
    }

    function openEditRegisterModal(reg: RegisterWithStatus) {
        setEditingRegister(reg);
        registerForm.clearErrors();
        registerForm.setData({ code: reg.code, name: reg.name, active: reg.active });
        setRegisterModalOpen(true);
    }

    const previewDiffCash = my_open_session
        ? closeForm.data.counted_cash_cents - my_open_session.totals.expected_cash_cents
        : 0;
    const previewCountedTotal =
        closeForm.data.counted_cash_cents +
        closeForm.data.counted_pix_cents +
        closeForm.data.counted_debit_cents +
        closeForm.data.counted_credit_cents +
        closeForm.data.counted_crediario_cents;
    const previewDiffTotal = my_open_session ? previewCountedTotal - my_open_session.totals.expected_total_cents : 0;

    return (
        <AppLayout
            title="Gestão de Caixa"
            subtitle="Terminais, abertura de turnos, suprimentos, sangrias e conferência de fechamento"
            actions={
                <div className="flex items-center gap-2">
                    {can_manage_registers && (
                        <Button variant="outline" size="sm" onClick={openNewRegisterModal}>
                            <Plus className="h-4 w-4" />
                            Novo Terminal
                        </Button>
                    )}
                    {my_open_session ? (
                        <Link href="/pdv">
                            <Button size="sm">
                                <ShoppingCart className="h-4 w-4" />
                                Ir para o PDV
                            </Button>
                        </Link>
                    ) : (
                        <Button
                            size="sm"
                            disabled={freeActiveRegisters.length === 0}
                            onClick={() => openSessionModalFor()}
                        >
                            <Unlock className="h-4 w-4" />
                            Abrir Caixa
                        </Button>
                    )}
                </div>
            }
        >
            <div className="space-y-6">
                {/* Active Session Live Panel */}
                {my_open_session && (
                    <Card className="border-artemis-200 bg-gradient-to-br from-white to-artemis-50/40">
                        <CardHeader>
                            <div className="flex flex-wrap items-center gap-3">
                                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-artemis-600 text-white shadow-xs">
                                    <Wallet className="h-5 w-5" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <CardTitle>
                                            Sua Sessão Aberta — {my_open_session.session.cash_register?.code ?? 'Caixa'}
                                        </CardTitle>
                                        <Badge tone="emerald">Aberto</Badge>
                                    </div>
                                    <CardDescription>
                                        {my_open_session.session.cash_register?.name} • Aberto em{' '}
                                        {formatDateTimeBR(my_open_session.session.opened_at, company.timezone)} •{' '}
                                        {my_open_session.totals.completed_sales_count} venda(s) concluída(s)
                                    </CardDescription>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <Button variant="outline" size="sm" onClick={() => openMovementModal('suprimento')}>
                                    <ArrowDownCircle className="h-4 w-4 text-blue-600" />
                                    Suprimento
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => openMovementModal('sangria')}>
                                    <ArrowUpCircle className="h-4 w-4 text-amber-600" />
                                    Sangria
                                </Button>
                                <Button variant="danger" size="sm" onClick={openCloseModal}>
                                    <Lock className="h-4 w-4" />
                                    Fechar Caixa
                                </Button>
                                <Link href={`/caixa/sessoes/${my_open_session.session.id}`}>
                                    <Button variant="ghost" size="sm">
                                        <Eye className="h-4 w-4" />
                                        Conferência
                                    </Button>
                                </Link>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 tabular-nums">
                                <KpiTile
                                    label="Saldo Dinheiro (Gaveta)"
                                    value={formatBRL(my_open_session.totals.expected_cash_cents)}
                                    accent="emerald"
                                    hint={`Fundo ${formatBRL(my_open_session.totals.opening_balance_cents)}`}
                                />
                                <KpiTile label="PIX" value={formatBRL(my_open_session.totals.expected_pix_cents)} />
                                <KpiTile
                                    label="Cartão Débito"
                                    value={formatBRL(my_open_session.totals.expected_debit_cents)}
                                />
                                <KpiTile
                                    label="Cartão Crédito"
                                    value={formatBRL(my_open_session.totals.expected_credit_cents)}
                                />
                                <KpiTile
                                    label="Crediário"
                                    value={formatBRL(my_open_session.totals.expected_crediario_cents)}
                                />
                                <KpiTile
                                    label="Total Esperado"
                                    value={formatBRL(my_open_session.totals.expected_total_cents)}
                                    accent="slate"
                                    hint={`+${formatBRL(my_open_session.totals.suprimento_cents)} / -${formatBRL(my_open_session.totals.sangria_cents)}`}
                                />
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Terminals Status Grid */}
                <div>
                    <div className="mb-3 flex items-center justify-between">
                        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-600">
                            Terminais de Caixa ({registers.length})
                        </h2>
                    </div>

                    {registers.length === 0 ? (
                        <Card>
                            <CardContent>
                                <EmptyState
                                    title="Nenhum terminal cadastrado"
                                    description="Cadastre o primeiro terminal de caixa (ex.: CX-01) para iniciar operações no PDV."
                                    action={
                                        can_manage_registers ? (
                                            <Button onClick={openNewRegisterModal}>
                                                <Plus className="h-4 w-4" />
                                                Criar Terminal
                                            </Button>
                                        ) : undefined
                                    }
                                />
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {registers.map((reg) => {
                                const openSess = reg.open_session;
                                return (
                                    <Card key={reg.id} className={!reg.active ? 'opacity-70' : ''}>
                                        <CardContent className="space-y-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div>
                                                    <div className="flex items-center gap-2">
                                                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">
                                                            {reg.code}
                                                        </span>
                                                        {!reg.active ? (
                                                            <Badge tone="slate">Inativo</Badge>
                                                        ) : openSess ? (
                                                            <Badge tone="emerald">Em operação</Badge>
                                                        ) : (
                                                            <Badge tone="blue">Livre</Badge>
                                                        )}
                                                    </div>
                                                    <h3 className="mt-1.5 text-sm font-semibold text-slate-900">
                                                        {reg.name}
                                                    </h3>
                                                </div>

                                                {can_manage_registers && (
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => openEditRegisterModal(reg)}
                                                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                                            title="Editar terminal"
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={Boolean(openSess)}
                                                            onClick={() =>
                                                                router.post(
                                                                    `/caixa/terminais/${reg.id}/toggle`,
                                                                    {},
                                                                    { preserveScroll: true },
                                                                )
                                                            }
                                                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                                                            title={
                                                                reg.active ? 'Desativar terminal' : 'Ativar terminal'
                                                            }
                                                        >
                                                            <Power className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>

                                            {openSess ? (
                                                <div className="space-y-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/50 p-3 text-xs tabular-nums">
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600">Operador</span>
                                                        <span className="font-semibold text-slate-900">
                                                            {openSess.operator_name}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600">Aberto em</span>
                                                        <span>
                                                            {formatDateTimeBR(openSess.opened_at, company.timezone)}
                                                        </span>
                                                    </div>
                                                    <div className="flex justify-between">
                                                        <span className="text-slate-600">Gaveta (Dinheiro)</span>
                                                        <span className="font-bold text-emerald-700">
                                                            {formatBRL(openSess.expected_cash_cents)}
                                                        </span>
                                                    </div>
                                                    <div className="pt-1.5">
                                                        <Link href={`/caixa/sessoes/${openSess.id}`}>
                                                            <Button variant="outline" size="sm" className="w-full">
                                                                <Eye className="h-3.5 w-3.5" />
                                                                Abrir Conferência da Sessão
                                                            </Button>
                                                        </Link>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="flex items-center justify-between rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-3 text-xs text-slate-500">
                                                    <span>
                                                        {reg.active
                                                            ? 'Disponível para abertura'
                                                            : 'Terminal desativado'}
                                                    </span>
                                                    {reg.active && !my_open_session && (
                                                        <Button size="sm" onClick={() => openSessionModalFor(reg.id)}>
                                                            Abrir
                                                        </Button>
                                                    )}
                                                </div>
                                            )}
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Sessions History Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Histórico de Sessões de Caixa</CardTitle>
                            <CardDescription>
                                Acompanhamento de aberturas, fechamentos e quebras de caixa.
                            </CardDescription>
                        </div>
                    </CardHeader>
                    {sessions.data.length === 0 ? (
                        <CardContent>
                            <EmptyState
                                title="Nenhuma sessão registrada"
                                description="As sessões abertas e fechadas aparecerão aqui."
                            />
                        </CardContent>
                    ) : (
                        <>
                            <Table>
                                <TableHead>
                                    <TableRow>
                                        <TableHeaderCell>Sessão</TableHeaderCell>
                                        <TableHeaderCell>Terminal</TableHeaderCell>
                                        <TableHeaderCell>Operador</TableHeaderCell>
                                        <TableHeaderCell>Abertura / Fechamento</TableHeaderCell>
                                        <TableHeaderCell>Status</TableHeaderCell>
                                        <TableHeaderCell numeric>Fundo</TableHeaderCell>
                                        <TableHeaderCell numeric>Quebra Dinheiro</TableHeaderCell>
                                        <TableHeaderCell numeric>Ações</TableHeaderCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {sessions.data.map((sess) => {
                                        const diffCash = sess.difference_cash_cents;
                                        return (
                                            <TableRow key={sess.id}>
                                                <TableCell className="font-mono text-xs font-semibold text-slate-700">
                                                    #{sess.id}
                                                </TableCell>
                                                <TableCell>
                                                    <span className="font-semibold text-slate-900">
                                                        {sess.cash_register?.code ?? `CX #${sess.cash_register_id}`}
                                                    </span>
                                                    {sess.cash_register?.name && (
                                                        <p className="text-xs text-slate-500">
                                                            {sess.cash_register.name}
                                                        </p>
                                                    )}
                                                </TableCell>
                                                <TableCell>{sess.user?.name ?? `Usuário #${sess.user_id}`}</TableCell>
                                                <TableCell className="text-xs tabular-nums">
                                                    <p>{formatDateTimeBR(sess.opened_at, company.timezone)}</p>
                                                    {sess.closed_at && (
                                                        <p className="text-slate-500">
                                                            Fechado:{' '}
                                                            {formatDateTimeBR(sess.closed_at, company.timezone)}
                                                        </p>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge tone={sess.status === 'open' ? 'emerald' : 'slate'}>
                                                        {sess.status === 'open' ? 'Aberta' : 'Fechada'}
                                                    </Badge>
                                                </TableCell>
                                                <TableCell numeric>{formatBRL(sess.opening_balance_cents)}</TableCell>
                                                <TableCell numeric>
                                                    {diffCash === null ? (
                                                        <span className="text-xs text-slate-400">Em aberto</span>
                                                    ) : (
                                                        <Badge
                                                            tone={
                                                                diffCash < 0
                                                                    ? 'rose'
                                                                    : diffCash > 0
                                                                      ? 'blue'
                                                                      : 'emerald'
                                                            }
                                                        >
                                                            {diffCash > 0 ? '+' : ''}
                                                            {formatBRL(diffCash)}
                                                        </Badge>
                                                    )}
                                                </TableCell>
                                                <TableCell numeric>
                                                    <Link href={`/caixa/sessoes/${sess.id}`}>
                                                        <Button variant="outline" size="sm">
                                                            <Eye className="h-3.5 w-3.5" />
                                                            Detalhes
                                                        </Button>
                                                    </Link>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                            <Pagination paginated={sessions} />
                        </>
                    )}
                </Card>
            </div>

            {/* Modal: Abrir Sessão */}
            <Modal
                open={openModalOpen}
                onClose={() => setOpenModalOpen(false)}
                title="Abrir Sessão de Caixa"
                description="Informe o terminal e o valor em espécie de fundo de troco."
                footer={
                    <>
                        <Button variant="outline" onClick={() => setOpenModalOpen(false)}>
                            Cancelar
                        </Button>
                        <Button
                            loading={openForm.processing}
                            onClick={() =>
                                openForm.post('/caixa/sessoes', {
                                    onSuccess: () => setOpenModalOpen(false),
                                })
                            }
                        >
                            <Unlock className="h-4 w-4" />
                            Confirmar Abertura
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Select
                        label="Terminal"
                        required
                        value={openForm.data.cash_register_id}
                        onChange={(e) => openForm.setData('cash_register_id', e.target.value)}
                        error={openForm.errors.cash_register_id}
                        options={freeActiveRegisters.map((r) => ({
                            value: String(r.id),
                            label: `${r.code} — ${r.name}`,
                        }))}
                    />
                    <MoneyInput
                        label="Fundo de Troco (Dinheiro)"
                        required
                        valueCents={openForm.data.opening_balance_cents}
                        onChangeCents={(c) => openForm.setData('opening_balance_cents', c)}
                        error={openForm.errors.opening_balance_cents}
                    />
                    <Input
                        label="Observações (opcional)"
                        value={openForm.data.opening_notes}
                        onChange={(e) => openForm.setData('opening_notes', e.target.value)}
                        error={openForm.errors.opening_notes}
                    />
                </div>
            </Modal>

            {/* Modal: Suprimento / Sangria */}
            {my_open_session && (
                <Modal
                    open={movementModalOpen}
                    onClose={() => setMovementModalOpen(false)}
                    title={
                        movementForm.data.movement_type === 'suprimento' ? 'Registrar Suprimento' : 'Registrar Sangria'
                    }
                    description={
                        movementForm.data.movement_type === 'suprimento'
                            ? 'Entrada manual de dinheiro na gaveta.'
                            : `Retirada de dinheiro da gaveta. Disponível: ${formatBRL(my_open_session.totals.expected_cash_cents)}.`
                    }
                    footer={
                        <>
                            <Button variant="outline" onClick={() => setMovementModalOpen(false)}>
                                Cancelar
                            </Button>
                            <Button
                                loading={movementForm.processing}
                                onClick={() =>
                                    movementForm.post(`/caixa/sessoes/${my_open_session.session.id}/movimentos`, {
                                        onSuccess: () => setMovementModalOpen(false),
                                    })
                                }
                            >
                                Confirmar Lançamento
                            </Button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        <Select
                            label="Tipo de Movimentação"
                            value={movementForm.data.movement_type}
                            onChange={(e) =>
                                movementForm.setData('movement_type', e.target.value as 'suprimento' | 'sangria')
                            }
                            options={[
                                { value: 'suprimento', label: 'Suprimento (Entrada em dinheiro)' },
                                { value: 'sangria', label: 'Sangria (Retirada de dinheiro)' },
                            ]}
                        />
                        <MoneyInput
                            label="Valor"
                            required
                            valueCents={movementForm.data.amount_cents}
                            onChangeCents={(c) => movementForm.setData('amount_cents', c)}
                            error={movementForm.errors.amount_cents}
                        />
                        <Input
                            label="Motivo"
                            required
                            value={movementForm.data.reason}
                            onChange={(e) => movementForm.setData('reason', e.target.value)}
                            placeholder={
                                movementForm.data.movement_type === 'suprimento'
                                    ? 'Ex.: Reforço de troco'
                                    : 'Ex.: Depósito no cofre'
                            }
                            error={movementForm.errors.reason}
                        />
                    </div>
                </Modal>
            )}

            {/* Modal: Fechamento & Conferência */}
            {my_open_session && (
                <Modal
                    open={closeModalOpen}
                    onClose={() => setCloseModalOpen(false)}
                    title="Conferência e Fechamento de Caixa"
                    description="Informe os valores apurados por forma de pagamento. Após fechar, a sessão se torna imutável."
                    size="lg"
                    footer={
                        <>
                            <Button variant="outline" onClick={() => setCloseModalOpen(false)}>
                                Cancelar
                            </Button>
                            <Button
                                variant="danger"
                                loading={closeForm.processing}
                                onClick={() =>
                                    closeForm.post(`/caixa/sessoes/${my_open_session.session.id}/fechar`, {
                                        onSuccess: () => setCloseModalOpen(false),
                                    })
                                }
                            >
                                <CheckCircle2 className="h-4 w-4" />
                                Confirmar Fechamento
                            </Button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <MoneyInput
                                label={`Dinheiro Contado (Esperado: ${formatBRL(my_open_session.totals.expected_cash_cents)})`}
                                required
                                valueCents={closeForm.data.counted_cash_cents}
                                onChangeCents={(c) => closeForm.setData('counted_cash_cents', c)}
                                error={closeForm.errors.counted_cash_cents}
                            />
                            <MoneyInput
                                label={`PIX Conferido (Esperado: ${formatBRL(my_open_session.totals.expected_pix_cents)})`}
                                valueCents={closeForm.data.counted_pix_cents}
                                onChangeCents={(c) => closeForm.setData('counted_pix_cents', c)}
                                error={closeForm.errors.counted_pix_cents}
                            />
                            <MoneyInput
                                label={`Débito Conferido (Esperado: ${formatBRL(my_open_session.totals.expected_debit_cents)})`}
                                valueCents={closeForm.data.counted_debit_cents}
                                onChangeCents={(c) => closeForm.setData('counted_debit_cents', c)}
                                error={closeForm.errors.counted_debit_cents}
                            />
                            <MoneyInput
                                label={`Crédito Conferido (Esperado: ${formatBRL(my_open_session.totals.expected_credit_cents)})`}
                                valueCents={closeForm.data.counted_credit_cents}
                                onChangeCents={(c) => closeForm.setData('counted_credit_cents', c)}
                                error={closeForm.errors.counted_credit_cents}
                            />
                            <MoneyInput
                                label={`Crediário Conferido (Esperado: ${formatBRL(my_open_session.totals.expected_crediario_cents)})`}
                                valueCents={closeForm.data.counted_crediario_cents}
                                onChangeCents={(c) => closeForm.setData('counted_crediario_cents', c)}
                                error={closeForm.errors.counted_crediario_cents}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm tabular-nums">
                            <div>
                                <p className="text-xs text-slate-500">Diferença em Dinheiro (Quebra)</p>
                                <p
                                    className={`mt-0.5 text-lg font-bold ${
                                        previewDiffCash < 0
                                            ? 'text-rose-700'
                                            : previewDiffCash > 0
                                              ? 'text-blue-700'
                                              : 'text-emerald-700'
                                    }`}
                                >
                                    {previewDiffCash > 0 ? '+' : ''}
                                    {formatBRL(previewDiffCash)}
                                </p>
                            </div>
                            <div className="text-right">
                                <p className="text-xs text-slate-500">Diferença Total</p>
                                <p
                                    className={`mt-0.5 text-lg font-bold ${
                                        previewDiffTotal < 0
                                            ? 'text-rose-700'
                                            : previewDiffTotal > 0
                                              ? 'text-blue-700'
                                              : 'text-emerald-700'
                                    }`}
                                >
                                    {previewDiffTotal > 0 ? '+' : ''}
                                    {formatBRL(previewDiffTotal)}
                                </p>
                            </div>
                        </div>

                        <Input
                            label="Observações de Fechamento (opcional)"
                            value={closeForm.data.closing_notes}
                            onChange={(e) => closeForm.setData('closing_notes', e.target.value)}
                            placeholder="Justificativa de sobra/falta ou observações do turno"
                            error={closeForm.errors.closing_notes}
                        />
                    </div>
                </Modal>
            )}

            {/* Modal: Novo / Editar Terminal */}
            {can_manage_registers && (
                <Modal
                    open={registerModalOpen}
                    onClose={() => setRegisterModalOpen(false)}
                    title={editingRegister ? `Editar Terminal ${editingRegister.code}` : 'Novo Terminal de Caixa'}
                    footer={
                        <>
                            <Button variant="outline" onClick={() => setRegisterModalOpen(false)}>
                                Cancelar
                            </Button>
                            <Button
                                loading={registerForm.processing}
                                onClick={() => {
                                    if (editingRegister) {
                                        registerForm.put(`/caixa/terminais/${editingRegister.id}`, {
                                            onSuccess: () => setRegisterModalOpen(false),
                                        });
                                    } else {
                                        registerForm.post('/caixa/terminais', {
                                            onSuccess: () => setRegisterModalOpen(false),
                                        });
                                    }
                                }}
                            >
                                Salvar Terminal
                            </Button>
                        </>
                    }
                >
                    <div className="space-y-4">
                        <Input
                            label="Código do Terminal"
                            required
                            value={registerForm.data.code}
                            onChange={(e) => registerForm.setData('code', e.target.value.toUpperCase())}
                            placeholder="Ex.: CX-03"
                            error={registerForm.errors.code}
                        />
                        <Input
                            label="Nome / Descrição"
                            required
                            value={registerForm.data.name}
                            onChange={(e) => registerForm.setData('name', e.target.value)}
                            placeholder="Ex.: Caixa 03 - Express"
                            error={registerForm.errors.name}
                        />
                    </div>
                </Modal>
            )}
        </AppLayout>
    );
}

function KpiTile({
    label,
    value,
    hint,
    accent,
}: {
    label: string;
    value: string;
    hint?: string;
    accent?: 'emerald' | 'slate';
}) {
    return (
        <div
            className={`rounded-xl border p-3 ${
                accent === 'emerald'
                    ? 'border-artemis-200 bg-artemis-50/70'
                    : accent === 'slate'
                      ? 'border-slate-300 bg-slate-100/80'
                      : 'border-slate-200 bg-white'
            }`}
        >
            <p className="text-[11px] font-medium text-slate-500">{label}</p>
            <p className={`mt-1 text-base font-bold ${accent === 'emerald' ? 'text-artemis-800' : 'text-slate-900'}`}>
                {value}
            </p>
            {hint && <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p>}
        </div>
    );
}
