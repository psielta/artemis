import { Link, useForm } from '@inertiajs/react';
import { ArrowLeft, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useMemo, type FormEvent } from 'react';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
    Input,
    MoneyInput,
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
import { formatBRL, formatDateBR, formatQty } from '@/lib/format';
import type { CostMethod, Product, PurchaseOrder, PurchaseStatus, Supplier, Unit } from '@/types/erp';

interface PurchaseFormLine {
    key: string;
    product_id: number;
    quantity_milli: number;
    unit_cost_cents: number;
}

interface PurchaseFormProps {
    order: PurchaseOrder | null;
    suppliers: Supplier[];
    products: Product[];
    today: string;
    cost_method: CostMethod;
}

function addDaysToIsoDate(isoDate: string, days: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
    if (!match) {
        return isoDate;
    }
    const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
    return utc.toISOString().slice(0, 10);
}

function computeLineTotalCents(quantityMilli: number, unitCostCents: number): number {
    if (quantityMilli <= 0 || unitCostCents <= 0) {
        return 0;
    }
    return Math.floor((quantityMilli * unitCostCents + 500) / 1000);
}

function splitInstallmentsExact(totalCents: number, count: number): number[] {
    if (totalCents <= 0 || count < 1) {
        return [];
    }
    const base = Math.floor(totalCents / count);
    const rem = totalCents % count;
    return Array.from({ length: count }, (_, idx) => base + (idx < rem ? 1 : 0));
}

export default function PurchasingForm({ order, suppliers, products, today, cost_method }: PurchaseFormProps) {
    const isEditing = Boolean(order);
    const defaultSupplier = order ? suppliers.find((s) => s.id === order.supplier_id) : suppliers[0];
    const defaultIssueDate = order?.issue_date ?? today;
    const defaultDueDate =
        order?.due_date ?? addDaysToIsoDate(defaultIssueDate, defaultSupplier?.payment_terms_days ?? 30);

    const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

    const initialLines: PurchaseFormLine[] = order?.items?.length
        ? order.items.map((item, idx) => ({
              key: `existing-${item.id}-${idx}`,
              product_id: item.product_id,
              quantity_milli: item.quantity_milli,
              unit_cost_cents: item.unit_cost_cents,
          }))
        : [
              {
                  key: 'line-0',
                  product_id: products[0]?.id ?? 0,
                  quantity_milli: 1000,
                  unit_cost_cents: Math.max(100, products[0]?.cost_price_cents ?? 100),
              },
          ];

    const form = useForm<{
        supplier_id: number;
        invoice_number: string;
        issue_date: string;
        due_date: string;
        installments: number;
        status: PurchaseStatus;
        notes: string;
        items: PurchaseFormLine[];
    }>({
        supplier_id: order?.supplier_id ?? defaultSupplier?.id ?? 0,
        invoice_number: order?.invoice_number ?? '',
        issue_date: defaultIssueDate,
        due_date: defaultDueDate,
        installments: order?.installments ?? 1,
        status: order?.status ?? 'draft',
        notes: order?.notes ?? '',
        items: initialLines,
    });

    const formErrors = form.errors as Record<string, string | undefined>;

    const orderTotalCents = useMemo(
        () =>
            form.data.items.reduce(
                (acc, line) => acc + computeLineTotalCents(line.quantity_milli, line.unit_cost_cents),
                0,
            ),
        [form.data.items],
    );

    const installmentPreview = useMemo(() => {
        const parts = splitInstallmentsExact(orderTotalCents, form.data.installments);
        return parts.map((amount, idx) => ({
            number: idx + 1,
            dueDate: addDaysToIsoDate(form.data.due_date, idx * 30),
            amountCents: amount,
        }));
    }, [orderTotalCents, form.data.installments, form.data.due_date]);

    function handleSupplierChange(supplierIdValue: string) {
        const nextId = Number(supplierIdValue);
        const supplier = suppliers.find((s) => s.id === nextId);
        form.setData((prev) => ({
            ...prev,
            supplier_id: nextId,
            due_date:
                !isEditing && supplier ? addDaysToIsoDate(prev.issue_date, supplier.payment_terms_days) : prev.due_date,
        }));
    }

    function handleIssueDateChange(nextIssueDate: string) {
        const supplier = suppliers.find((s) => s.id === form.data.supplier_id);
        form.setData((prev) => ({
            ...prev,
            issue_date: nextIssueDate,
            due_date:
                !isEditing && supplier ? addDaysToIsoDate(nextIssueDate, supplier.payment_terms_days) : prev.due_date,
        }));
    }

    function addLine() {
        const usedIds = new Set(form.data.items.map((l) => l.product_id));
        const suggested = products.find((p) => !usedIds.has(p.id)) ?? products[0];
        form.setData('items', [
            ...form.data.items,
            {
                key: `line-${Date.now()}-${form.data.items.length}`,
                product_id: suggested?.id ?? 0,
                quantity_milli: 1000,
                unit_cost_cents: Math.max(100, suggested?.cost_price_cents ?? 100),
            },
        ]);
    }

    function removeLine(index: number) {
        if (form.data.items.length <= 1) {
            return;
        }
        form.setData(
            'items',
            form.data.items.filter((_, idx) => idx !== index),
        );
    }

    function updateLine(index: number, patch: Partial<PurchaseFormLine>) {
        form.setData(
            'items',
            form.data.items.map((line, idx) => {
                if (idx !== index) {
                    return line;
                }
                const updated = { ...line, ...patch };
                if (patch.product_id !== undefined && patch.product_id !== line.product_id) {
                    const prod = productMap.get(patch.product_id);
                    if (prod) {
                        updated.unit_cost_cents = Math.max(100, prod.cost_price_cents || 100);
                        if ((prod.unit === 'UN' || prod.unit === 'CX') && updated.quantity_milli % 1000 !== 0) {
                            updated.quantity_milli = Math.max(1000, Math.round(updated.quantity_milli / 1000) * 1000);
                        }
                    }
                }
                return updated;
            }),
        );
    }

    function submitWithStatus(targetStatus: PurchaseStatus) {
        form.transform((data) => ({
            supplier_id: data.supplier_id,
            invoice_number: data.invoice_number.trim() || null,
            issue_date: data.issue_date,
            due_date: data.due_date,
            installments: data.installments,
            status: targetStatus,
            notes: data.notes.trim() || null,
            items: data.items.map((line) => ({
                product_id: line.product_id,
                quantity_milli: line.quantity_milli,
                unit_cost_cents: line.unit_cost_cents,
            })),
        }));

        if (order) {
            form.put(`/compras/${order.id}`);
        } else {
            form.post('/compras');
        }
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        submitWithStatus(form.data.status);
    }

    return (
        <AppLayout
            title={order ? `Editar Compra ${order.code}` : 'Nova Compra'}
            subtitle={
                order
                    ? 'Atualize fornecedor, datas, parcelamento e itens antes do recebimento'
                    : 'Monte o pedido de compra para entrada de estoque e geração de contas a pagar'
            }
            actions={
                <Link href={order ? `/compras/${order.id}` : '/compras'}>
                    <Button variant="outline">
                        <ArrowLeft className="h-4 w-4" />
                        Voltar
                    </Button>
                </Link>
            }
        >
            <form onSubmit={handleSubmit} className="space-y-6">
                {/* Header Metadata */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Dados do Pedido</CardTitle>
                            <CardDescription>
                                O vencimento padrão é preenchido automaticamente pelo prazo de pagamento do fornecedor.
                            </CardDescription>
                        </div>
                        <Badge tone="slate">
                            Custo: {cost_method === 'weighted_avg' ? 'Média Ponderada' : 'Último Custo'}
                        </Badge>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-12">
                        <div className="md:col-span-5">
                            <Select
                                label="Fornecedor"
                                name="supplier_id"
                                required
                                value={form.data.supplier_id || ''}
                                onChange={(e) => handleSupplierChange(e.target.value)}
                                placeholder="Selecione o fornecedor..."
                                error={formErrors.supplier_id}
                                options={suppliers.map((s) => ({
                                    value: s.id,
                                    label: `${s.trade_name || s.name} (${s.payment_terms_days}d)`,
                                }))}
                            />
                        </div>
                        <div className="md:col-span-3">
                            <Input
                                label="Número da NF / Documento"
                                name="invoice_number"
                                placeholder="Ex: NF-004512"
                                maxLength={64}
                                value={form.data.invoice_number}
                                onChange={(e) => form.setData('invoice_number', e.target.value)}
                                error={formErrors.invoice_number}
                            />
                        </div>
                        <div className="md:col-span-2">
                            <Input
                                label="Data de Emissão"
                                name="issue_date"
                                type="date"
                                required
                                value={form.data.issue_date}
                                onChange={(e) => handleIssueDateChange(e.target.value)}
                                error={formErrors.issue_date}
                            />
                        </div>
                        <div className="md:col-span-2">
                            <Input
                                label="1º Vencimento"
                                name="due_date"
                                type="date"
                                required
                                value={form.data.due_date}
                                onChange={(e) => form.setData('due_date', e.target.value)}
                                error={formErrors.due_date}
                            />
                        </div>

                        <div className="md:col-span-3">
                            <Select
                                label="Parcelas (Contas a Pagar)"
                                name="installments"
                                required
                                value={form.data.installments}
                                onChange={(e) => form.setData('installments', Number(e.target.value))}
                                error={formErrors.installments}
                                options={Array.from({ length: 12 }, (_, idx) => ({
                                    value: idx + 1,
                                    label: idx === 0 ? '1x (À vista / Parcela única)' : `${idx + 1}x (a cada 30 dias)`,
                                }))}
                            />
                        </div>

                        <div className="md:col-span-9">
                            <Input
                                label="Observações"
                                name="notes"
                                placeholder="Condições de entrega, frete, conferência..."
                                value={form.data.notes}
                                onChange={(e) => form.setData('notes', e.target.value)}
                                error={formErrors.notes}
                            />
                        </div>
                    </CardContent>
                </Card>

                {/* Items List */}
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Itens da Compra</CardTitle>
                            <CardDescription>
                                Unidades UN/CX exigem quantidade inteira; KG/LT aceitam fração até 3 casas decimais.
                            </CardDescription>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={addLine}
                            disabled={products.length === 0}
                        >
                            <Plus className="h-4 w-4" />
                            Adicionar Item
                        </Button>
                    </CardHeader>

                    {formErrors.items && (
                        <div className="border-b border-rose-100 bg-rose-50 px-5 py-2.5 text-xs font-medium text-rose-700">
                            {formErrors.items}
                        </div>
                    )}

                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeaderCell className="min-w-[260px]">Produto</TableHeaderCell>
                                <TableHeaderCell className="w-40">Estoque / Custo Atual</TableHeaderCell>
                                <TableHeaderCell className="w-44">Quantidade</TableHeaderCell>
                                <TableHeaderCell className="w-44">Custo Unitário</TableHeaderCell>
                                <TableHeaderCell numeric className="w-36">
                                    Subtotal
                                </TableHeaderCell>
                                <TableHeaderCell className="w-14" />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {form.data.items.map((line, index) => {
                                const prod = productMap.get(line.product_id);
                                const unit: Unit = prod?.unit ?? 'UN';
                                const subtotalCents = computeLineTotalCents(line.quantity_milli, line.unit_cost_cents);
                                const prodErr = formErrors[`items.${index}.product_id`];
                                const qtyErr = formErrors[`items.${index}.quantity_milli`];
                                const costErr = formErrors[`items.${index}.unit_cost_cents`];

                                return (
                                    <TableRow key={line.key}>
                                        <TableCell className="align-top">
                                            <Select
                                                value={line.product_id || ''}
                                                onChange={(e) =>
                                                    updateLine(index, { product_id: Number(e.target.value) })
                                                }
                                                placeholder="Selecione um produto..."
                                                error={prodErr}
                                                options={products.map((p) => ({
                                                    value: p.id,
                                                    label: `[${p.sku}] ${p.name} (${p.unit})`,
                                                }))}
                                            />
                                        </TableCell>
                                        <TableCell className="align-top pt-4 text-xs text-slate-500 tabular-nums">
                                            {prod ? (
                                                <div className="space-y-0.5">
                                                    <p>Estoque: {formatQty(prod.stock_milli, prod.unit)}</p>
                                                    <p>Custo: {formatBRL(prod.cost_price_cents)}</p>
                                                </div>
                                            ) : (
                                                '—'
                                            )}
                                        </TableCell>
                                        <TableCell className="align-top">
                                            <QtyInput
                                                unit={unit}
                                                valueMilli={line.quantity_milli}
                                                onChangeMilli={(milli) => updateLine(index, { quantity_milli: milli })}
                                                error={qtyErr}
                                            />
                                        </TableCell>
                                        <TableCell className="align-top">
                                            <MoneyInput
                                                valueCents={line.unit_cost_cents}
                                                onChangeCents={(cents) => updateLine(index, { unit_cost_cents: cents })}
                                                error={costErr}
                                            />
                                        </TableCell>
                                        <TableCell numeric className="align-top pt-4 font-semibold text-slate-900">
                                            {formatBRL(subtotalCents)}
                                        </TableCell>
                                        <TableCell className="align-top pt-3 text-right">
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => removeLine(index)}
                                                disabled={form.data.items.length <= 1}
                                                title="Remover item"
                                            >
                                                <Trash2 className="h-4 w-4 text-rose-500" />
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>

                    <CardFooter className="flex-col items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="text-sm text-slate-600">
                            <span className="font-medium">{form.data.items.length}</span>{' '}
                            {form.data.items.length === 1 ? 'item' : 'itens'} · Total do Pedido:{' '}
                            <span className="text-lg font-bold text-slate-900 tabular-nums">
                                {formatBRL(orderTotalCents)}
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {!order || order.status === 'draft' ? (
                                <>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        loading={form.processing}
                                        onClick={() => submitWithStatus('draft')}
                                    >
                                        <Save className="h-4 w-4" />
                                        Salvar Rascunho
                                    </Button>
                                    <Button
                                        type="button"
                                        loading={form.processing}
                                        onClick={() => submitWithStatus('ordered')}
                                    >
                                        <Send className="h-4 w-4" />
                                        Salvar como Pedido Enviado
                                    </Button>
                                </>
                            ) : (
                                <Button type="submit" loading={form.processing}>
                                    <Save className="h-4 w-4" />
                                    Salvar Alterações
                                </Button>
                            )}
                        </div>
                    </CardFooter>
                </Card>

                {/* Installment Preview */}
                {installmentPreview.length > 0 && (
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Prévia das Parcelas a Pagar</CardTitle>
                                <CardDescription>
                                    Serão geradas automaticamente em Contas a Pagar ao confirmar o recebimento da
                                    mercadoria.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                                {installmentPreview.map((part) => (
                                    <div
                                        key={part.number}
                                        className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5"
                                    >
                                        <p className="text-xs font-medium text-slate-500">
                                            Parcela {part.number}/{installmentPreview.length}
                                        </p>
                                        <p className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                                            {formatBRL(part.amountCents)}
                                        </p>
                                        <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                            Venc: {formatDateBR(part.dueDate)}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                )}
            </form>
        </AppLayout>
    );
}
