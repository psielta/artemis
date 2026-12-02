import { useForm } from '@inertiajs/react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, SlidersHorizontal } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Button, Input, Modal, MoneyInput, QtyInput, Select } from '@/components/ui';
import { formatQty } from '@/lib/format';
import type { Unit } from '@/types/erp';

export interface ProductMovementOption {
    id: number;
    sku: string;
    name: string;
    unit: Unit;
    stock_milli: number;
    cost_price_cents: number;
    active: boolean;
}

type ManualType = 'entrada' | 'saida' | 'ajuste';
type AdjustmentMode = 'target' | 'delta';

export interface StockMovementModalProps {
    open: boolean;
    onClose: () => void;
    products: ProductMovementOption[];
    initialProductId?: number | null;
    allowNegativeStock: boolean;
}

interface MovementFormData {
    product_id: number;
    movement_type: ManualType;
    quantity_milli: number | null;
    new_balance_milli: number | null;
    unit_cost_cents: number | null;
    document_number: string;
    reason: string;
}

export function StockMovementModal({
    open,
    onClose,
    products,
    initialProductId,
    allowNegativeStock,
}: StockMovementModalProps) {
    const activeProducts = products.filter((p) => p.active);
    const defaultProduct =
        activeProducts.find((p) => p.id === initialProductId) ?? activeProducts[0] ?? products[0] ?? null;

    const [adjustmentMode, setAdjustmentMode] = useState<AdjustmentMode>('target');

    const form = useForm<MovementFormData>({
        product_id: defaultProduct?.id ?? 0,
        movement_type: 'entrada',
        quantity_milli: 1000,
        new_balance_milli: defaultProduct?.stock_milli ?? 0,
        unit_cost_cents: defaultProduct?.cost_price_cents ?? 0,
        document_number: '',
        reason: '',
    });

    useEffect(() => {
        if (!open) {
            return;
        }
        const target = activeProducts.find((p) => p.id === initialProductId) ?? activeProducts[0] ?? null;
        setAdjustmentMode('target');
        form.clearErrors();
        form.setData({
            product_id: target?.id ?? 0,
            movement_type: 'entrada',
            quantity_milli: target ? 1000 : 0,
            new_balance_milli: target?.stock_milli ?? 0,
            unit_cost_cents: target?.cost_price_cents ?? 0,
            document_number: '',
            reason: '',
        });
    }, [open, initialProductId]);

    const selectedProduct = products.find((p) => p.id === form.data.product_id) ?? defaultProduct;
    const unit: Unit = selectedProduct?.unit ?? 'UN';
    const currentStock = selectedProduct?.stock_milli ?? 0;

    let previewDelta = 0;
    if (form.data.movement_type === 'entrada') {
        previewDelta = form.data.quantity_milli ?? 0;
    } else if (form.data.movement_type === 'saida') {
        previewDelta = -(form.data.quantity_milli ?? 0);
    } else if (adjustmentMode === 'target') {
        previewDelta = (form.data.new_balance_milli ?? currentStock) - currentStock;
    } else {
        previewDelta = form.data.quantity_milli ?? 0;
    }

    const previewAfter = currentStock + previewDelta;
    const wouldBeNegativeDisallowed = previewAfter < 0 && !allowNegativeStock;

    function handleProductChange(productId: number) {
        const nextProduct = products.find((p) => p.id === productId);
        form.setData({
            ...form.data,
            product_id: productId,
            quantity_milli: form.data.movement_type === 'ajuste' ? 0 : 1000,
            new_balance_milli: nextProduct?.stock_milli ?? 0,
            unit_cost_cents: nextProduct?.cost_price_cents ?? 0,
        });
    }

    function handleTypeChange(nextType: ManualType) {
        form.clearErrors('quantity_milli', 'new_balance_milli');
        form.setData({
            ...form.data,
            movement_type: nextType,
            quantity_milli: nextType === 'ajuste' ? 0 : 1000,
            new_balance_milli: currentStock,
        });
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => {
            if (data.movement_type === 'ajuste') {
                return {
                    ...data,
                    quantity_milli: adjustmentMode === 'delta' ? data.quantity_milli : null,
                    new_balance_milli: adjustmentMode === 'target' ? data.new_balance_milli : null,
                };
            }
            return {
                ...data,
                new_balance_milli: null,
            };
        });

        form.post('/estoque/movimentacoes', {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onClose();
            },
        });
    }

    return (
        <Modal
            open={open}
            onClose={onClose}
            title="Nova Movimentação de Estoque"
            description="Registre entradas, saídas ou ajustes manuais com rastreabilidade completa no ledger."
            size="lg"
            footer={
                <>
                    <Button variant="outline" onClick={onClose} disabled={form.processing}>
                        Cancelar
                    </Button>
                    <Button
                        type="submit"
                        form="stock-movement-form"
                        loading={form.processing}
                        disabled={activeProducts.length === 0 || !selectedProduct}
                    >
                        Confirmar Movimentação
                    </Button>
                </>
            }
        >
            {activeProducts.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                    Nenhum produto ativo disponível para movimentação. Cadastre ou ative um produto primeiro.
                </div>
            ) : (
                <form id="stock-movement-form" onSubmit={handleSubmit} className="space-y-4">
                    <Select
                        label="Produto"
                        name="product_id"
                        required
                        value={String(form.data.product_id)}
                        onChange={(event) => handleProductChange(Number(event.target.value))}
                        error={form.errors.product_id}
                        options={activeProducts.map((p) => ({
                            value: p.id,
                            label: `${p.name} (${p.sku}) — Saldo: ${formatQty(p.stock_milli, p.unit)}`,
                        }))}
                    />

                    <div>
                        <span className="mb-1.5 block text-sm font-medium text-slate-700">
                            Tipo de Movimentação <span className="text-rose-600">*</span>
                        </span>
                        <div className="grid grid-cols-3 gap-2">
                            <button
                                type="button"
                                onClick={() => handleTypeChange('entrada')}
                                className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                                    form.data.movement_type === 'entrada'
                                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/20'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <ArrowUpRight className="h-4 w-4 text-emerald-600" />
                                Entrada
                            </button>
                            <button
                                type="button"
                                onClick={() => handleTypeChange('saida')}
                                className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                                    form.data.movement_type === 'saida'
                                        ? 'border-rose-600 bg-rose-50 text-rose-800 ring-1 ring-rose-600/20'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <ArrowDownRight className="h-4 w-4 text-rose-600" />
                                Saída
                            </button>
                            <button
                                type="button"
                                onClick={() => handleTypeChange('ajuste')}
                                className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                                    form.data.movement_type === 'ajuste'
                                        ? 'border-amber-600 bg-amber-50 text-amber-900 ring-1 ring-amber-600/20'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                            >
                                <SlidersHorizontal className="h-4 w-4 text-amber-600" />
                                Ajuste
                            </button>
                        </div>
                        {form.errors.movement_type && (
                            <p className="mt-1 text-xs font-medium text-rose-600">{form.errors.movement_type}</p>
                        )}
                    </div>

                    {form.data.movement_type === 'ajuste' && (
                        <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-1.5 text-xs">
                            <button
                                type="button"
                                onClick={() => setAdjustmentMode('target')}
                                className={`flex-1 rounded-md px-3 py-1.5 font-medium transition-colors ${
                                    adjustmentMode === 'target'
                                        ? 'bg-white text-slate-900 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                Informar Novo Saldo (Inventário)
                            </button>
                            <button
                                type="button"
                                onClick={() => setAdjustmentMode('delta')}
                                className={`flex-1 rounded-md px-3 py-1.5 font-medium transition-colors ${
                                    adjustmentMode === 'delta'
                                        ? 'bg-white text-slate-900 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                }`}
                            >
                                Informar Diferença (+/-)
                            </button>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {form.data.movement_type === 'ajuste' && adjustmentMode === 'target' ? (
                            <QtyInput
                                label="Novo Saldo Contado"
                                name="new_balance_milli"
                                unit={unit}
                                allowNegative={allowNegativeStock}
                                required
                                valueMilli={form.data.new_balance_milli ?? currentStock}
                                onChangeMilli={(milli) => form.setData('new_balance_milli', milli)}
                                error={form.errors.new_balance_milli ?? form.errors.quantity_milli}
                                hint={
                                    unit === 'UN' || unit === 'CX'
                                        ? `Unidade ${unit} aceita apenas números inteiros.`
                                        : `Unidade ${unit} aceita até 3 casas decimais.`
                                }
                            />
                        ) : (
                            <QtyInput
                                label={
                                    form.data.movement_type === 'ajuste' ? 'Diferença do Ajuste (+/-)' : 'Quantidade'
                                }
                                name="quantity_milli"
                                unit={unit}
                                allowNegative={form.data.movement_type === 'ajuste'}
                                required
                                valueMilli={form.data.quantity_milli ?? 0}
                                onChangeMilli={(milli) => form.setData('quantity_milli', milli)}
                                error={form.errors.quantity_milli}
                                hint={
                                    unit === 'UN' || unit === 'CX'
                                        ? `Unidade ${unit} aceita apenas números inteiros.`
                                        : `Unidade ${unit} aceita até 3 casas decimais.`
                                }
                            />
                        )}

                        <MoneyInput
                            label="Custo Unitário"
                            name="unit_cost_cents"
                            valueCents={form.data.unit_cost_cents ?? 0}
                            onChangeCents={(cents) => form.setData('unit_cost_cents', cents)}
                            error={form.errors.unit_cost_cents}
                            hint="Registrado no histórico da movimentação."
                        />
                    </div>

                    {/* Live Balance Preview */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                        <div className="grid grid-cols-3 gap-3 text-center">
                            <div>
                                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                                    Saldo Atual
                                </p>
                                <p className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                                    {formatQty(currentStock, unit)}
                                </p>
                            </div>
                            <div>
                                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                                    Variação
                                </p>
                                <p
                                    className={`mt-0.5 text-sm font-bold tabular-nums ${
                                        previewDelta > 0
                                            ? 'text-emerald-700'
                                            : previewDelta < 0
                                              ? 'text-rose-700'
                                              : 'text-slate-500'
                                    }`}
                                >
                                    {previewDelta > 0 ? '+' : ''}
                                    {formatQty(previewDelta, unit)}
                                </p>
                            </div>
                            <div>
                                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                                    Saldo Previsto
                                </p>
                                <p
                                    className={`mt-0.5 text-sm font-semibold tabular-nums ${
                                        previewAfter < 0 ? 'text-rose-700' : 'text-slate-900'
                                    }`}
                                >
                                    {formatQty(previewAfter, unit)}
                                </p>
                            </div>
                        </div>

                        {wouldBeNegativeDisallowed && (
                            <div className="mt-2.5 flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                                Estoque negativo está bloqueado nas configurações da empresa.
                            </div>
                        )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                            label="Número do Documento"
                            name="document_number"
                            placeholder="Ex: NF-001245 ou INV-2026"
                            value={form.data.document_number}
                            onChange={(event) => form.setData('document_number', event.target.value)}
                            error={form.errors.document_number}
                        />
                        <Input
                            label="Motivo"
                            name="reason"
                            required
                            placeholder="Ex: Contagem de inventário, avaria, bonificação..."
                            value={form.data.reason}
                            onChange={(event) => form.setData('reason', event.target.value)}
                            error={form.errors.reason}
                        />
                    </div>
                </form>
            )}
        </Modal>
    );
}
