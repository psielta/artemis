import { Link, useForm, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    Barcode,
    CheckCircle2,
    CreditCard,
    Keyboard,
    Minus,
    Package,
    Percent,
    Plus,
    Printer,
    RotateCcw,
    Search,
    ShoppingCart,
    Trash2,
    User as UserIcon,
    UserPlus,
    Wallet,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PaymentModal, type PosCustomerOption } from '@/components/pos/PaymentModal';
import { Receipt80mm, type ReceiptPayload } from '@/components/pos/Receipt80mm';
import {
    QTY_SCALE,
    computeLineGrossCents,
    discountPercentBps,
    exceedsDiscountBps,
    isDiscreteUnit,
    isValidQuantityForUnit,
    parseOmniboxInput,
    posFetchJson,
} from '@/components/pos/posUtils';
import {
    Badge,
    Button,
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
    ConfirmDialog,
    EmptyState,
    Input,
    MoneyInput,
    Select,
} from '@/components/ui';
import AppLayout from '@/layouts/AppLayout';
import { formatBRL, formatBps, formatDateTimeBR, formatDocument, formatQty, parseQtyToMilli } from '@/lib/format';
import type { CashRegister, Category, PosPaymentMethod, Product, SharedPageProps } from '@/types/erp';

interface PdvOpenSession {
    id: number;
    cash_register_id: number;
    register_code: string;
    register_name: string;
    opened_at: string;
    opening_balance_cents: number;
    totals: {
        expected_cash_cents: number;
        expected_total_cents: number;
        completed_sales_count: number;
        completed_sales_total_cents: number;
    };
}

interface PosIndexProps {
    open_session: PdvOpenSession | null;
    available_registers: CashRegister[];
    categories: Category[];
    products: Product[];
}

interface CartItem {
    product: Product;
    quantity_milli: number;
    discount_cents: number;
}

interface FinalizeApiSuccess {
    receipt: ReceiptPayload;
    updated_stocks: { product_id: number; stock_milli: number }[];
}

interface ApiErrorBody {
    message?: string;
    errors?: Record<string, string[]>;
}

function extractErrorMessage(body: ApiErrorBody, fallback: string): string {
    if (body.errors) {
        const firstKey = Object.keys(body.errors)[0];
        if (firstKey && body.errors[firstKey]?.[0]) {
            return body.errors[firstKey][0];
        }
    }
    return body.message ?? fallback;
}

export default function PosIndex({
    open_session,
    available_registers,
    categories,
    products: initialProducts,
}: PosIndexProps) {
    const { auth, company } = usePage<SharedPageProps>().props;
    const user = auth.user;

    // Local product stock mirror so catalog updates instantaneously after each sale
    const [catalogProducts, setCatalogProducts] = useState<Product[]>(initialProducts);
    useEffect(() => {
        setCatalogProducts(initialProducts);
    }, [initialProducts]);

    // Quick Open Cash Session form (when operator has no open session)
    const openForm = useForm({
        cash_register_id: available_registers[0]?.id ? String(available_registers[0].id) : '',
        opening_balance_cents: 0,
        opening_notes: '',
        redirect_to: '/pdv',
    });

    // Omnibox & Category Grid State
    const omniboxRef = useRef<HTMLInputElement>(null);
    const globalDiscountRef = useRef<HTMLInputElement>(null);
    const [omniboxValue, setOmniboxValue] = useState('');
    const [omniboxResults, setOmniboxResults] = useState<Product[]>([]);
    const [omniboxOpen, setOmniboxOpen] = useState(false);
    const [omniboxHighlight, setOmniboxHighlight] = useState(0);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
    const [posNotice, setPosNotice] = useState<{ tone: 'emerald' | 'amber' | 'rose'; text: string } | null>(null);

    // Cart State
    const [cart, setCart] = useState<CartItem[]>([]);
    const [orderDiscountCents, setOrderDiscountCents] = useState(0);
    const [notes, setNotes] = useState('');
    const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

    // Customer Quick Selector State
    const [selectedCustomer, setSelectedCustomer] = useState<PosCustomerOption | null>(null);
    const [customerQuery, setCustomerQuery] = useState('');
    const [customerResults, setCustomerResults] = useState<PosCustomerOption[]>([]);
    const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);

    // Payment & Receipt State
    const [paymentModalOpen, setPaymentModalOpen] = useState(false);
    const [submittingSale, setSubmittingSale] = useState(false);
    const [saleError, setSaleError] = useState<string | null>(null);
    const [completedReceipt, setCompletedReceipt] = useState<ReceiptPayload | null>(null);

    // Auto-focus omnibox when session is open
    useEffect(() => {
        if (open_session && !paymentModalOpen && !completedReceipt) {
            omniboxRef.current?.focus();
        }
    }, [open_session, paymentModalOpen, completedReceipt]);

    // Dismiss inline PDV notice automatically after 4s
    useEffect(() => {
        if (!posNotice) {
            return;
        }
        const timer = window.setTimeout(() => setPosNotice(null), 4000);
        return () => window.clearTimeout(timer);
    }, [posNotice]);

    // Cart Totals (Zero Float BigInt arithmetic)
    const cartTotals = useMemo(() => {
        let subtotal = 0;
        let itemDiscounts = 0;
        for (const line of cart) {
            const gross = computeLineGrossCents(line.quantity_milli, line.product.sale_price_cents);
            subtotal += gross;
            itemDiscounts += Math.min(line.discount_cents, gross);
        }
        const totalDiscounts = itemDiscounts + orderDiscountCents;
        const total = Math.max(0, subtotal - totalDiscounts);
        return { subtotal, itemDiscounts, totalDiscounts, total };
    }, [cart, orderDiscountCents]);

    const isOperatorRole = user?.role === 'operador_caixa';
    const operatorDiscountExceeded =
        isOperatorRole &&
        exceedsDiscountBps(cartTotals.totalDiscounts, cartTotals.subtotal, company.max_operator_discount_bps);
    const appliedDiscountBps = discountPercentBps(cartTotals.totalDiscounts, cartTotals.subtotal);

    const addProductToCart = useCallback(
        (product: Product, qtyMilli: number) => {
            if (!isValidQuantityForUnit(product.unit, qtyMilli)) {
                setPosNotice({
                    tone: 'rose',
                    text: `Unidade ${product.unit} exige quantidade inteira maior que zero.`,
                });
                return;
            }

            setCart((prev) => {
                const existingIndex = prev.findIndex((i) => i.product.id === product.id);
                if (existingIndex >= 0) {
                    const updated = [...prev];
                    const nextQty = updated[existingIndex].quantity_milli + qtyMilli;
                    if (!company.allow_negative_stock && nextQty > product.stock_milli) {
                        setPosNotice({
                            tone: 'amber',
                            text: `Atenção: quantidade de "${product.name}" excede o estoque atual (${formatQty(product.stock_milli, product.unit)}).`,
                        });
                    }
                    updated[existingIndex] = {
                        ...updated[existingIndex],
                        product,
                        quantity_milli: nextQty,
                    };
                    return updated;
                }

                if (!company.allow_negative_stock && qtyMilli > product.stock_milli) {
                    setPosNotice({
                        tone: 'amber',
                        text: `Atenção: "${product.name}" tem estoque de ${formatQty(product.stock_milli, product.unit)}.`,
                    });
                }

                return [...prev, { product, quantity_milli: qtyMilli, discount_cents: 0 }];
            });
        },
        [company.allow_negative_stock],
    );

    // Live Omnibox Search
    useEffect(() => {
        if (!open_session) {
            return;
        }
        const parsed = parseOmniboxInput(omniboxValue);
        if (!parsed.query) {
            setOmniboxResults([]);
            setOmniboxOpen(false);
            return;
        }

        let cancelled = false;
        const timer = window.setTimeout(async () => {
            const res = await posFetchJson<Product[]>(`/pdv/produtos?q=${encodeURIComponent(parsed.query)}&limit=10`);
            if (!cancelled && res.ok && Array.isArray(res.data)) {
                setOmniboxResults(res.data);
                setOmniboxHighlight(0);
                setOmniboxOpen(true);
            }
        }, 120);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [omniboxValue, open_session]);

    // Live Customer Search
    useEffect(() => {
        if (!open_session || !customerDropdownOpen) {
            return;
        }
        let cancelled = false;
        const timer = window.setTimeout(async () => {
            const res = await posFetchJson<PosCustomerOption[]>(
                `/pdv/clientes?q=${encodeURIComponent(customerQuery.trim())}&limit=12`,
            );
            if (!cancelled && res.ok && Array.isArray(res.data)) {
                setCustomerResults(res.data);
            }
        }, 120);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [customerQuery, customerDropdownOpen, open_session]);

    // Global Keyboard Shortcuts (F2, F4, F8, ESC)
    useEffect(() => {
        if (!open_session) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === 'F2') {
                event.preventDefault();
                setPaymentModalOpen(false);
                setCompletedReceipt(null);
                omniboxRef.current?.focus();
                omniboxRef.current?.select();
                return;
            }

            if (event.key === 'F4') {
                event.preventDefault();
                if (!completedReceipt && cart.length > 0 && cartTotals.total > 0) {
                    setSaleError(null);
                    setPaymentModalOpen(true);
                }
                return;
            }

            if (event.key === 'F8') {
                event.preventDefault();
                if (!paymentModalOpen && !completedReceipt) {
                    globalDiscountRef.current?.focus();
                    globalDiscountRef.current?.select();
                }
                return;
            }

            if (event.key === 'Escape') {
                if (completedReceipt) {
                    event.preventDefault();
                    handleStartNewSale();
                    return;
                }
                if (paymentModalOpen) {
                    return; // PaymentModal handles its own ESC
                }
                if (omniboxOpen) {
                    setOmniboxOpen(false);
                    return;
                }
                if (customerDropdownOpen) {
                    setCustomerDropdownOpen(false);
                    return;
                }
                if (cart.length > 0) {
                    event.preventDefault();
                    setClearConfirmOpen(true);
                }
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        open_session,
        cart.length,
        cartTotals.total,
        paymentModalOpen,
        completedReceipt,
        omniboxOpen,
        customerDropdownOpen,
    ]);

    async function handleOmniboxSubmit() {
        const parsed = parseOmniboxInput(omniboxValue);
        if (!parsed.query) {
            return;
        }

        const qLower = parsed.query.toLowerCase();

        // 1. Check exact barcode or SKU in current results or catalog first
        const exactLocal =
            omniboxResults.find((p) => p.barcode?.toLowerCase() === qLower || p.sku.toLowerCase() === qLower) ??
            catalogProducts.find((p) => p.barcode?.toLowerCase() === qLower || p.sku.toLowerCase() === qLower);

        if (exactLocal) {
            addProductToCart(exactLocal, parsed.qtyMilli);
            setOmniboxValue('');
            setOmniboxOpen(false);
            omniboxRef.current?.focus();
            return;
        }

        // 2. If dropdown is open with highlighted item, pick it
        if (omniboxOpen && omniboxResults[omniboxHighlight]) {
            addProductToCart(omniboxResults[omniboxHighlight], parsed.qtyMilli);
            setOmniboxValue('');
            setOmniboxOpen(false);
            omniboxRef.current?.focus();
            return;
        }

        // 3. Fallback synchronous lookup (e.g., fast barcode scanner before debounce fires)
        const res = await posFetchJson<Product[]>(`/pdv/produtos?q=${encodeURIComponent(parsed.query)}&limit=10`);
        if (res.ok && Array.isArray(res.data) && res.data.length > 0) {
            const exactRemote = res.data.find(
                (p) => p.barcode?.toLowerCase() === qLower || p.sku.toLowerCase() === qLower,
            );
            if (exactRemote || res.data.length === 1) {
                addProductToCart(exactRemote ?? res.data[0], parsed.qtyMilli);
                setOmniboxValue('');
                setOmniboxOpen(false);
                omniboxRef.current?.focus();
                return;
            }
            setOmniboxResults(res.data);
            setOmniboxHighlight(0);
            setOmniboxOpen(true);
        } else {
            setPosNotice({ tone: 'rose', text: `Nenhum produto ativo encontrado para "${parsed.query}".` });
        }
    }

    function updateLineQty(productId: number, nextQtyMilli: number) {
        if (nextQtyMilli <= 0) {
            setCart((prev) => prev.filter((item) => item.product.id !== productId));
            return;
        }
        setCart((prev) =>
            prev.map((item) => {
                if (item.product.id !== productId) {
                    return item;
                }
                const normalized = isDiscreteUnit(item.product.unit)
                    ? Math.max(QTY_SCALE, Math.round(nextQtyMilli / QTY_SCALE) * QTY_SCALE)
                    : Math.max(1, nextQtyMilli);
                const maxGross = computeLineGrossCents(normalized, item.product.sale_price_cents);
                return {
                    ...item,
                    quantity_milli: normalized,
                    discount_cents: Math.min(item.discount_cents, maxGross),
                };
            }),
        );
    }

    function updateLineDiscount(productId: number, discountCents: number) {
        setCart((prev) =>
            prev.map((item) => {
                if (item.product.id !== productId) {
                    return item;
                }
                const gross = computeLineGrossCents(item.quantity_milli, item.product.sale_price_cents);
                const clamped = Math.max(0, Math.min(discountCents, gross));
                return { ...item, discount_cents: clamped };
            }),
        );
    }

    function removeLine(productId: number) {
        setCart((prev) => prev.filter((item) => item.product.id !== productId));
    }

    function resetCart() {
        setCart([]);
        setOrderDiscountCents(0);
        setNotes('');
        setSelectedCustomer(null);
        setSaleError(null);
        setClearConfirmOpen(false);
        omniboxRef.current?.focus();
    }

    function handleStartNewSale() {
        setCompletedReceipt(null);
        omniboxRef.current?.focus();
    }

    async function handleFinalizeSale(
        payments: { method: PosPaymentMethod; amount_cents: number; installments: number }[],
    ) {
        if (!open_session || cart.length === 0) {
            return;
        }
        setSubmittingSale(true);
        setSaleError(null);

        try {
            const res = await posFetchJson<FinalizeApiSuccess & ApiErrorBody>('/pdv/vendas', {
                method: 'POST',
                body: JSON.stringify({
                    cash_session_id: open_session.id,
                    customer_id: selectedCustomer?.id ?? null,
                    order_discount_cents: orderDiscountCents,
                    notes: notes.trim() || null,
                    items: cart.map((line) => ({
                        product_id: line.product.id,
                        quantity_milli: line.quantity_milli,
                        discount_cents: line.discount_cents,
                    })),
                    payments,
                }),
            });

            if (!res.ok) {
                setSaleError(extractErrorMessage(res.data, 'Não foi possível finalizar a venda.'));
                return;
            }

            // Update local stock counts immediately
            if (Array.isArray(res.data.updated_stocks) && res.data.updated_stocks.length > 0) {
                const stockMap = new Map(res.data.updated_stocks.map((u) => [u.product_id, u.stock_milli]));
                setCatalogProducts((prev) =>
                    prev.map((p) => (stockMap.has(p.id) ? { ...p, stock_milli: stockMap.get(p.id)! } : p)),
                );
            }

            setPaymentModalOpen(false);
            setCart([]);
            setOrderDiscountCents(0);
            setNotes('');
            setSelectedCustomer(null);
            setCompletedReceipt(res.data.receipt);
            setPosNotice({
                tone: 'emerald',
                text: `Venda ${res.data.receipt.sale.code} finalizada com sucesso!`,
            });
        } catch {
            setSaleError('Erro de comunicação com o servidor ao finalizar a venda.');
        } finally {
            setSubmittingSale(false);
        }
    }

    const filteredGridProducts = useMemo(() => {
        if (selectedCategoryId === null) {
            return catalogProducts;
        }
        return catalogProducts.filter((p) => p.category_id === selectedCategoryId);
    }, [catalogProducts, selectedCategoryId]);

    // Render Quick Open Cash Card when no open session exists
    if (!open_session) {
        return (
            <AppLayout
                title="PDV — Frente de Caixa"
                subtitle="Abra uma sessão de caixa para iniciar o atendimento"
                defaultCollapsed
            >
                <div className="mx-auto max-w-xl py-8">
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Abertura Rápida de Caixa</CardTitle>
                                <CardDescription>
                                    Selecione um terminal disponível e informe o fundo de troco inicial.
                                </CardDescription>
                            </div>
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-artemis-50 text-artemis-700">
                                <Wallet className="h-5 w-5" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            {available_registers.length === 0 ? (
                                <EmptyState
                                    icon={<Wallet className="h-6 w-6" />}
                                    title="Nenhum terminal livre disponível"
                                    description="Todos os terminais ativos já possuem sessões abertas ou não há caixas cadastrados."
                                    action={
                                        <Link href="/caixa">
                                            <Button variant="primary">Ir para Gestão de Caixa</Button>
                                        </Link>
                                    }
                                />
                            ) : (
                                <form
                                    className="space-y-4"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        openForm.post('/caixa/sessoes');
                                    }}
                                >
                                    <Select
                                        label="Terminal de Caixa"
                                        name="cash_register_id"
                                        required
                                        value={openForm.data.cash_register_id}
                                        onChange={(e) => openForm.setData('cash_register_id', e.target.value)}
                                        error={openForm.errors.cash_register_id}
                                        options={available_registers.map((r) => ({
                                            value: String(r.id),
                                            label: `${r.code} — ${r.name}`,
                                        }))}
                                    />

                                    <MoneyInput
                                        label="Fundo de Troco Inicial"
                                        name="opening_balance_cents"
                                        required
                                        valueCents={openForm.data.opening_balance_cents}
                                        onChangeCents={(cents) => openForm.setData('opening_balance_cents', cents)}
                                        error={openForm.errors.opening_balance_cents}
                                        hint="Valor em espécie disponível na gaveta ao abrir o caixa."
                                    />

                                    <Input
                                        label="Observações de Abertura (opcional)"
                                        name="opening_notes"
                                        value={openForm.data.opening_notes}
                                        onChange={(e) => openForm.setData('opening_notes', e.target.value)}
                                        placeholder="Ex.: Turno manhã, conferido com gerência"
                                        error={openForm.errors.opening_notes}
                                    />

                                    <div className="flex items-center justify-between pt-2">
                                        <Link
                                            href="/caixa"
                                            className="text-sm font-medium text-slate-600 hover:text-slate-900"
                                        >
                                            Ver gestão de caixas
                                        </Link>
                                        <Button type="submit" size="lg" loading={openForm.processing}>
                                            <ShoppingCart className="h-4 w-4" />
                                            Abrir Caixa e Iniciar PDV
                                        </Button>
                                    </div>
                                </form>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </AppLayout>
        );
    }

    return (
        <AppLayout
            title={`PDV — ${open_session.register_code}`}
            subtitle={`${open_session.register_name} • Aberto em ${formatDateTimeBR(open_session.opened_at, company.timezone)}`}
            defaultCollapsed
            fullBleed
            actions={
                <div className="flex items-center gap-2">
                    <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 xl:flex">
                        <Keyboard className="h-3.5 w-3.5 text-slate-400" />
                        <span>F2 Buscar</span>
                        <span>•</span>
                        <span>F8 Desconto</span>
                        <span>•</span>
                        <span>F4 Pagar</span>
                        <span>•</span>
                        <span>ESC Limpar</span>
                    </div>
                    <Link href={`/caixa/sessoes/${open_session.id}`}>
                        <Button variant="outline" size="sm">
                            <Wallet className="h-3.5 w-3.5" />
                            Caixa
                        </Button>
                    </Link>
                </div>
            }
        >
            {/* Main PDV Workspace (hidden on print when receipt modal is open) */}
            <div className="no-print flex h-[calc(100vh-4rem-2.5rem)] min-h-[600px] flex-col lg:flex-row">
                {/* LEFT COLUMN: Omnibox + Category Tabs + Product Grid */}
                <section className="flex min-w-0 flex-1 flex-col border-r border-slate-200 bg-slate-50/70">
                    {/* Omnibox Bar */}
                    <div className="border-b border-slate-200 bg-white p-3.5">
                        <div className="relative">
                            <div className="flex items-center gap-2">
                                <div className="relative flex-1">
                                    <Barcode className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-artemis-600" />
                                    <input
                                        ref={omniboxRef}
                                        type="text"
                                        data-testid="pdv-omnibox"
                                        value={omniboxValue}
                                        onChange={(e) => setOmniboxValue(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'ArrowDown' && omniboxOpen && omniboxResults.length > 0) {
                                                e.preventDefault();
                                                setOmniboxHighlight((prev) => (prev + 1) % omniboxResults.length);
                                            } else if (
                                                e.key === 'ArrowUp' &&
                                                omniboxOpen &&
                                                omniboxResults.length > 0
                                            ) {
                                                e.preventDefault();
                                                setOmniboxHighlight(
                                                    (prev) =>
                                                        (prev - 1 + omniboxResults.length) % omniboxResults.length,
                                                );
                                            } else if (e.key === 'Enter') {
                                                e.preventDefault();
                                                void handleOmniboxSubmit();
                                            }
                                        }}
                                        placeholder="Buscar produto, ler código de barras ou digitar qtd*código (ex: 2*7891000100103) — [F2]"
                                        className="h-12 w-full rounded-xl border-2 border-artemis-500 bg-white pl-11 pr-24 text-sm font-medium text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-artemis-600 focus:outline-none focus:ring-4 focus:ring-artemis-100"
                                    />
                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-artemis-50 px-2 py-0.5 text-[11px] font-bold text-artemis-700">
                                        F2
                                    </span>
                                </div>
                                <Button size="lg" className="h-12" onClick={() => void handleOmniboxSubmit()}>
                                    <Search className="h-4 w-4" />
                                    Adicionar
                                </Button>
                            </div>

                            {/* Live Omnibox Results Dropdown */}
                            {omniboxOpen && omniboxResults.length > 0 && (
                                <div className="absolute left-0 right-0 top-14 z-30 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                    {omniboxResults.map((prod, idx) => {
                                        const highlighted = idx === omniboxHighlight;
                                        return (
                                            <button
                                                key={prod.id}
                                                type="button"
                                                onMouseEnter={() => setOmniboxHighlight(idx)}
                                                onClick={() => {
                                                    const parsed = parseOmniboxInput(omniboxValue);
                                                    addProductToCart(prod, parsed.qtyMilli);
                                                    setOmniboxValue('');
                                                    setOmniboxOpen(false);
                                                    omniboxRef.current?.focus();
                                                }}
                                                className={`flex w-full items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5 text-left transition-colors last:border-b-0 ${
                                                    highlighted ? 'bg-artemis-50' : 'hover:bg-slate-50'
                                                }`}
                                            >
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-semibold text-slate-900">
                                                        {prod.name}
                                                    </p>
                                                    <p className="text-xs text-slate-500">
                                                        SKU: {prod.sku}
                                                        {prod.barcode ? ` • EAN: ${prod.barcode}` : ''} • Estoque:{' '}
                                                        {formatQty(prod.stock_milli, prod.unit)}
                                                    </p>
                                                </div>
                                                <div className="shrink-0 text-right tabular-nums">
                                                    <p className="text-sm font-bold text-artemis-700">
                                                        {formatBRL(prod.sale_price_cents)}
                                                    </p>
                                                    <p className="text-[11px] text-slate-500">/{prod.unit}</p>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {posNotice && (
                            <div
                                role="status"
                                className={`mt-2.5 flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium ${
                                    posNotice.tone === 'emerald'
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                        : posNotice.tone === 'amber'
                                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                                          : 'border-rose-200 bg-rose-50 text-rose-800'
                                }`}
                            >
                                <span>{posNotice.text}</span>
                                <button type="button" onClick={() => setPosNotice(null)} aria-label="Fechar aviso">
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Category Tabs */}
                    <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-3.5 py-2.5">
                        <button
                            type="button"
                            onClick={() => setSelectedCategoryId(null)}
                            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                selectedCategoryId === null
                                    ? 'bg-artemis-600 text-white shadow-xs'
                                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                        >
                            Todos ({catalogProducts.length})
                        </button>
                        {categories.map((cat) => (
                            <button
                                key={cat.id}
                                type="button"
                                onClick={() => setSelectedCategoryId(cat.id)}
                                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                                    selectedCategoryId === cat.id
                                        ? 'bg-artemis-600 text-white shadow-xs'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                }`}
                            >
                                {cat.name}
                            </button>
                        ))}
                    </div>

                    {/* Product Quick Grid */}
                    <div className="flex-1 overflow-y-auto p-3.5">
                        {filteredGridProducts.length === 0 ? (
                            <EmptyState
                                icon={<Package className="h-6 w-6" />}
                                title="Nenhum produto nesta categoria"
                                description="Selecione outra categoria ou use a busca rápida acima."
                            />
                        ) : (
                            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                                {filteredGridProducts.map((product) => {
                                    const outOfStock = product.stock_milli <= 0;
                                    const lowStock = !outOfStock && product.stock_milli <= product.min_stock_milli;
                                    return (
                                        <button
                                            key={product.id}
                                            type="button"
                                            onClick={() => addProductToCart(product, QTY_SCALE)}
                                            className={`group flex flex-col justify-between rounded-xl border bg-white p-3 text-left transition-all hover:border-artemis-400 hover:shadow-sm active:scale-[0.99] ${
                                                outOfStock ? 'border-rose-200/80 bg-rose-50/20' : 'border-slate-200'
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-start justify-between gap-1.5">
                                                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                                        {product.sku}
                                                    </span>
                                                    <Badge
                                                        tone={outOfStock ? 'rose' : lowStock ? 'amber' : 'emerald'}
                                                        className="shrink-0 text-[10px]"
                                                    >
                                                        {outOfStock
                                                            ? 'Zerado'
                                                            : formatQty(product.stock_milli, product.unit)}
                                                    </Badge>
                                                </div>
                                                <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-slate-900 group-hover:text-artemis-700">
                                                    {product.name}
                                                </p>
                                            </div>
                                            <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-2 tabular-nums">
                                                <span className="text-sm font-bold text-slate-900">
                                                    {formatBRL(product.sale_price_cents)}
                                                </span>
                                                <span className="text-[11px] font-medium text-slate-500">
                                                    / {product.unit}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </section>

                {/* RIGHT COLUMN: Customer + Cart + Totals + Checkout */}
                <aside className="flex w-full shrink-0 flex-col bg-white lg:w-[430px] xl:w-[470px]">
                    {/* Customer Quick Picker */}
                    <div className="border-b border-slate-200 p-3.5">
                        {selectedCustomer ? (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-artemis-200 bg-artemis-50/60 px-3 py-2">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <UserIcon className="h-3.5 w-3.5 shrink-0 text-artemis-700" />
                                        <p className="truncate text-xs font-bold text-slate-900">
                                            {selectedCustomer.name}
                                        </p>
                                    </div>
                                    <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                                        {selectedCustomer.document
                                            ? `${formatDocument(selectedCustomer.document)} • `
                                            : ''}
                                        Limite disp.:{' '}
                                        <span className="font-semibold text-artemis-800">
                                            {formatBRL(selectedCustomer.available_credit_cents)}
                                        </span>{' '}
                                        / {formatBRL(selectedCustomer.credit_limit_cents)}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedCustomer(null)}
                                    className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-rose-600"
                                    title="Remover cliente"
                                    aria-label="Remover cliente"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                        ) : (
                            <div className="relative">
                                <div className="flex items-center gap-2">
                                    <UserPlus className="h-4 w-4 shrink-0 text-slate-400" />
                                    <input
                                        type="text"
                                        data-testid="pdv-customer-search"
                                        value={customerQuery}
                                        onFocus={() => setCustomerDropdownOpen(true)}
                                        onChange={(e) => {
                                            setCustomerQuery(e.target.value);
                                            setCustomerDropdownOpen(true);
                                        }}
                                        placeholder="Vincular cliente (nome, CPF/CNPJ) — opcional"
                                        className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-artemis-500 focus:bg-white focus:outline-none"
                                    />
                                </div>

                                {customerDropdownOpen && (
                                    <div className="absolute left-0 right-0 top-10 z-30 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                                        <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
                                            <span>Clientes Ativos</span>
                                            <button
                                                type="button"
                                                onClick={() => setCustomerDropdownOpen(false)}
                                                className="text-slate-400 hover:text-slate-700"
                                            >
                                                Fechar
                                            </button>
                                        </div>
                                        {customerResults.length === 0 ? (
                                            <p className="px-3 py-3 text-xs text-slate-500">
                                                Nenhum cliente encontrado.
                                            </p>
                                        ) : (
                                            customerResults.map((c) => (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedCustomer(c);
                                                        setCustomerQuery('');
                                                        setCustomerDropdownOpen(false);
                                                    }}
                                                    className="flex w-full items-center justify-between gap-2 border-b border-slate-50 px-3 py-2 text-left text-xs hover:bg-artemis-50 last:border-b-0"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="truncate font-semibold text-slate-900">
                                                            {c.name}
                                                        </p>
                                                        {c.document && (
                                                            <p className="text-[11px] text-slate-500">
                                                                {formatDocument(c.document)}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <div className="shrink-0 text-right tabular-nums">
                                                        <p className="text-[11px] font-semibold text-artemis-700">
                                                            Disp: {formatBRL(c.available_credit_cents)}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400">
                                                            Lim: {formatBRL(c.credit_limit_cents)}
                                                        </p>
                                                    </div>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Cart Header */}
                    <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2">
                        <div className="flex items-center gap-2">
                            <ShoppingCart className="h-4 w-4 text-artemis-600" />
                            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                                Carrinho ({cart.length} {cart.length === 1 ? 'item' : 'itens'})
                            </h2>
                        </div>
                        {cart.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setClearConfirmOpen(true)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 hover:text-rose-700"
                            >
                                <RotateCcw className="h-3 w-3" />
                                Limpar (ESC)
                            </button>
                        )}
                    </div>

                    {/* Cart Items List */}
                    <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                        {cart.length === 0 ? (
                            <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                    <ShoppingCart className="h-6 w-6" />
                                </div>
                                <p className="mt-3 text-sm font-semibold text-slate-700">Carrinho vazio</p>
                                <p className="mt-1 text-xs text-slate-500">
                                    Leia um código de barras, clique em um produto ou use{' '}
                                    <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">2*EAN</kbd>.
                                </p>
                            </div>
                        ) : (
                            cart.map((line) => (
                                <CartLineRow
                                    key={line.product.id}
                                    line={line}
                                    onUpdateQty={(qty) => updateLineQty(line.product.id, qty)}
                                    onUpdateDiscount={(disc) => updateLineDiscount(line.product.id, disc)}
                                    onRemove={() => removeLine(line.product.id)}
                                />
                            ))
                        )}
                    </div>

                    {/* Global Discount + Summary + Finalize */}
                    <div className="border-t border-slate-200 bg-slate-50 p-3.5">
                        {/* Global Discount (F8) */}
                        <div className="mb-3 flex items-center justify-between gap-2">
                            <label
                                htmlFor="pdv-global-discount"
                                className="flex items-center gap-1.5 text-xs font-semibold text-slate-600"
                            >
                                <Percent className="h-3.5 w-3.5 text-slate-400" />
                                Desconto Geral (F8)
                            </label>
                            <div className="w-36">
                                <GlobalDiscountInput
                                    inputRef={globalDiscountRef}
                                    valueCents={orderDiscountCents}
                                    maxCents={Math.max(0, cartTotals.subtotal - cartTotals.itemDiscounts)}
                                    onChangeCents={setOrderDiscountCents}
                                />
                            </div>
                        </div>

                        {operatorDiscountExceeded && (
                            <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                                <span>
                                    Desconto atual ({formatBps(appliedDiscountBps)}) excede o teto de operador (
                                    {formatBps(company.max_operator_discount_bps)}). A finalização será bloqueada.
                                </span>
                            </div>
                        )}

                        <div className="space-y-1 text-xs tabular-nums">
                            <div className="flex justify-between text-slate-600">
                                <span>Subtotal</span>
                                <span>{formatBRL(cartTotals.subtotal)}</span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                                <span>
                                    Descontos {appliedDiscountBps > 0 ? `(${formatBps(appliedDiscountBps)})` : ''}
                                </span>
                                <span className={cartTotals.totalDiscounts > 0 ? 'font-medium text-amber-700' : ''}>
                                    -{formatBRL(cartTotals.totalDiscounts)}
                                </span>
                            </div>
                            <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                                <span className="text-sm font-bold text-slate-900">TOTAL</span>
                                <span
                                    data-testid="pdv-total"
                                    className="text-2xl font-extrabold tracking-tight text-artemis-700"
                                >
                                    {formatBRL(cartTotals.total)}
                                </span>
                            </div>
                        </div>

                        <div className="mt-3 grid grid-cols-1 gap-2">
                            <Button
                                size="lg"
                                className="h-12 w-full text-base font-bold"
                                disabled={cart.length === 0 || cartTotals.total <= 0}
                                onClick={() => {
                                    setSaleError(null);
                                    setPaymentModalOpen(true);
                                }}
                            >
                                <CreditCard className="h-5 w-5" />
                                Finalizar Venda (F4)
                            </Button>
                        </div>
                    </div>
                </aside>
            </div>

            {/* Multi-Payment Modal (F4) */}
            <PaymentModal
                open={paymentModalOpen}
                onClose={() => setPaymentModalOpen(false)}
                totalCents={cartTotals.total}
                customer={selectedCustomer}
                submitting={submittingSale}
                errorMessage={saleError}
                onConfirm={(payments) => void handleFinalizeSale(payments)}
            />

            {/* Clear Cart Confirm */}
            <ConfirmDialog
                open={clearConfirmOpen}
                onClose={() => setClearConfirmOpen(false)}
                onConfirm={resetCart}
                title="Limpar carrinho?"
                description="Todos os itens e descontos atuais serão removidos."
                confirmLabel="Limpar Carrinho"
                variant="danger"
            />

            {/* Printable 80mm Receipt Modal (custom overlay so @media print prints ONLY the 80mm receipt!) */}
            {completedReceipt && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 print:static print:inset-auto print:block print:bg-white print:p-0"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Cupom Não-Fiscal"
                >
                    <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:border-0 print:shadow-none">
                        <div className="no-print flex items-center justify-between border-b border-slate-100 px-5 py-4">
                            <div className="flex items-center gap-2 text-emerald-700">
                                <CheckCircle2 className="h-5 w-5" />
                                <div>
                                    <h2 className="text-base font-bold text-slate-900">
                                        Venda {completedReceipt.sale.code} Concluída!
                                    </h2>
                                    {completedReceipt.sale.change_cents > 0 && (
                                        <p className="text-xs font-semibold text-artemis-700 tabular-nums">
                                            Troco a devolver: {formatBRL(completedReceipt.sale.change_cents)}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handleStartNewSale}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                aria-label="Fechar"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        <div className="overflow-y-auto bg-slate-50 p-4 print:overflow-visible print:bg-white print:p-0">
                            <Receipt80mm receipt={completedReceipt} />
                        </div>

                        <div className="no-print flex items-center justify-between gap-2 rounded-b-xl border-t border-slate-100 bg-slate-50 px-5 py-3.5">
                            <Link href={`/vendas/${completedReceipt.sale.id}/cupom`} target="_blank">
                                <Button variant="ghost" size="sm">
                                    Abrir Página
                                </Button>
                            </Link>
                            <div className="flex items-center gap-2">
                                <Button variant="outline" onClick={() => window.print()}>
                                    <Printer className="h-4 w-4" />
                                    Imprimir
                                </Button>
                                <Button variant="primary" onClick={handleStartNewSale}>
                                    Nova Venda
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </AppLayout>
    );
}

interface CartLineRowProps {
    line: CartItem;
    onUpdateQty: (qtyMilli: number) => void;
    onUpdateDiscount: (discountCents: number) => void;
    onRemove: () => void;
}

function CartLineRow({ line, onUpdateQty, onUpdateDiscount, onRemove }: CartLineRowProps) {
    const { product, quantity_milli, discount_cents } = line;
    const discrete = isDiscreteUnit(product.unit);
    const grossCents = computeLineGrossCents(quantity_milli, product.sale_price_cents);
    const lineTotal = Math.max(0, grossCents - discount_cents);

    const [qtyText, setQtyText] = useState(() =>
        discrete
            ? String(Math.round(quantity_milli / QTY_SCALE))
            : (quantity_milli / QTY_SCALE).toFixed(3).replace('.', ','),
    );
    const [editingQty, setEditingQty] = useState(false);
    const [showDiscount, setShowDiscount] = useState(discount_cents > 0);

    useEffect(() => {
        if (!editingQty) {
            setQtyText(
                discrete
                    ? String(Math.round(quantity_milli / QTY_SCALE))
                    : (quantity_milli / QTY_SCALE).toFixed(3).replace('.', ','),
            );
        }
    }, [quantity_milli, discrete, editingQty]);

    const step = discrete ? QTY_SCALE : 100;

    return (
        <div className="px-3.5 py-2.5">
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-900">{product.name}</p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                        {formatBRL(product.sale_price_cents)} / {product.unit}
                    </p>
                </div>
                <div className="text-right tabular-nums">
                    <p className="text-sm font-bold text-slate-900">{formatBRL(lineTotal)}</p>
                    {discount_cents > 0 && <p className="text-[10px] text-amber-700">-{formatBRL(discount_cents)}</p>}
                </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => onUpdateQty(quantity_milli - step)}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        aria-label="Diminuir quantidade"
                    >
                        <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                        type="text"
                        inputMode={discrete ? 'numeric' : 'decimal'}
                        value={qtyText}
                        onFocus={() => setEditingQty(true)}
                        onChange={(e) => setQtyText(e.target.value)}
                        onBlur={() => {
                            setEditingQty(false);
                            const parsed = parseQtyToMilli(qtyText);
                            if (parsed > 0) {
                                onUpdateQty(parsed);
                            }
                        }}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                            }
                        }}
                        className="h-7 w-16 rounded-md border border-slate-200 bg-slate-50 px-1.5 text-center text-xs font-semibold text-slate-900 tabular-nums focus:border-artemis-500 focus:bg-white focus:outline-none"
                    />
                    <button
                        type="button"
                        onClick={() => onUpdateQty(quantity_milli + step)}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        aria-label="Aumentar quantidade"
                    >
                        <Plus className="h-3.5 w-3.5" />
                    </button>
                    <span className="ml-1 text-[11px] font-medium text-slate-400">{product.unit}</span>
                </div>

                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => setShowDiscount((prev) => !prev)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                            discount_cents > 0
                                ? 'bg-amber-50 text-amber-800'
                                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                    >
                        Desc.
                    </button>
                    <button
                        type="button"
                        onClick={onRemove}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="Remover item"
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                </div>
            </div>

            {showDiscount && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="text-[11px] font-medium text-slate-600">Desconto item:</span>
                    <div className="w-28">
                        <MoneyInput valueCents={discount_cents} onChangeCents={onUpdateDiscount} />
                    </div>
                </div>
            )}
        </div>
    );
}

interface GlobalDiscountInputProps {
    inputRef: React.RefObject<HTMLInputElement | null>;
    valueCents: number;
    maxCents: number;
    onChangeCents: (cents: number) => void;
}

function GlobalDiscountInput({ inputRef, valueCents, maxCents, onChangeCents }: GlobalDiscountInputProps) {
    const [text, setText] = useState(() => (valueCents / 100).toFixed(2).replace('.', ','));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setText((valueCents / 100).toFixed(2).replace('.', ','));
        }
    }, [valueCents, focused]);

    function parseRaw(raw: string): number {
        const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
        const parts = cleaned.split('.');
        const intPart = parts[0] || '0';
        const frac = `${parts[1] ?? ''}00`.slice(0, 2);
        const cents = Number.parseInt(intPart, 10) * 100 + Number.parseInt(frac, 10);
        if (Number.isNaN(cents)) {
            return 0;
        }
        return Math.max(0, Math.min(cents, maxCents));
    }

    return (
        <div className="flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-artemis-600 focus-within:ring-2 focus-within:ring-artemis-100">
            <span className="select-none pl-2.5 text-xs text-slate-500">R$</span>
            <input
                ref={inputRef}
                id="pdv-global-discount"
                type="text"
                inputMode="decimal"
                value={text}
                onFocus={() => setFocused(true)}
                onChange={(e) => {
                    setText(e.target.value);
                    onChangeCents(parseRaw(e.target.value));
                }}
                onBlur={() => {
                    setFocused(false);
                    const parsed = parseRaw(text);
                    onChangeCents(parsed);
                    setText((parsed / 100).toFixed(2).replace('.', ','));
                }}
                className="h-8 w-full bg-transparent px-2 text-right text-xs font-semibold text-slate-900 tabular-nums focus:outline-none"
            />
        </div>
    );
}
