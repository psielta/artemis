import { useForm } from '@inertiajs/react';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, type FormEvent } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { formatBRL, formatDateBR, paymentMethodLabel } from '@/lib/format';
import type { FinancialEntry, PaymentMethod } from '@/types/erp';

const SETTLE_METHODS: PaymentMethod[] = [
    'pix',
    'dinheiro',
    'boleto',
    'transferencia',
    'cartao_debito',
    'cartao_credito',
];

export interface SettleEntryModalProps {
    entry: FinancialEntry | null;
    onClose: () => void;
}

export function SettleEntryModal({ entry, onClose }: SettleEntryModalProps) {
    const form = useForm<{
        payment_method: string;
        notes: string;
    }>({
        payment_method: entry?.payment_method ?? 'pix',
        notes: '',
    });

    useEffect(() => {
        if (!entry) {
            return;
        }
        form.clearErrors();
        form.setData({
            payment_method: entry.payment_method ?? 'pix',
            notes: '',
        });
    }, [entry]);

    if (!entry) {
        return null;
    }

    const isPayable = entry.entry_type === 'payable';

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        if (!entry) {
            return;
        }
        form.transform((data) => ({
            payment_method: data.payment_method || null,
            notes: data.notes.trim() || null,
        }));
        form.post(`/financeiro/lancamentos/${entry.id}/baixar`, {
            onSuccess: () => onClose(),
        });
    }

    return (
        <Modal
            open={Boolean(entry)}
            onClose={onClose}
            title={isPayable ? 'Confirmar Pagamento (Baixa)' : 'Confirmar Recebimento (Baixa)'}
            description="A baixa liquida o título no Fluxo de Caixa realizado de forma atômica."
            size="md"
            footer={
                <>
                    <Button variant="outline" onClick={onClose} disabled={form.processing}>
                        Cancelar
                    </Button>
                    <Button type="submit" form="settle-entry-form" loading={form.processing}>
                        <CheckCircle2 className="h-4 w-4" />
                        {isPayable ? 'Confirmar Pagamento' : 'Confirmar Recebimento'}
                    </Button>
                </>
            }
        >
            <form id="settle-entry-form" onSubmit={handleSubmit} className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm">
                    <p className="font-semibold text-slate-900">{entry.description}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>Vencimento: {formatDateBR(entry.due_date)}</span>
                        <span className="text-base font-bold text-slate-900 tabular-nums">
                            {formatBRL(entry.amount_cents)}
                        </span>
                    </div>
                </div>

                <Select
                    label="Meio de Liquidação"
                    name="payment_method"
                    required
                    value={form.data.payment_method}
                    onChange={(e) => form.setData('payment_method', e.target.value)}
                    error={form.errors.payment_method}
                    options={SETTLE_METHODS.map((method) => ({
                        value: method,
                        label: paymentMethodLabel(method),
                    }))}
                />

                <Input
                    label="Observação da baixa (opcional)"
                    name="notes"
                    placeholder="Comprovante, banco, observação..."
                    value={form.data.notes}
                    onChange={(e) => form.setData('notes', e.target.value)}
                    error={form.errors.notes}
                />
            </form>
        </Modal>
    );
}
