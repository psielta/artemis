import { AlertCircle, Banknote, CheckCircle2, CreditCard, Plus, QrCode, Trash2, UserCheck, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Modal, MoneyInput, Select } from '@/components/ui';
import { formatBRL, paymentMethodLabel } from '@/lib/format';
import type { PosPaymentMethod } from '@/types/erp';

export interface PosCustomerOption {
    id: number;
    person_type: 'PF' | 'PJ';
    name: string;
    document: string | null;
    phone: string | null;
    credit_limit_cents: number;
    open_receivables_cents: number;
    available_credit_cents: number;
}

export interface PaymentEntryDraft {
    id: string;
    method: PosPaymentMethod;
    amount_cents: number;
    installments: number;
}

export interface PaymentModalProps {
    open: boolean;
    onClose: () => void;
    totalCents: number;
    customer: PosCustomerOption | null;
    submitting: boolean;
    errorMessage: string | null;
    onConfirm: (payments: { method: PosPaymentMethod; amount_cents: number; installments: number }[]) => void;
}

interface MethodMeta {
    key: PosPaymentMethod;
    shortcut: string;
    label: string;
    icon: typeof Banknote;
    allowsInstallments: boolean;
}

const METHODS: MethodMeta[] = [
    { key: 'dinheiro', shortcut: '1', label: 'Dinheiro', icon: Banknote, allowsInstallments: false },
    { key: 'pix', shortcut: '2', label: 'PIX', icon: QrCode, allowsInstallments: false },
    { key: 'cartao_debito', shortcut: '3', label: 'Débito', icon: CreditCard, allowsInstallments: false },
    { key: 'cartao_credito', shortcut: '4', label: 'Crédito', icon: CreditCard, allowsInstallments: true },
    { key: 'crediario', shortcut: '5', label: 'Crediário', icon: Wallet, allowsInstallments: true },
];

const QUICK_CASH_ADDITIONS = [
    { label: '+R$ 10', cents: 1000 },
    { label: '+R$ 20', cents: 2000 },
    { label: '+R$ 50', cents: 5000 },
    { label: '+R$ 100', cents: 10000 },
];

export function PaymentModal({
    open,
    onClose,
    totalCents,
    customer,
    submitting,
    errorMessage,
    onConfirm,
}: PaymentModalProps) {
    const [method, setMethod] = useState<PosPaymentMethod>('dinheiro');
    const [amountCents, setAmountCents] = useState<number>(totalCents);
    const [installments, setInstallments] = useState<number>(1);
    const [entries, setEntries] = useState<PaymentEntryDraft[]>([]);
    const [localError, setLocalError] = useState<string | null>(null);

    const addedTotalCents = useMemo(() => entries.reduce((sum, item) => sum + item.amount_cents, 0), [entries]);
    const addedNonCashCents = useMemo(
        () => entries.filter((e) => e.method !== 'dinheiro').reduce((sum, item) => sum + item.amount_cents, 0),
        [entries],
    );
    const addedCrediarioCents = useMemo(
        () => entries.filter((e) => e.method === 'crediario').reduce((sum, item) => sum + item.amount_cents, 0),
        [entries],
    );
    const remainingCents = Math.max(0, totalCents - addedTotalCents);

    useEffect(() => {
        if (open) {
            setEntries([]);
            setMethod('dinheiro');
            setAmountCents(totalCents);
            setInstallments(1);
            setLocalError(null);
        }
    }, [open, totalCents]);

    useEffect(() => {
        if (!open) {
            return;
        }
        function onKeyDown(event: KeyboardEvent) {
            const target = event.target as HTMLElement | null;
            const isTyping =
                target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

            if (!isTyping || event.altKey) {
                const found = METHODS.find((m) => m.shortcut === event.key);
                if (found) {
                    event.preventDefault();
                    selectMethod(found.key);
                }
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [open, remainingCents]);

    function selectMethod(next: PosPaymentMethod) {
        setMethod(next);
        setInstallments(1);
        setLocalError(null);
        if (remainingCents > 0) {
            setAmountCents(remainingCents);
        }
    }

    function validateDraftEntry(targetMethod: PosPaymentMethod, valueCents: number): string | null {
        if (valueCents <= 0) {
            return 'Informe um valor maior que zero.';
        }
        if (targetMethod !== 'dinheiro' && addedNonCashCents + valueCents > totalCents) {
            return 'Pagamentos em PIX, Cartão ou Crediário não podem exceder o valor restante (sem troco).';
        }
        if (targetMethod === 'dinheiro' && addedNonCashCents >= totalCents) {
            return 'O valor já informado em outras formas já cobre o total da venda.';
        }
        if (targetMethod === 'crediario') {
            if (!customer) {
                return 'Selecione um cliente antes de lançar pagamento no Crediário.';
            }
            if (addedCrediarioCents + valueCents > customer.available_credit_cents) {
                return `Limite de crédito insuficiente. Disponível: ${formatBRL(customer.available_credit_cents)}.`;
            }
        }
        return null;
    }

    function handleAddEntry() {
        const err = validateDraftEntry(method, amountCents);
        if (err) {
            setLocalError(err);
            return;
        }

        const nextEntry: PaymentEntryDraft = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            method,
            amount_cents: amountCents,
            installments: method === 'cartao_credito' || method === 'crediario' ? installments : 1,
        };

        const nextEntries = [...entries, nextEntry];
        setEntries(nextEntries);
        setLocalError(null);

        const nextSum = nextEntries.reduce((s, e) => s + e.amount_cents, 0);
        const nextRemaining = Math.max(0, totalCents - nextSum);
        setAmountCents(nextRemaining);
        setInstallments(1);
    }

    function handleRemoveEntry(id: string) {
        const nextEntries = entries.filter((e) => e.id !== id);
        setEntries(nextEntries);
        setLocalError(null);
        const nextSum = nextEntries.reduce((s, e) => s + e.amount_cents, 0);
        setAmountCents(Math.max(0, totalCents - nextSum));
    }

    const effectiveEntries = useMemo(() => {
        if (entries.length > 0 && addedTotalCents >= totalCents) {
            return entries;
        }
        if (entries.length === 0 && amountCents > 0) {
            return [
                {
                    id: 'single',
                    method,
                    amount_cents: amountCents,
                    installments: method === 'cartao_credito' || method === 'crediario' ? installments : 1,
                },
            ];
        }
        return entries;
    }, [entries, addedTotalCents, totalCents, method, amountCents, installments]);

    const effectivePaidCents = effectiveEntries.reduce((s, e) => s + e.amount_cents, 0);
    const effectiveNonCashCents = effectiveEntries
        .filter((e) => e.method !== 'dinheiro')
        .reduce((s, e) => s + e.amount_cents, 0);
    const effectiveCashCents = effectiveEntries
        .filter((e) => e.method === 'dinheiro')
        .reduce((s, e) => s + e.amount_cents, 0);
    const effectiveChangeCents = Math.max(0, effectivePaidCents - totalCents);
    const effectiveRemainingCents = Math.max(0, totalCents - effectivePaidCents);

    const canSubmit =
        !submitting &&
        effectiveEntries.length > 0 &&
        effectivePaidCents >= totalCents &&
        effectiveNonCashCents <= totalCents &&
        !(effectiveCashCents > 0 && effectiveNonCashCents >= totalCents);

    function handleConfirm() {
        setLocalError(null);
        let payload = entries;
        if (entries.length === 0) {
            const err = validateDraftEntry(method, amountCents);
            if (err) {
                setLocalError(err);
                return;
            }
            payload = [
                {
                    id: 'direct',
                    method,
                    amount_cents: amountCents,
                    installments: method === 'cartao_credito' || method === 'crediario' ? installments : 1,
                },
            ];
        }

        const totalPaid = payload.reduce((s, e) => s + e.amount_cents, 0);
        if (totalPaid < totalCents) {
            setLocalError(`Faltam ${formatBRL(totalCents - totalPaid)} para completar o pagamento.`);
            return;
        }

        const nonCash = payload.filter((e) => e.method !== 'dinheiro').reduce((s, e) => s + e.amount_cents, 0);
        if (nonCash > totalCents) {
            setLocalError('Pagamentos que não são em dinheiro não podem exceder o total da venda.');
            return;
        }

        const crediarioTotal = payload.filter((e) => e.method === 'crediario').reduce((s, e) => s + e.amount_cents, 0);
        if (crediarioTotal > 0) {
            if (!customer) {
                setLocalError('Selecione um cliente ativo para vendas no Crediário.');
                return;
            }
            if (crediarioTotal > customer.available_credit_cents) {
                setLocalError(
                    `Limite de crédito insuficiente. Disponível: ${formatBRL(customer.available_credit_cents)}.`,
                );
                return;
            }
        }

        onConfirm(
            payload.map((p) => ({
                method: p.method,
                amount_cents: p.amount_cents,
                installments: p.installments,
            })),
        );
    }

    const activeMeta = METHODS.find((m) => m.key === method) ?? METHODS[0];
    const displayError = localError ?? errorMessage;

    return (
        <Modal
            open={open}
            onClose={onClose}
            title="Finalizar Pagamento"
            description="Combine uma ou mais formas de pagamento. Atalhos: teclas 1 a 5."
            size="lg"
            footer={
                <>
                    <Button variant="outline" onClick={onClose} disabled={submitting}>
                        Cancelar (ESC)
                    </Button>
                    <Button
                        variant="primary"
                        size="lg"
                        loading={submitting}
                        disabled={!canSubmit}
                        onClick={handleConfirm}
                    >
                        <CheckCircle2 className="h-4 w-4" />
                        Confirmar Venda ({formatBRL(totalCents)})
                    </Button>
                </>
            }
        >
            <div className="space-y-5">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 tabular-nums">
                    <div>
                        <p className="text-xs font-medium text-slate-500">Total da Venda</p>
                        <p className="mt-0.5 text-xl font-bold text-slate-900">{formatBRL(totalCents)}</p>
                    </div>
                    <div>
                        <p className="text-xs font-medium text-slate-500">
                            {effectiveRemainingCents > 0 ? 'Falta Pagar' : 'Total Informado'}
                        </p>
                        <p
                            className={`mt-0.5 text-xl font-bold ${
                                effectiveRemainingCents > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                        >
                            {effectiveRemainingCents > 0
                                ? formatBRL(effectiveRemainingCents)
                                : formatBRL(effectivePaidCents)}
                        </p>
                    </div>
                    <div className="text-right">
                        <p className="text-xs font-medium text-slate-500">Troco (Dinheiro)</p>
                        <p
                            className={`mt-0.5 text-xl font-bold ${
                                effectiveChangeCents > 0 ? 'text-artemis-700' : 'text-slate-400'
                            }`}
                        >
                            {formatBRL(effectiveChangeCents)}
                        </p>
                    </div>
                </div>

                {/* Method Selector */}
                <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Forma de Pagamento
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {METHODS.map((m) => {
                            const Icon = m.icon;
                            const selected = method === m.key;
                            return (
                                <button
                                    key={m.key}
                                    type="button"
                                    onClick={() => selectMethod(m.key)}
                                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-semibold transition-all ${
                                        selected
                                            ? 'border-artemis-600 bg-artemis-50 text-artemis-800 ring-2 ring-artemis-500/20'
                                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                                    }`}
                                >
                                    <div className="flex w-full items-center justify-between">
                                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">
                                            {m.shortcut}
                                        </span>
                                        <Icon
                                            className={`h-4 w-4 ${selected ? 'text-artemis-600' : 'text-slate-400'}`}
                                        />
                                    </div>
                                    <span className="mt-0.5">{m.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Crediario Customer Credit Banner */}
                {method === 'crediario' && (
                    <div
                        className={`rounded-lg border p-3 text-sm ${
                            customer
                                ? 'border-blue-200 bg-blue-50 text-blue-900'
                                : 'border-rose-200 bg-rose-50 text-rose-900'
                        }`}
                    >
                        {customer ? (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                    <UserCheck className="h-4 w-4 text-blue-600" />
                                    <span className="font-semibold">{customer.name}</span>
                                </div>
                                <div className="flex items-center gap-3 text-xs tabular-nums">
                                    <span>Limite: {formatBRL(customer.credit_limit_cents)}</span>
                                    <span>Em aberto: {formatBRL(customer.open_receivables_cents)}</span>
                                    <Badge tone={customer.available_credit_cents >= amountCents ? 'emerald' : 'rose'}>
                                        Disponível: {formatBRL(customer.available_credit_cents)}
                                    </Badge>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 font-medium">
                                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                                <span>
                                    Nenhum cliente selecionado. Feche este modal e selecione um cliente no carrinho para
                                    vender no Crediário.
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Amount & Installments Form */}
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                        <div className={activeMeta.allowsInstallments ? 'sm:col-span-5' : 'sm:col-span-8'}>
                            <MoneyInput
                                label={`Valor em ${activeMeta.label}`}
                                valueCents={amountCents}
                                onChangeCents={(val) => {
                                    setAmountCents(val);
                                    setLocalError(null);
                                }}
                            />
                        </div>

                        {activeMeta.allowsInstallments && (
                            <div className="sm:col-span-3">
                                <Select
                                    label="Parcelas"
                                    value={String(installments)}
                                    onChange={(e) => setInstallments(Number(e.target.value))}
                                    options={Array.from({ length: 12 }, (_, i) => {
                                        const n = i + 1;
                                        const each = amountCents > 0 ? Math.floor(amountCents / n) : 0;
                                        return {
                                            value: n,
                                            label: n === 1 ? '1x (à vista)' : `${n}x (~${formatBRL(each)})`,
                                        };
                                    })}
                                />
                            </div>
                        )}

                        <div className="sm:col-span-4">
                            <Button
                                variant="secondary"
                                className="w-full"
                                disabled={amountCents <= 0 || remainingCents === 0}
                                onClick={handleAddEntry}
                            >
                                <Plus className="h-4 w-4" />
                                Adicionar Forma
                            </Button>
                        </div>
                    </div>

                    {/* Quick Cash Buttons */}
                    {method === 'dinheiro' && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            <span className="text-xs font-medium text-slate-500">Atalhos dinheiro:</span>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setAmountCents(remainingCents > 0 ? remainingCents : totalCents)}
                            >
                                Exato ({formatBRL(remainingCents > 0 ? remainingCents : totalCents)})
                            </Button>
                            {QUICK_CASH_ADDITIONS.map((btn) => (
                                <Button
                                    key={btn.cents}
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setAmountCents((prev) => prev + btn.cents)}
                                >
                                    {btn.label}
                                </Button>
                            ))}
                        </div>
                    )}
                </div>

                {/* Added Payment Lines */}
                {entries.length > 0 && (
                    <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Pagamentos Adicionados ({entries.length})
                        </p>
                        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                            {entries.map((entry) => (
                                <div key={entry.id} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                                    <div className="flex items-center gap-2">
                                        <Badge tone={entry.method === 'dinheiro' ? 'emerald' : 'blue'}>
                                            {paymentMethodLabel(entry.method)}
                                        </Badge>
                                        {entry.installments > 1 && (
                                            <span className="text-xs text-slate-500">{entry.installments}x</span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3 tabular-nums">
                                        <span className="font-semibold text-slate-900">
                                            {formatBRL(entry.amount_cents)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveEntry(entry.id)}
                                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                            aria-label="Remover forma de pagamento"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {displayError && (
                    <div
                        role="alert"
                        className="flex items-center gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
                    >
                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                        <span>{displayError}</span>
                    </div>
                )}
            </div>
        </Modal>
    );
}
