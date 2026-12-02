import { useForm } from '@inertiajs/react';
import { useEffect, useMemo, type FormEvent } from 'react';
import { Button, Input, Modal, MoneyInput, Select } from '@/components/ui';
import { formatBRL, formatDateBR, paymentMethodLabel } from '@/lib/format';
import type {
    Customer,
    FinancialCategory,
    FinancialEntry,
    FinancialEntryType,
    PaymentMethod,
    Supplier,
} from '@/types/erp';

const PAYMENT_METHODS: PaymentMethod[] = [
    'pix',
    'dinheiro',
    'boleto',
    'transferencia',
    'cartao_debito',
    'cartao_credito',
    'crediario',
];

function addDays(isoDate: string, days: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
    if (!match) {
        return isoDate;
    }
    const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
    return utc.toISOString().slice(0, 10);
}

function splitExact(totalCents: number, count: number): number[] {
    if (totalCents <= 0 || count < 1) {
        return [];
    }
    const base = Math.floor(totalCents / count);
    const rem = totalCents % count;
    return Array.from({ length: count }, (_, idx) => base + (idx < rem ? 1 : 0));
}

export interface EntryFormModalProps {
    open: boolean;
    onClose: () => void;
    entryType: FinancialEntryType;
    editingEntry: FinancialEntry | null;
    categories: FinancialCategory[];
    suppliers: Supplier[];
    customers: Customer[];
    today: string;
}

export function EntryFormModal({
    open,
    onClose,
    entryType,
    editingEntry,
    categories,
    suppliers,
    customers,
    today,
}: EntryFormModalProps) {
    const isPayable = entryType === 'payable';
    const isEditing = Boolean(editingEntry);

    const form = useForm({
        entry_type: entryType,
        category_id: editingEntry?.category_id ?? categories[0]?.id ?? 0,
        description: editingEntry?.description ?? '',
        supplier_id: editingEntry?.supplier_id ? String(editingEntry.supplier_id) : '',
        customer_id: editingEntry?.customer_id ? String(editingEntry.customer_id) : '',
        amount_cents: editingEntry?.amount_cents ?? 0,
        installments: 1,
        competence_date: editingEntry?.competence_date ?? today,
        due_date: editingEntry?.due_date ?? today,
        interval_days: 30,
        payment_method: (editingEntry?.payment_method ?? '') as string,
        mark_as_paid: false,
        notes: editingEntry?.notes ?? '',
    });

    useEffect(() => {
        if (!open) {
            return;
        }
        form.clearErrors();
        form.setData({
            entry_type: entryType,
            category_id: editingEntry?.category_id ?? categories[0]?.id ?? 0,
            description: editingEntry?.description ?? '',
            supplier_id: editingEntry?.supplier_id ? String(editingEntry.supplier_id) : '',
            customer_id: editingEntry?.customer_id ? String(editingEntry.customer_id) : '',
            amount_cents: editingEntry?.amount_cents ?? 0,
            installments: 1,
            competence_date: editingEntry?.competence_date ?? today,
            due_date: editingEntry?.due_date ?? today,
            interval_days: 30,
            payment_method: (editingEntry?.payment_method ?? '') as string,
            mark_as_paid: false,
            notes: editingEntry?.notes ?? '',
        });
    }, [open, editingEntry, entryType, categories, today]);

    const previewInstallments = useMemo(() => {
        if (isEditing || form.data.mark_as_paid || form.data.installments <= 1) {
            return [];
        }
        const parts = splitExact(form.data.amount_cents, form.data.installments);
        return parts.map((amountCents, idx) => ({
            number: idx + 1,
            dueDate: addDays(form.data.due_date, idx * form.data.interval_days),
            amountCents,
        }));
    }, [
        isEditing,
        form.data.mark_as_paid,
        form.data.installments,
        form.data.amount_cents,
        form.data.due_date,
        form.data.interval_days,
    ]);

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => ({
            entry_type: data.entry_type,
            category_id: Number(data.category_id),
            description: data.description.trim(),
            supplier_id: isPayable && data.supplier_id ? Number(data.supplier_id) : null,
            customer_id: !isPayable && data.customer_id ? Number(data.customer_id) : null,
            amount_cents: data.amount_cents,
            installments: data.mark_as_paid ? 1 : data.installments,
            competence_date: data.competence_date,
            due_date: data.due_date,
            interval_days: data.interval_days,
            payment_method: data.payment_method || null,
            mark_as_paid: data.mark_as_paid,
            notes: data.notes.trim() || null,
        }));

        if (editingEntry) {
            form.put(`/financeiro/lancamentos/${editingEntry.id}`, {
                onSuccess: () => onClose(),
            });
        } else {
            form.post('/financeiro/lancamentos', {
                onSuccess: () => onClose(),
            });
        }
    }

    const title = isEditing
        ? `Editar Conta ${isPayable ? 'a Pagar' : 'a Receber'}`
        : `Nova Conta ${isPayable ? 'a Pagar' : 'a Receber'}`;

    return (
        <Modal
            open={open}
            onClose={onClose}
            title={title}
            description={
                isEditing
                    ? 'Apenas lançamentos em aberto podem ser editados.'
                    : 'Cadastre um lançamento avulso ou parcelado (até 24x).'
            }
            size="lg"
            footer={
                <>
                    <Button variant="outline" onClick={onClose} disabled={form.processing}>
                        Cancelar
                    </Button>
                    <Button type="submit" form="financial-entry-form" loading={form.processing}>
                        {isEditing ? 'Salvar Alterações' : 'Criar Lançamento'}
                    </Button>
                </>
            }
        >
            <form id="financial-entry-form" onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                        <Input
                            label="Descrição"
                            name="description"
                            required
                            maxLength={200}
                            placeholder={isPayable ? 'Ex: Aluguel da loja — Dez/2026' : 'Ex: Venda corporativa NF 120'}
                            value={form.data.description}
                            onChange={(e) => form.setData('description', e.target.value)}
                            error={form.errors.description}
                        />
                    </div>

                    <Select
                        label="Categoria Financeira"
                        name="category_id"
                        required
                        value={form.data.category_id || ''}
                        onChange={(e) => form.setData('category_id', Number(e.target.value))}
                        placeholder="Selecione a categoria..."
                        error={form.errors.category_id}
                        options={categories.map((cat) => ({
                            value: cat.id,
                            label: `${cat.code} — ${cat.name}`,
                        }))}
                    />

                    {isPayable ? (
                        <Select
                            label="Fornecedor (opcional)"
                            name="supplier_id"
                            value={form.data.supplier_id}
                            onChange={(e) => form.setData('supplier_id', e.target.value)}
                            placeholder="Sem fornecedor vinculado"
                            error={form.errors.supplier_id}
                            options={suppliers.map((s) => ({
                                value: s.id,
                                label: s.trade_name || s.name,
                            }))}
                        />
                    ) : (
                        <Select
                            label="Cliente (opcional)"
                            name="customer_id"
                            value={form.data.customer_id}
                            onChange={(e) => form.setData('customer_id', e.target.value)}
                            placeholder="Sem cliente vinculado"
                            error={form.errors.customer_id}
                            options={customers.map((c) => ({
                                value: c.id,
                                label: c.name,
                            }))}
                        />
                    )}

                    <MoneyInput
                        label={
                            !isEditing && !form.data.mark_as_paid && form.data.installments > 1
                                ? 'Valor Total (dividido entre parcelas)'
                                : 'Valor'
                        }
                        name="amount_cents"
                        required
                        valueCents={form.data.amount_cents}
                        onChangeCents={(cents) => form.setData('amount_cents', cents)}
                        error={form.errors.amount_cents}
                    />

                    <Select
                        label="Forma de Pagamento"
                        name="payment_method"
                        value={form.data.payment_method}
                        onChange={(e) => form.setData('payment_method', e.target.value)}
                        placeholder="Definir na baixa"
                        error={form.errors.payment_method}
                        options={PAYMENT_METHODS.map((m) => ({
                            value: m,
                            label: paymentMethodLabel(m),
                        }))}
                    />

                    <Input
                        label="Data de Competência (DRE)"
                        name="competence_date"
                        type="date"
                        required
                        value={form.data.competence_date}
                        onChange={(e) => form.setData('competence_date', e.target.value)}
                        error={form.errors.competence_date}
                    />

                    <Input
                        label={!isEditing && form.data.installments > 1 ? '1º Vencimento' : 'Data de Vencimento'}
                        name="due_date"
                        type="date"
                        required
                        value={form.data.due_date}
                        onChange={(e) => form.setData('due_date', e.target.value)}
                        error={form.errors.due_date}
                    />

                    {!isEditing && (
                        <>
                            <Select
                                label="Parcelamento"
                                name="installments"
                                disabled={form.data.mark_as_paid}
                                value={form.data.mark_as_paid ? 1 : form.data.installments}
                                onChange={(e) => form.setData('installments', Number(e.target.value))}
                                error={form.errors.installments}
                                options={Array.from({ length: 24 }, (_, idx) => ({
                                    value: idx + 1,
                                    label: idx === 0 ? '1x (Parcela única)' : `${idx + 1}x`,
                                }))}
                            />

                            <Input
                                label="Intervalo entre parcelas (dias)"
                                name="interval_days"
                                type="number"
                                min={1}
                                max={365}
                                disabled={form.data.mark_as_paid || form.data.installments <= 1}
                                value={form.data.interval_days}
                                onChange={(e) =>
                                    form.setData('interval_days', Math.max(1, Number(e.target.value) || 30))
                                }
                                error={form.errors.interval_days}
                            />

                            <div className="sm:col-span-2">
                                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                                    <input
                                        type="checkbox"
                                        checked={form.data.mark_as_paid}
                                        onChange={(e) => {
                                            const checked = e.target.checked;
                                            form.setData((prev) => ({
                                                ...prev,
                                                mark_as_paid: checked,
                                                installments: checked ? 1 : prev.installments,
                                            }));
                                        }}
                                        className="h-4 w-4 rounded border-slate-300 text-artemis-600 focus:ring-artemis-500"
                                    />
                                    <span>
                                        Marcar como já {isPayable ? 'pago' : 'recebido'} hoje (entra imediatamente no
                                        Fluxo de Caixa realizado)
                                    </span>
                                </label>
                            </div>
                        </>
                    )}

                    <div className="sm:col-span-2">
                        <Input
                            label="Observações"
                            name="notes"
                            maxLength={2000}
                            placeholder="Número do boleto, conta bancária, referência..."
                            value={form.data.notes}
                            onChange={(e) => form.setData('notes', e.target.value)}
                            error={form.errors.notes}
                        />
                    </div>
                </div>

                {previewInstallments.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                            Prévia das {previewInstallments.length} parcelas (soma exata:{' '}
                            {formatBRL(form.data.amount_cents)})
                        </p>
                        <div className="grid max-h-36 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
                            {previewInstallments.map((part) => (
                                <div
                                    key={part.number}
                                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                                >
                                    <span className="font-medium text-slate-500">
                                        {part.number}/{previewInstallments.length}
                                    </span>{' '}
                                    <span className="font-semibold text-slate-900">{formatBRL(part.amountCents)}</span>
                                    <p className="text-[11px] text-slate-400">{formatDateBR(part.dueDate)}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </form>
        </Modal>
    );
}
