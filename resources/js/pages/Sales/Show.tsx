import { Link, useForm, usePage } from '@inertiajs/react';
import { AlertCircle, ArrowLeft, Ban, Printer, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    Input,
    Modal,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import {
    formatBRL,
    formatBps,
    formatDateBR,
    formatDateTimeBR,
    formatDocument,
    formatQty,
    paymentMethodLabel,
} from '@/lib/format';
import type { CashRegister, FinancialEntry, Sale, SaleItem, SalePayment, SharedPageProps, User } from '@/types/erp';

interface SaleWithCanceller extends Sale {
    canceller?: User | null;
}

interface SaleCostSummary {
    total_cost_cents: number;
    gross_profit_cents: number;
    gross_margin_bps: number;
}

interface SalesShowProps {
    sale: SaleWithCanceller;
    items: SaleItem[];
    payments: SalePayment[];
    register: CashRegister | null;
    can_cancel: boolean;
    can_view_margin: boolean;
    cost_summary: SaleCostSummary | null;
    financial_entries: FinancialEntry[];
}

export default function SalesShow({
    sale,
    items,
    payments,
    register,
    can_cancel,
    can_view_margin,
    cost_summary,
    financial_entries,
}: SalesShowProps) {
    const { company } = usePage<SharedPageProps>().props;
    const [cancelModalOpen, setCancelModalOpen] = useState(false);

    const cancelForm = useForm({
        cancel_reason: '',
    });

    return (
        <AppLayout
            title={`Venda ${sale.code}`}
            subtitle={`Registrada em ${formatDateTimeBR(sale.sold_at, company.timezone)} • Operador: ${sale.user?.name ?? `#${sale.user_id}`}${register ? ` • ${register.code}` : ''}`}
            actions={
                <div className="flex items-center gap-2">
                    <Link href="/vendas">
                        <Button variant="outline" size="sm">
                            <ArrowLeft className="h-4 w-4" />
                            Voltar
                        </Button>
                    </Link>
                    <Link href={`/vendas/${sale.id}/cupom`} target="_blank">
                        <Button variant="outline" size="sm">
                            <Printer className="h-4 w-4" />
                            Reimprimir Cupom
                        </Button>
                    </Link>
                    {can_cancel && (
                        <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                                cancelForm.clearErrors();
                                cancelForm.setData('cancel_reason', '');
                                setCancelModalOpen(true);
                            }}
                        >
                            <Ban className="h-4 w-4" />
                            Cancelar / Estornar
                        </Button>
                    )}
                </div>
            }
        >
            <div className="space-y-6">
                {/* Cancelled Banner */}
                {sale.status === 'cancelled' && (
                    <div
                        role="alert"
                        className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm text-rose-900"
                    >
                        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                        <div>
                            <p className="font-bold">Venda Cancelada e Estornada</p>
                            <p className="mt-0.5 text-xs text-rose-800">
                                Cancelada em {formatDateTimeBR(sale.cancelled_at, company.timezone)}
                                {sale.canceller ? ` por ${sale.canceller.name}` : ''}. Estoque recomposto e lançamentos
                                financeiros ajustados.
                            </p>
                            {sale.cancel_reason && (
                                <p className="mt-1 text-xs font-medium text-rose-900">Motivo: {sale.cancel_reason}</p>
                            )}
                        </div>
                    </div>
                )}

                {/* Top KPIs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Status &amp; Cliente</p>
                            <div className="mt-1.5 flex items-center gap-2">
                                <Badge tone={sale.status === 'completed' ? 'emerald' : 'rose'}>
                                    {sale.status === 'completed' ? 'Concluída' : 'Cancelada'}
                                </Badge>
                            </div>
                            <p className="mt-2 truncate text-sm font-semibold text-slate-900">
                                {sale.customer?.name ?? 'Consumidor Final'}
                            </p>
                            {sale.customer?.document && (
                                <p className="text-xs text-slate-500">{formatDocument(sale.customer.document)}</p>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Subtotal Bruto</p>
                            <p className="mt-1 text-2xl font-bold text-slate-900">{formatBRL(sale.subtotal_cents)}</p>
                            <p className="mt-1 text-xs text-slate-500">
                                Descontos: {sale.discount_cents > 0 ? `-${formatBRL(sale.discount_cents)}` : 'R$ 0,00'}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Total Líquido</p>
                            <p className="mt-1 text-2xl font-bold text-artemis-700">{formatBRL(sale.total_cents)}</p>
                            <p className="mt-1 text-xs text-slate-500">
                                {items.length} {items.length === 1 ? 'item' : 'itens'}
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent>
                            <p className="text-xs font-medium text-slate-500">Valor Pago &amp; Troco</p>
                            <p className="mt-1 text-2xl font-bold text-slate-900">{formatBRL(sale.paid_cents)}</p>
                            <p className="mt-1 text-xs text-slate-500">Troco: {formatBRL(sale.change_cents)}</p>
                        </CardContent>
                    </Card>
                </div>

                {/* Cost & Margin Panel (Admin / Gerente only) */}
                {can_view_margin && cost_summary && (
                    <Card className="border-slate-200 bg-slate-50/50">
                        <CardContent className="flex flex-wrap items-center justify-between gap-4 tabular-nums">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-artemis-100 text-artemis-700">
                                    <TrendingUp className="h-5 w-5" />
                                </div>
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                                        Visão Gerencial — Custo &amp; Margem
                                    </p>
                                    <p className="text-xs text-slate-500">
                                        Snapshot de custo registrado no momento da venda
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-6">
                                <div>
                                    <p className="text-[11px] text-slate-500">CMV (Custo Total)</p>
                                    <p className="text-base font-bold text-slate-900">
                                        {formatBRL(cost_summary.total_cost_cents)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[11px] text-slate-500">Lucro Bruto</p>
                                    <p
                                        className={`text-base font-bold ${
                                            cost_summary.gross_profit_cents >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                    >
                                        {formatBRL(cost_summary.gross_profit_cents)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[11px] text-slate-500">Margem Bruta</p>
                                    <Badge tone={cost_summary.gross_margin_bps >= 0 ? 'emerald' : 'rose'}>
                                        {formatBps(cost_summary.gross_margin_bps)}
                                    </Badge>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Items Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Itens da Venda ({items.length})</CardTitle>
                            <CardDescription>Snapshot imutável de produtos, preços e quantidades.</CardDescription>
                        </div>
                    </CardHeader>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>SKU</TableHeaderCell>
                                <TableHeaderCell>Produto</TableHeaderCell>
                                <TableHeaderCell numeric>Quantidade</TableHeaderCell>
                                <TableHeaderCell numeric>Preço Unit.</TableHeaderCell>
                                <TableHeaderCell numeric>Bruto</TableHeaderCell>
                                <TableHeaderCell numeric>Desconto</TableHeaderCell>
                                <TableHeaderCell numeric>Total</TableHeaderCell>
                                {can_view_margin && <TableHeaderCell numeric>Custo (CMV)</TableHeaderCell>}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="font-mono text-xs text-slate-500">
                                        {item.product_sku}
                                    </TableCell>
                                    <TableCell className="font-medium text-slate-900">{item.product_name}</TableCell>
                                    <TableCell numeric>{formatQty(item.quantity_milli, item.unit)}</TableCell>
                                    <TableCell numeric>{formatBRL(item.unit_price_cents)}</TableCell>
                                    <TableCell numeric>{formatBRL(item.line_gross_cents)}</TableCell>
                                    <TableCell numeric className="text-amber-700">
                                        {item.discount_cents > 0 ? `-${formatBRL(item.discount_cents)}` : '—'}
                                    </TableCell>
                                    <TableCell numeric className="font-bold text-slate-900">
                                        {formatBRL(item.line_total_cents)}
                                    </TableCell>
                                    {can_view_margin && (
                                        <TableCell numeric className="text-xs text-slate-500">
                                            {formatBRL(item.line_cost_cents)}
                                        </TableCell>
                                    )}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Card>

                {/* Payments Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Pagamentos ({payments.length})</CardTitle>
                            <CardDescription>
                                Composição de valores recebidos, troco e líquido por forma.
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Forma de Pagamento</TableHeaderCell>
                                <TableHeaderCell numeric>Parcelas</TableHeaderCell>
                                <TableHeaderCell numeric>Valor Recebido</TableHeaderCell>
                                <TableHeaderCell numeric>Troco</TableHeaderCell>
                                <TableHeaderCell numeric>Valor Líquido</TableHeaderCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {payments.map((pm) => (
                                <TableRow key={pm.id}>
                                    <TableCell>
                                        <Badge tone={pm.method === 'dinheiro' ? 'emerald' : 'blue'}>
                                            {paymentMethodLabel(pm.method)}
                                        </Badge>
                                    </TableCell>
                                    <TableCell numeric>{pm.installments}x</TableCell>
                                    <TableCell numeric>{formatBRL(pm.amount_cents)}</TableCell>
                                    <TableCell numeric className="text-slate-500">
                                        {pm.change_cents > 0 ? formatBRL(pm.change_cents) : '—'}
                                    </TableCell>
                                    <TableCell numeric className="font-bold text-slate-900">
                                        {formatBRL(pm.net_amount_cents)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Card>

                {/* Financial Entries Trail (Admin / Gerente) */}
                {can_view_margin && financial_entries.length > 0 && (
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Lançamentos Financeiros Vinculados ({financial_entries.length})</CardTitle>
                                <CardDescription>
                                    Recebimentos, parcelas e contra-lançamentos de estorno.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableHeaderCell>Descrição</TableHeaderCell>
                                    <TableHeaderCell>Tipo</TableHeaderCell>
                                    <TableHeaderCell>Parcela</TableHeaderCell>
                                    <TableHeaderCell>Vencimento</TableHeaderCell>
                                    <TableHeaderCell>Status</TableHeaderCell>
                                    <TableHeaderCell numeric>Valor</TableHeaderCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {financial_entries.map((entry) => (
                                    <TableRow key={entry.id}>
                                        <TableCell className="font-medium text-slate-900">
                                            {entry.description}
                                        </TableCell>
                                        <TableCell>
                                            <Badge tone={entry.entry_type === 'receivable' ? 'emerald' : 'rose'}>
                                                {entry.entry_type === 'receivable' ? 'A Receber' : 'Estorno (Saída)'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="tabular-nums">
                                            {entry.installment_number}/{entry.installment_total}
                                        </TableCell>
                                        <TableCell className="tabular-nums">{formatDateBR(entry.due_date)}</TableCell>
                                        <TableCell>
                                            <Badge
                                                tone={
                                                    entry.status === 'paid'
                                                        ? 'emerald'
                                                        : entry.status === 'pending'
                                                          ? 'amber'
                                                          : 'slate'
                                                }
                                            >
                                                {entry.status === 'paid'
                                                    ? 'Pago'
                                                    : entry.status === 'pending'
                                                      ? 'Pendente'
                                                      : 'Cancelado'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell numeric className="font-semibold">
                                            {formatBRL(entry.amount_cents)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Card>
                )}
            </div>

            {/* Modal: Cancelar / Estornar Venda */}
            <Modal
                open={cancelModalOpen}
                onClose={() => setCancelModalOpen(false)}
                title={`Cancelar e Estornar ${sale.code}`}
                description="Esta ação é irreversível: devolve todos os itens ao estoque, cancela parcelas pendentes e lança estorno financeiro dos valores já pagos."
                footer={
                    <>
                        <Button variant="outline" onClick={() => setCancelModalOpen(false)}>
                            Voltar
                        </Button>
                        <Button
                            variant="danger"
                            loading={cancelForm.processing}
                            onClick={() =>
                                cancelForm.post(`/vendas/${sale.id}/cancelar`, {
                                    onSuccess: () => setCancelModalOpen(false),
                                })
                            }
                        >
                            <Ban className="h-4 w-4" />
                            Confirmar Estorno
                        </Button>
                    </>
                }
            >
                <div className="space-y-4">
                    <Input
                        label="Motivo do Cancelamento"
                        required
                        value={cancelForm.data.cancel_reason}
                        onChange={(e) => cancelForm.setData('cancel_reason', e.target.value)}
                        placeholder="Ex.: Desistência do cliente / erro de lançamento"
                        error={cancelForm.errors.cancel_reason}
                    />
                </div>
            </Modal>
        </AppLayout>
    );
}
