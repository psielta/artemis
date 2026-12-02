import { Link, useForm, usePage } from '@inertiajs/react';
import { ArrowDownCircle, ArrowLeft, ArrowUpCircle, CheckCircle2, Eye, Lock, Printer } from 'lucide-react';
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
import type { CashMovement, CashSession, Sale, SharedPageProps } from '@/types/erp';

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

interface CashSessionShowProps {
    session: CashSession;
    live_totals: SessionTotals;
    movements: CashMovement[];
    sales: Sale[];
    can_move_cash: boolean;
    can_close: boolean;
}

export default function CashSessionShow({
    session,
    live_totals,
    movements,
    sales,
    can_move_cash,
    can_close,
}: CashSessionShowProps) {
    const { company } = usePage<SharedPageProps>().props;
    const isClosed = session.status === 'closed';

    const expectedCash = isClosed ? (session.expected_cash_cents ?? 0) : live_totals.expected_cash_cents;
    const expectedPix = isClosed ? (session.expected_pix_cents ?? 0) : live_totals.expected_pix_cents;
    const expectedDebit = isClosed ? (session.expected_debit_cents ?? 0) : live_totals.expected_debit_cents;
    const expectedCredit = isClosed ? (session.expected_credit_cents ?? 0) : live_totals.expected_credit_cents;
    const expectedCrediario = isClosed ? (session.expected_crediario_cents ?? 0) : live_totals.expected_crediario_cents;
    const expectedTotal = expectedCash + expectedPix + expectedDebit + expectedCredit + expectedCrediario;

    const countedTotal = isClosed
        ? (session.counted_cash_cents ?? 0) +
          (session.counted_pix_cents ?? 0) +
          (session.counted_debit_cents ?? 0) +
          (session.counted_credit_cents ?? 0) +
          (session.counted_crediario_cents ?? 0)
        : null;

    const [movementModalOpen, setMovementModalOpen] = useState(false);
    const [closeModalOpen, setCloseModalOpen] = useState(false);

    const movementForm = useForm({
        movement_type: 'suprimento' as 'suprimento' | 'sangria',
        amount_cents: 0,
        reason: '',
    });

    const closeForm = useForm({
        counted_cash_cents: live_totals.expected_cash_cents,
        counted_pix_cents: live_totals.expected_pix_cents,
        counted_debit_cents: live_totals.expected_debit_cents,
        counted_credit_cents: live_totals.expected_credit_cents,
        counted_crediario_cents: live_totals.expected_crediario_cents,
        closing_notes: '',
    });

    function openMovementModal(kind: 'suprimento' | 'sangria') {
        movementForm.clearErrors();
        movementForm.setData({ movement_type: kind, amount_cents: 0, reason: '' });
        setMovementModalOpen(true);
    }

    function openCloseModal() {
        closeForm.clearErrors();
        closeForm.setData({
            counted_cash_cents: live_totals.expected_cash_cents,
            counted_pix_cents: live_totals.expected_pix_cents,
            counted_debit_cents: live_totals.expected_debit_cents,
            counted_credit_cents: live_totals.expected_credit_cents,
            counted_crediario_cents: live_totals.expected_crediario_cents,
            closing_notes: '',
        });
        setCloseModalOpen(true);
    }

    const rows = [
        {
            label: 'Dinheiro (Gaveta)',
            detail: `Fundo ${formatBRL(live_totals.opening_balance_cents)} + Vendas ${formatBRL(live_totals.sales_cash_net_cents)} + Supr. ${formatBRL(live_totals.suprimento_cents)} − Sang. ${formatBRL(live_totals.sangria_cents)}`,
            expected: expectedCash,
            counted: isClosed ? (session.counted_cash_cents ?? 0) : null,
        },
        {
            label: 'PIX',
            detail: 'Vendas concluídas no turno',
            expected: expectedPix,
            counted: isClosed ? (session.counted_pix_cents ?? 0) : null,
        },
        {
            label: 'Cartão de Débito',
            detail: 'Vendas concluídas no turno',
            expected: expectedDebit,
            counted: isClosed ? (session.counted_debit_cents ?? 0) : null,
        },
        {
            label: 'Cartão de Crédito',
            detail: 'Vendas concluídas no turno',
            expected: expectedCredit,
            counted: isClosed ? (session.counted_credit_cents ?? 0) : null,
        },
        {
            label: 'Crediário',
            detail: 'Vendas concluídas no turno',
            expected: expectedCrediario,
            counted: isClosed ? (session.counted_crediario_cents ?? 0) : null,
        },
    ];

    const previewDiffCash = closeForm.data.counted_cash_cents - live_totals.expected_cash_cents;
    const previewCounted =
        closeForm.data.counted_cash_cents +
        closeForm.data.counted_pix_cents +
        closeForm.data.counted_debit_cents +
        closeForm.data.counted_credit_cents +
        closeForm.data.counted_crediario_cents;
    const previewDiffTotal = previewCounted - live_totals.expected_total_cents;

    return (
        <AppLayout
            title={`Sessão de Caixa #${session.id}`}
            subtitle={`${session.cash_register?.code ?? 'CX'} — ${session.cash_register?.name ?? 'Terminal'} • Operador: ${session.user?.name ?? `#${session.user_id}`}`}
            actions={
                <div className="flex items-center gap-2">
                    <Link href="/caixa">
                        <Button variant="outline" size="sm">
                            <ArrowLeft className="h-4 w-4" />
                            Voltar
                        </Button>
                    </Link>
                    {can_move_cash && (
                        <>
                            <Button variant="outline" size="sm" onClick={() => openMovementModal('suprimento')}>
                                <ArrowDownCircle className="h-4 w-4 text-blue-600" />
                                Suprimento
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => openMovementModal('sangria')}>
                                <ArrowUpCircle className="h-4 w-4 text-amber-600" />
                                Sangria
                            </Button>
                        </>
                    )}
                    {can_close && (
                        <Button variant="danger" size="sm" onClick={openCloseModal}>
                            <Lock className="h-4 w-4" />
                            Fechar Sessão
                        </Button>
                    )}
                </div>
            }
        >
            <div className="space-y-6">
                {/* Summary Header Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Status da Sessão</p>
                            <div className="mt-1.5 flex items-center gap-2">
                                <Badge tone={isClosed ? 'slate' : 'emerald'}>
                                    {isClosed ? 'Fechada (Imutável)' : 'Aberta'}
                                </Badge>
                            </div>
                            <p className="mt-2 text-xs text-slate-500">
                                Abertura: {formatDateTimeBR(session.opened_at, company.timezone)}
                            </p>
                            {session.closed_at && (
                                <p className="text-xs text-slate-500">
                                    Fechamento: {formatDateTimeBR(session.closed_at, company.timezone)}
                                    {session.closer ? ` por ${session.closer.name}` : ''}
                                </p>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Vendas Concluídas</p>
                            <p className="mt-1 text-2xl font-bold text-slate-900">
                                {formatBRL(live_totals.completed_sales_total_cents)}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">
                                {live_totals.completed_sales_count} concluída(s)
                                {live_totals.cancelled_sales_count > 0
                                    ? ` • ${live_totals.cancelled_sales_count} cancelada(s)`
                                    : ''}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Saldo Esperado em Dinheiro</p>
                            <p className="mt-1 text-2xl font-bold text-artemis-700">{formatBRL(expectedCash)}</p>
                            <p className="mt-1 text-xs text-slate-500">
                                Fundo inicial: {formatBRL(session.opening_balance_cents)}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Quebra de Caixa (Dinheiro)</p>
                            {isClosed && session.difference_cash_cents !== null ? (
                                <>
                                    <p
                                        className={`mt-1 text-2xl font-bold ${
                                            session.difference_cash_cents < 0
                                                ? 'text-rose-700'
                                                : session.difference_cash_cents > 0
                                                  ? 'text-blue-700'
                                                  : 'text-emerald-700'
                                        }`}
                                    >
                                        {session.difference_cash_cents > 0 ? '+' : ''}
                                        {formatBRL(session.difference_cash_cents)}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                        {session.difference_cash_cents < 0
                                            ? 'Falta em dinheiro'
                                            : session.difference_cash_cents > 0
                                              ? 'Sobra em dinheiro'
                                              : 'Caixa fechado sem diferença'}
                                    </p>
                                </>
                            ) : (
                                <>
                                    <p className="mt-1 text-xl font-semibold text-slate-400">Aguardando fechamento</p>
                                    <p className="mt-1 text-xs text-slate-500">Conferência calculada ao vivo</p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </div>

                {/* Reconciliation Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Relatório de Conferência por Forma de Pagamento</CardTitle>
                            <CardDescription>
                                {isClosed
                                    ? 'Valores congelados no momento do fechamento.'
                                    : 'Valores esperados calculados ao vivo considerando apenas vendas concluídas.'}
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Forma / Conta</TableHeaderCell>
                                <TableHeaderCell numeric>Esperado (Sistema)</TableHeaderCell>
                                <TableHeaderCell numeric>Contado (Informado)</TableHeaderCell>
                                <TableHeaderCell numeric>Diferença</TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {rows.map((row) => {
                                const diff = row.counted !== null ? row.counted - row.expected : null;
                                return (
                                    <TableRow key={row.label}>
                                        <TableCell>
                                            <p className="font-semibold text-slate-900">{row.label}</p>
                                            <p className="text-xs text-slate-500">{row.detail}</p>
                                        </TableCell>
                                        <TableCell numeric className="font-medium">
                                            {formatBRL(row.expected)}
                                        </TableCell>
                                        <TableCell numeric>
                                            {row.counted !== null ? (
                                                <span className="font-medium">{formatBRL(row.counted)}</span>
                                            ) : (
                                                <span className="text-xs text-slate-400">—</span>
                                            )}
                                        </TableCell>
                                        <TableCell numeric>
                                            {diff !== null ? (
                                                <Badge tone={diff < 0 ? 'rose' : diff > 0 ? 'blue' : 'emerald'}>
                                                    {diff > 0 ? '+' : ''}
                                                    {formatBRL(diff)}
                                                </Badge>
                                            ) : (
                                                <span className="text-xs text-slate-400">—</span>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                            <TableRow className="bg-slate-50/80 font-bold">
                                <TableCell className="font-bold text-slate-900">TOTAL GERAL DA SESSÃO</TableCell>
                                <TableCell numeric className="font-bold text-slate-900">
                                    {formatBRL(expectedTotal)}
                                </TableCell>
                                <TableCell numeric className="font-bold text-slate-900">
                                    {countedTotal !== null ? formatBRL(countedTotal) : '—'}
                                </TableCell>
                                <TableCell numeric>
                                    {isClosed && session.difference_total_cents !== null ? (
                                        <Badge
                                            tone={
                                                session.difference_total_cents < 0
                                                    ? 'rose'
                                                    : session.difference_total_cents > 0
                                                      ? 'blue'
                                                      : 'emerald'
                                            }
                                        >
                                            {session.difference_total_cents > 0 ? '+' : ''}
                                            {formatBRL(session.difference_total_cents)}
                                        </Badge>
                                    ) : (
                                        '—'
                                    )}
                                </TableCell>
                            </TableRow>
                        </TableBody>
                    </Table>
                    {(session.opening_notes || session.closing_notes) && (
                        <CardContent className="space-y-1.5 border-t border-slate-100 text-xs text-slate-600">
                            {session.opening_notes && (
                                <p>
                                    <span className="font-semibold text-slate-800">Obs. Abertura:</span>{' '}
                                    {session.opening_notes}
                                </p>
                            )}
                            {session.closing_notes && (
                                <p>
                                    <span className="font-semibold text-slate-800">Obs. Fechamento:</span>{' '}
                                    {session.closing_notes}
                                </p>
                            )}
                        </CardContent>
                    )}
                </Card>

                {/* Cash Movements */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Suprimentos e Sangrias ({movements.length})</CardTitle>
                            <CardDescription>
                                Entradas e saídas manuais de numerário registradas nesta sessão.
                            </CardDescription>
                        </div>
                    </CardHeader>
                    {movements.length === 0 ? (
                        <CardContent>
                            <EmptyState
                                title="Nenhuma movimentação manual"
                                description="Suprimentos e sangrias registrados nesta sessão aparecem aqui."
                            />
                        </CardContent>
                    ) : (
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableHeaderCell>Data / Hora</TableHeaderCell>
                                    <TableHeaderCell>Tipo</TableHeaderCell>
                                    <TableHeaderCell>Responsável</TableHeaderCell>
                                    <TableHeaderCell>Motivo</TableHeaderCell>
                                    <TableHeaderCell numeric>Valor</TableHeaderCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {movements.map((mv) => (
                                    <TableRow key={mv.id}>
                                        <TableCell className="text-xs tabular-nums">
                                            {formatDateTimeBR(mv.created_at, company.timezone)}
                                        </TableCell>
                                        <TableCell>
                                            <Badge tone={mv.movement_type === 'suprimento' ? 'blue' : 'amber'}>
                                                {mv.movement_type === 'suprimento' ? 'Suprimento' : 'Sangria'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>{mv.user?.name ?? `Usuário #${mv.user_id}`}</TableCell>
                                        <TableCell>{mv.reason}</TableCell>
                                        <TableCell
                                            numeric
                                            className={`font-semibold ${
                                                mv.movement_type === 'suprimento' ? 'text-blue-700' : 'text-amber-800'
                                            }`}
                                        >
                                            {mv.movement_type === 'suprimento' ? '+' : '-'}
                                            {formatBRL(mv.amount_cents)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Card>

                {/* Sales in Session */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Vendas da Sessão ({sales.length})</CardTitle>
                            <CardDescription>Todas as vendas registradas durante este turno de caixa.</CardDescription>
                        </div>
                    </CardHeader>
                    {sales.length === 0 ? (
                        <CardContent>
                            <EmptyState title="Nenhuma venda registrada nesta sessão" />
                        </CardContent>
                    ) : (
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableHeaderCell>Código</TableHeaderCell>
                                    <TableHeaderCell>Data / Hora</TableHeaderCell>
                                    <TableHeaderCell>Cliente</TableHeaderCell>
                                    <TableHeaderCell>Pagamentos</TableHeaderCell>
                                    <TableHeaderCell>Status</TableHeaderCell>
                                    <TableHeaderCell numeric>Total</TableHeaderCell>
                                    <TableHeaderCell numeric>Ações</TableHeaderCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {sales.map((sale) => (
                                    <TableRow key={sale.id}>
                                        <TableCell className="font-mono text-xs font-bold text-slate-900">
                                            {sale.code}
                                        </TableCell>
                                        <TableCell className="text-xs tabular-nums">
                                            {formatDateTimeBR(sale.sold_at, company.timezone)}
                                        </TableCell>
                                        <TableCell>{sale.customer?.name ?? 'Consumidor Final'}</TableCell>
                                        <TableCell>
                                            <div className="flex flex-wrap gap-1">
                                                {(sale.payments ?? []).map((pm) => (
                                                    <Badge key={pm.id} tone="slate">
                                                        {paymentMethodLabel(pm.method)}
                                                    </Badge>
                                                ))}
                                            </div>
                                        </TableCell>
                                        <TableCell>
                                            <Badge tone={sale.status === 'completed' ? 'emerald' : 'rose'}>
                                                {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell numeric className="font-semibold text-slate-900">
                                            {formatBRL(sale.total_cents)}
                                        </TableCell>
                                        <TableCell numeric>
                                            <div className="flex items-center justify-end gap-1.5">
                                                <Link href={`/vendas/${sale.id}`}>
                                                    <Button variant="outline" size="sm">
                                                        <Eye className="h-3.5 w-3.5" />
                                                    </Button>
                                                </Link>
                                                <Link href={`/vendas/${sale.id}/cupom`} target="_blank">
                                                    <Button variant="ghost" size="sm" title="Cupom 80mm">
                                                        <Printer className="h-3.5 w-3.5" />
                                                    </Button>
                                                </Link>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </Card>
            </div>

            {/* Modal: Suprimento / Sangria */}
            <Modal
                open={movementModalOpen}
                onClose={() => setMovementModalOpen(false)}
                title={movementForm.data.movement_type === 'suprimento' ? 'Registrar Suprimento' : 'Registrar Sangria'}
                description={
                    movementForm.data.movement_type === 'sangria'
                        ? `Disponível em dinheiro na gaveta: ${formatBRL(live_totals.expected_cash_cents)}.`
                        : 'Entrada manual de dinheiro na gaveta.'
                }
                footer={
                    <>
                        <Button variant="outline" onClick={() => setMovementModalOpen(false)}>
                            Cancelar
                        </Button>
                        <Button
                            loading={movementForm.processing}
                            onClick={() =>
                                movementForm.post(`/caixa/sessoes/${session.id}/movimentos`, {
                                    onSuccess: () => setMovementModalOpen(false),
                                })
                            }
                        >
                            Confirmar
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Select
                        label="Tipo"
                        value={movementForm.data.movement_type}
                        onChange={(e) =>
                            movementForm.setData('movement_type', e.target.value as 'suprimento' | 'sangria')
                        }
                        options={[
                            { value: 'suprimento', label: 'Suprimento (Entrada)' },
                            { value: 'sangria', label: 'Sangria (Retirada)' },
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
                        error={movementForm.errors.reason}
                    />
                </div>
            </Modal>

            {/* Modal: Fechar Sessão */}
            <Modal
                open={closeModalOpen}
                onClose={() => setCloseModalOpen(false)}
                title="Fechar Sessão de Caixa"
                description="Informe os valores conferidos. Esta operação congela a conferência e encerra o turno."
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
                                closeForm.post(`/caixa/sessoes/${session.id}/fechar`, {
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
                            label={`Dinheiro Contado (Esperado: ${formatBRL(live_totals.expected_cash_cents)})`}
                            required
                            valueCents={closeForm.data.counted_cash_cents}
                            onChangeCents={(c) => closeForm.setData('counted_cash_cents', c)}
                            error={closeForm.errors.counted_cash_cents}
                        />
                        <MoneyInput
                            label={`PIX Conferido (Esperado: ${formatBRL(live_totals.expected_pix_cents)})`}
                            valueCents={closeForm.data.counted_pix_cents}
                            onChangeCents={(c) => closeForm.setData('counted_pix_cents', c)}
                            error={closeForm.errors.counted_pix_cents}
                        />
                        <MoneyInput
                            label={`Débito Conferido (Esperado: ${formatBRL(live_totals.expected_debit_cents)})`}
                            valueCents={closeForm.data.counted_debit_cents}
                            onChangeCents={(c) => closeForm.setData('counted_debit_cents', c)}
                            error={closeForm.errors.counted_debit_cents}
                        />
                        <MoneyInput
                            label={`Crédito Conferido (Esperado: ${formatBRL(live_totals.expected_credit_cents)})`}
                            valueCents={closeForm.data.counted_credit_cents}
                            onChangeCents={(c) => closeForm.setData('counted_credit_cents', c)}
                            error={closeForm.errors.counted_credit_cents}
                        />
                        <MoneyInput
                            label={`Crediário Conferido (Esperado: ${formatBRL(live_totals.expected_crediario_cents)})`}
                            valueCents={closeForm.data.counted_crediario_cents}
                            onChangeCents={(c) => closeForm.setData('counted_crediario_cents', c)}
                            error={closeForm.errors.counted_crediario_cents}
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm tabular-nums">
                        <div>
                            <p className="text-xs text-slate-500">Quebra em Dinheiro</p>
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
                        error={closeForm.errors.closing_notes}
                    />
                </div>
            </Modal>
        </AppLayout>
    );
}
