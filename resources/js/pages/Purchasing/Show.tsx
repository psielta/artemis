import { Link, router } from '@inertiajs/react';
import {
    ArrowLeft,
    ArrowRight,
    CheckCircle2,
    FileText,
    PackageCheck,
    Pencil,
    Send,
    TrendingDown,
    TrendingUp,
    XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { FinancialEntryStatusBadge, PurchaseStatusBadge } from '@/components/finance/StatusBadge';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    ConfirmDialog,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeaderCell,
    TableRow,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBRL, formatDateBR, formatDateTimeBR, formatDocument, formatQty } from '@/lib/format';
import type { CostMethod, FinancialEntry, PurchaseOrder } from '@/types/erp';

interface PurchaseCostPreview {
    purchase_item_id: number;
    product_id: number;
    current_stock_milli: number;
    projected_stock_milli: number;
    current_cost_cents: number;
    projected_cost_cents: number;
    delta_cost_cents: number;
}

interface PurchaseCapabilities {
    can_edit: boolean;
    can_order: boolean;
    can_receive: boolean;
    can_cancel: boolean;
}

interface PurchaseShowProps {
    order: PurchaseOrder & { receiver?: { id: number; name: string } | null };
    cost_method: CostMethod;
    cost_previews: PurchaseCostPreview[];
    payables: FinancialEntry[];
    capabilities: PurchaseCapabilities;
    today: string;
}

export default function PurchasingShow({
    order,
    cost_method,
    cost_previews,
    payables,
    capabilities,
    today,
}: PurchaseShowProps) {
    const [confirmReceive, setConfirmReceive] = useState(false);
    const [confirmCancel, setConfirmCancel] = useState(false);
    const [busyAction, setBusyAction] = useState<'order' | 'receive' | 'cancel' | null>(null);

    const previewMap = useMemo(() => new Map(cost_previews.map((p) => [p.purchase_item_id, p])), [cost_previews]);

    const isReceived = order.status === 'received';

    function handleMarkOrdered() {
        setBusyAction('order');
        router.post(
            `/compras/${order.id}/ordenar`,
            {},
            {
                onFinish: () => setBusyAction(null),
            },
        );
    }

    function handleReceive() {
        setBusyAction('receive');
        router.post(
            `/compras/${order.id}/receber`,
            {},
            {
                onFinish: () => {
                    setBusyAction(null);
                    setConfirmReceive(false);
                },
            },
        );
    }

    function handleCancel() {
        setBusyAction('cancel');
        router.post(
            `/compras/${order.id}/cancelar`,
            {},
            {
                onFinish: () => {
                    setBusyAction(null);
                    setConfirmCancel(false);
                },
            },
        );
    }

    return (
        <AppLayout
            title={`Pedido de Compra ${order.code}`}
            subtitle={`Fornecedor: ${order.supplier?.trade_name || order.supplier?.name || '—'}`}
            actions={
                <div className="flex flex-wrap items-center gap-2">
                    <Link href="/compras">
                        <Button variant="outline" size="sm">
                            <ArrowLeft className="h-4 w-4" />
                            Voltar
                        </Button>
                    </Link>

                    {capabilities.can_edit && (
                        <Link href={`/compras/${order.id}/editar`}>
                            <Button variant="outline" size="sm">
                                <Pencil className="h-4 w-4" />
                                Editar
                            </Button>
                        </Link>
                    )}

                    {capabilities.can_order && (
                        <Button
                            variant="outline"
                            size="sm"
                            loading={busyAction === 'order'}
                            onClick={handleMarkOrdered}
                        >
                            <Send className="h-4 w-4" />
                            Marcar como Pedido
                        </Button>
                    )}

                    {capabilities.can_cancel && (
                        <Button
                            variant="danger"
                            size="sm"
                            loading={busyAction === 'cancel'}
                            onClick={() => setConfirmCancel(true)}
                        >
                            <XCircle className="h-4 w-4" />
                            Cancelar
                        </Button>
                    )}

                    {capabilities.can_receive && (
                        <Button
                            variant="primary"
                            size="sm"
                            loading={busyAction === 'receive'}
                            onClick={() => setConfirmReceive(true)}
                        >
                            <PackageCheck className="h-4 w-4" />
                            Receber Mercadoria
                        </Button>
                    )}
                </div>
            }
        >
            <div className="space-y-6">
                {/* Summary Banner for pending receipt */}
                {capabilities.can_receive && (
                    <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-artemis-200 bg-artemis-50/70 p-4 sm:flex-row sm:items-center">
                        <div className="flex items-start gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-artemis-600 text-white">
                                <PackageCheck className="h-5 w-5" />
                            </div>
                            <div>
                                <p className="text-sm font-semibold text-artemis-900">
                                    Pronto para conferência e entrada no estoque
                                </p>
                                <p className="mt-0.5 text-xs text-artemis-800">
                                    Ao clicar em <strong>Receber Mercadoria</strong>, o estoque dos{' '}
                                    {order.items?.length ?? 0} itens será incrementado, o custo será recalculado por{' '}
                                    <strong>
                                        {cost_method === 'weighted_avg' ? 'Custo Médio Ponderado' : 'Último Custo'}
                                    </strong>{' '}
                                    e {order.installments}{' '}
                                    {order.installments === 1 ? 'conta a pagar será gerada' : 'parcelas serão geradas'}.
                                </p>
                            </div>
                        </div>
                        <Button onClick={() => setConfirmReceive(true)} loading={busyAction === 'receive'}>
                            <PackageCheck className="h-4 w-4" />
                            Receber Mercadoria
                        </Button>
                    </div>
                )}

                {/* Order Details Grid */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card className="lg:col-span-2">
                        <CardHeader>
                            <div className="flex items-center gap-2.5">
                                <CardTitle>Informações do Pedido</CardTitle>
                                <PurchaseStatusBadge status={order.status} />
                            </div>
                            <span className="font-mono text-xs text-slate-500">{order.code}</span>
                        </CardHeader>
                        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                                <p className="text-xs font-medium text-slate-500">Fornecedor</p>
                                <p className="mt-1 text-sm font-semibold text-slate-900">
                                    {order.supplier?.trade_name || order.supplier?.name || '—'}
                                </p>
                                {order.supplier?.cnpj && (
                                    <p className="text-xs text-slate-500">{formatDocument(order.supplier.cnpj)}</p>
                                )}
                            </div>
                            <div>
                                <p className="text-xs font-medium text-slate-500">Nota Fiscal / Doc.</p>
                                <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                                    {order.invoice_number || 'Sem NF informada'}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-medium text-slate-500">Responsável</p>
                                <p className="mt-1 text-sm font-medium text-slate-900">{order.user?.name || '—'}</p>
                            </div>
                            <div>
                                <p className="text-xs font-medium text-slate-500">Data de Emissão</p>
                                <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
                                    {formatDateBR(order.issue_date)}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-medium text-slate-500">1º Vencimento / Parcelas</p>
                                <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
                                    {formatDateBR(order.due_date)} ({order.installments}x)
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-medium text-slate-500">Recebimento</p>
                                <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
                                    {order.received_at ? (
                                        <>
                                            {formatDateTimeBR(order.received_at)}
                                            {order.receiver && (
                                                <span className="block text-xs text-slate-500">
                                                    por {order.receiver.name}
                                                </span>
                                            )}
                                        </>
                                    ) : (
                                        'Ainda não recebido'
                                    )}
                                </p>
                            </div>
                            {order.notes && (
                                <div className="sm:col-span-2 lg:col-span-3 rounded-lg bg-slate-50 p-3">
                                    <p className="text-xs font-medium text-slate-500">Observações</p>
                                    <p className="mt-1 text-sm text-slate-700">{order.notes}</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>Resumo Financeiro</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Valor Total da Compra
                                </p>
                                <p className="mt-1 text-3xl font-bold text-slate-900 tabular-nums">
                                    {formatBRL(order.total_cents)}
                                </p>
                            </div>
                            <div className="space-y-2 border-t border-slate-100 pt-3 text-sm">
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Quantidade de itens</span>
                                    <span className="font-semibold text-slate-900 tabular-nums">
                                        {order.items?.length ?? 0}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Parcelamento</span>
                                    <span className="font-semibold text-slate-900 tabular-nums">
                                        {order.installments}x
                                    </span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Método de Custo</span>
                                    <Badge tone="blue">
                                        {cost_method === 'weighted_avg' ? 'Média Ponderada' : 'Último Custo'}
                                    </Badge>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Items & Cost Preview Table */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>
                                {isReceived
                                    ? 'Itens Recebidos & Histórico de Custo'
                                    : 'Itens do Pedido & Prévia de Atualização de Custo'}
                            </CardTitle>
                            <CardDescription>
                                {isReceived
                                    ? 'Custos registrados no momento da entrada de mercadoria.'
                                    : `Estimativa calculada por ${
                                          cost_method === 'weighted_avg' ? 'Custo Médio Ponderado' : 'Último Custo'
                                      } considerando o estoque atual.`}
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell>Produto</TableHeaderCell>
                                <TableHeaderCell numeric>Quantidade</TableHeaderCell>
                                <TableHeaderCell numeric>Custo Unit. Compra</TableHeaderCell>
                                <TableHeaderCell numeric>Subtotal</TableHeaderCell>
                                <TableHeaderCell numeric>
                                    {isReceived ? 'Custo Anterior → Aplicado' : 'Prévia de Custo (Atual → Novo)'}
                                </TableHeaderCell>
                                {!isReceived && <TableHeaderCell numeric>Estoque (Atual → Novo)</TableHeaderCell>}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {(order.items ?? []).map((item) => {
                                const preview = previewMap.get(item.id);
                                const unit = item.product?.unit ?? 'UN';
                                const delta = preview?.delta_cost_cents ?? 0;

                                return (
                                    <TableRow key={item.id}>
                                        <TableCell>
                                            <p className="font-medium text-slate-900">
                                                {item.product?.name ?? `#${item.product_id}`}
                                            </p>
                                            <p className="font-mono text-xs text-slate-500">
                                                SKU: {item.product?.sku ?? '—'}
                                            </p>
                                        </TableCell>
                                        <TableCell numeric>{formatQty(item.quantity_milli, unit)}</TableCell>
                                        <TableCell numeric>{formatBRL(item.unit_cost_cents)}</TableCell>
                                        <TableCell numeric className="font-semibold text-slate-900">
                                            {formatBRL(item.line_total_cents)}
                                        </TableCell>
                                        <TableCell numeric>
                                            {preview ? (
                                                <div className="inline-flex items-center justify-end gap-1.5">
                                                    <span className="text-slate-500">
                                                        {formatBRL(preview.current_cost_cents)}
                                                    </span>
                                                    <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                                                    <span className="font-semibold text-slate-900">
                                                        {formatBRL(preview.projected_cost_cents)}
                                                    </span>
                                                    {delta > 0 && (
                                                        <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                                                            <TrendingUp className="h-3 w-3" />+{formatBRL(delta)}
                                                        </span>
                                                    )}
                                                    {delta < 0 && (
                                                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                                                            <TrendingDown className="h-3 w-3" />
                                                            {formatBRL(delta)}
                                                        </span>
                                                    )}
                                                </div>
                                            ) : (
                                                '—'
                                            )}
                                        </TableCell>
                                        {!isReceived && (
                                            <TableCell numeric>
                                                {preview ? (
                                                    <span className="inline-flex items-center justify-end gap-1.5 text-xs">
                                                        <span className="text-slate-500">
                                                            {formatQty(preview.current_stock_milli, unit)}
                                                        </span>
                                                        <ArrowRight className="h-3 w-3 text-slate-400" />
                                                        <span className="font-semibold text-artemis-700">
                                                            {formatQty(preview.projected_stock_milli, unit)}
                                                        </span>
                                                    </span>
                                                ) : (
                                                    '—'
                                                )}
                                            </TableCell>
                                        )}
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </Card>

                {/* Generated Payables */}
                {payables.length > 0 && (
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle className="flex items-center gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-artemis-600" />
                                    Contas a Pagar Geradas
                                </CardTitle>
                                <CardDescription>
                                    Parcelas vinculadas a este recebimento (categoria Compra de Mercadorias / CMV
                                    Estoque).
                                </CardDescription>
                            </div>
                            <Link href="/financeiro/contas-pagar">
                                <Button variant="outline" size="sm">
                                    <FileText className="h-3.5 w-3.5" />
                                    Ver Contas a Pagar
                                </Button>
                            </Link>
                        </CardHeader>
                        <Table>
                            <TableHead>
                                <TableRow>
                                    <TableHeaderCell>Descrição</TableHeaderCell>
                                    <TableHeaderCell>Parcela</TableHeaderCell>
                                    <TableHeaderCell>Vencimento</TableHeaderCell>
                                    <TableHeaderCell numeric>Valor</TableHeaderCell>
                                    <TableHeaderCell>Status</TableHeaderCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {payables.map((entry) => (
                                    <TableRow key={entry.id}>
                                        <TableCell className="font-medium text-slate-900">
                                            {entry.description}
                                        </TableCell>
                                        <TableCell className="tabular-nums">
                                            {entry.installment_number}/{entry.installment_total}
                                        </TableCell>
                                        <TableCell className="tabular-nums">{formatDateBR(entry.due_date)}</TableCell>
                                        <TableCell numeric className="font-semibold text-slate-900">
                                            {formatBRL(entry.amount_cents)}
                                        </TableCell>
                                        <TableCell>
                                            <FinancialEntryStatusBadge
                                                status={entry.status}
                                                dueDate={entry.due_date}
                                                today={today}
                                            />
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </Card>
                )}
            </div>

            <ConfirmDialog
                open={confirmReceive}
                onClose={() => setConfirmReceive(false)}
                onConfirm={handleReceive}
                title="Confirmar Recebimento de Mercadoria"
                description={`Confirmar entrada do pedido ${order.code} no valor total de ${formatBRL(order.total_cents)}? Esta ação atualiza o estoque e custo dos produtos e gera ${order.installments} conta(s) a pagar de forma irreversível.`}
                confirmLabel="Confirmar Recebimento"
                variant="primary"
                loading={busyAction === 'receive'}
            />

            <ConfirmDialog
                open={confirmCancel}
                onClose={() => setConfirmCancel(false)}
                onConfirm={handleCancel}
                title="Cancelar Pedido de Compra"
                description={`Deseja cancelar o pedido ${order.code}? Nenhuma movimentação de estoque ou conta a pagar será gerada.`}
                confirmLabel="Cancelar Pedido"
                variant="danger"
                loading={busyAction === 'cancel'}
            />
        </AppLayout>
    );
}
