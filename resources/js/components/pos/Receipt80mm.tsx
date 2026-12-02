import { formatBRL, formatDateTimeBR, formatDocument, formatQty, paymentMethodLabel } from '@/lib/format';
import type { Sale, SaleItem, SalePayment } from '@/types/erp';

export interface ReceiptCompanyInfo {
    trade_name: string;
    legal_name: string;
    cnpj: string;
    state_registration: string | null;
    phone: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zip_code: string | null;
    receipt_footer: string;
    timezone: string;
}

export interface ReceiptCustomerInfo {
    id: number;
    name: string;
    document: string | null;
}

export interface ReceiptPayload {
    sale: Sale;
    items: SaleItem[];
    payments: SalePayment[];
    operator_name: string;
    register_code: string;
    register_name: string;
    customer: ReceiptCustomerInfo | null;
    company: ReceiptCompanyInfo;
}

export interface Receipt80mmProps {
    receipt: ReceiptPayload;
    className?: string;
}

export function Receipt80mm({ receipt, className = '' }: Receipt80mmProps) {
    const { sale, items, payments, operator_name, register_code, customer, company } = receipt;
    const cityLine = [company.city, company.state].filter(Boolean).join(' / ');
    const addressFull = [company.address, cityLine, company.zip_code ? `CEP ${company.zip_code}` : null]
        .filter(Boolean)
        .join(' — ');

    return (
        <div
            className={`receipt-80mm mx-auto rounded-lg border border-slate-200 p-4 text-black shadow-xs ${className}`}
            data-testid="receipt-80mm"
        >
            {/* Header */}
            <div className="border-b border-dashed border-slate-400 pb-2 text-center">
                <p className="text-sm font-bold uppercase tracking-tight">{company.trade_name}</p>
                <p className="text-[10px]">{company.legal_name}</p>
                <p className="text-[10px]">
                    CNPJ: {formatDocument(company.cnpj)}
                    {company.state_registration ? ` | IE: ${company.state_registration}` : ''}
                </p>
                {addressFull && <p className="mt-0.5 text-[10px]">{addressFull}</p>}
                {company.phone && <p className="text-[10px]">Tel: {company.phone}</p>}
            </div>

            {/* Title */}
            <div className="border-b border-dashed border-slate-400 py-2 text-center">
                <p className="font-bold uppercase">Cupom Não-Fiscal</p>
                <p className="text-[10px]">
                    Venda <span className="font-bold">{sale.code}</span>
                    {sale.status === 'cancelled' && ' — CANCELADA'}
                </p>
                <p className="text-[10px]">{formatDateTimeBR(sale.sold_at, company.timezone)}</p>
            </div>

            {/* Meta */}
            <div className="border-b border-dashed border-slate-400 py-1.5 text-[10px]">
                <div className="flex justify-between gap-2">
                    <span>Operador:</span>
                    <span className="truncate font-medium">{operator_name}</span>
                </div>
                <div className="flex justify-between gap-2">
                    <span>Caixa:</span>
                    <span className="font-medium">{register_code}</span>
                </div>
                <div className="flex justify-between gap-2">
                    <span>Cliente:</span>
                    <span className="truncate font-medium">{customer ? customer.name : 'Consumidor Final'}</span>
                </div>
                {customer?.document && (
                    <div className="flex justify-between gap-2">
                        <span>CPF/CNPJ:</span>
                        <span>{formatDocument(customer.document)}</span>
                    </div>
                )}
            </div>

            {/* Items */}
            <div className="border-b border-dashed border-slate-400 py-2">
                <div className="mb-1 flex justify-between text-[10px] font-bold uppercase">
                    <span>Item / Qtd x Unit</span>
                    <span>Total</span>
                </div>
                <div className="space-y-1.5">
                    {items.map((item, idx) => (
                        <div key={item.id ?? `${item.product_id}-${idx}`} className="text-[10px]">
                            <p className="font-semibold">
                                {String(idx + 1).padStart(2, '0')}. {item.product_name}
                            </p>
                            <div className="flex justify-between gap-2 tabular-nums">
                                <span className="text-slate-700">
                                    {item.product_sku} | {formatQty(item.quantity_milli, item.unit)} x{' '}
                                    {formatBRL(item.unit_price_cents)}
                                </span>
                                <span className="font-semibold">{formatBRL(item.line_total_cents)}</span>
                            </div>
                            {item.discount_cents > 0 && (
                                <div className="flex justify-between text-[10px] text-slate-600 tabular-nums">
                                    <span>Desc. item</span>
                                    <span>-{formatBRL(item.discount_cents)}</span>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            {/* Totals */}
            <div className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px] tabular-nums">
                <div className="flex justify-between">
                    <span>
                        Subtotal ({items.length} {items.length === 1 ? 'item' : 'itens'})
                    </span>
                    <span>{formatBRL(sale.subtotal_cents)}</span>
                </div>
                {sale.discount_cents > 0 && (
                    <div className="flex justify-between">
                        <span>Descontos</span>
                        <span>-{formatBRL(sale.discount_cents)}</span>
                    </div>
                )}
                <div className="flex justify-between pt-1 text-xs font-bold">
                    <span>TOTAL A PAGAR</span>
                    <span>{formatBRL(sale.total_cents)}</span>
                </div>
            </div>

            {/* Payments */}
            <div className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[10px] tabular-nums">
                <p className="mb-1 font-bold uppercase">Formas de Pagamento</p>
                {payments.map((pm, idx) => (
                    <div key={pm.id ?? `${pm.method}-${idx}`} className="flex justify-between gap-2">
                        <span>
                            {paymentMethodLabel(pm.method)}
                            {pm.installments > 1 ? ` (${pm.installments}x)` : ''}
                        </span>
                        <span>{formatBRL(pm.amount_cents)}</span>
                    </div>
                ))}
                <div className="mt-1 flex justify-between border-t border-dotted border-slate-300 pt-1 font-semibold">
                    <span>Total Pago</span>
                    <span>{formatBRL(sale.paid_cents)}</span>
                </div>
                {sale.change_cents > 0 && (
                    <div className="flex justify-between font-bold">
                        <span>Troco</span>
                        <span>{formatBRL(sale.change_cents)}</span>
                    </div>
                )}
            </div>

            {sale.status === 'cancelled' && sale.cancel_reason && (
                <div className="border-b border-dashed border-slate-400 py-1.5 text-[10px]">
                    <p className="font-bold uppercase">Motivo do Cancelamento:</p>
                    <p>{sale.cancel_reason}</p>
                </div>
            )}

            {/* Footer */}
            <div className="pt-2 text-center text-[10px]">
                <p className="whitespace-pre-line">{company.receipt_footer}</p>
                <p className="mt-1 text-[9px] text-slate-600">Artemis ERP + PDV</p>
            </div>
        </div>
    );
}
