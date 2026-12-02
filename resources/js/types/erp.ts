export type Role = 'admin' | 'gerente' | 'operador_caixa' | 'estoquista';
export type CostMethod = 'weighted_avg' | 'last_cost';
export type Unit = 'UN' | 'KG' | 'CX' | 'LT';
export type PersonType = 'PF' | 'PJ';
export type StockMovementType = 'entrada' | 'saida' | 'ajuste' | 'venda' | 'estorno_venda' | 'compra';
export type CashSessionStatus = 'open' | 'closed';
export type CashMovementType = 'suprimento' | 'sangria';
export type SaleStatus = 'completed' | 'cancelled';
export type PaymentMethod =
    | 'dinheiro'
    | 'pix'
    | 'cartao_debito'
    | 'cartao_credito'
    | 'crediario'
    | 'boleto'
    | 'transferencia';
export type PosPaymentMethod = 'dinheiro' | 'pix' | 'cartao_debito' | 'cartao_credito' | 'crediario';
export type PurchaseStatus = 'draft' | 'ordered' | 'received' | 'cancelled';
export type FinancialKind = 'receita' | 'despesa';
export type DreGroup = 'receita_vendas' | 'estorno' | 'outras_receitas' | 'cmv_estoque' | 'despesa_operacional';
export type FinancialEntryType = 'payable' | 'receivable';
export type FinancialEntryStatus = 'pending' | 'paid' | 'cancelled';

export interface AuthUser {
    id: number;
    name: string;
    email: string;
    role: Role;
    active: boolean;
}

export interface CompanyInfo {
    trade_name: string;
    legal_name: string;
    cnpj: string;
    receipt_footer: string;
    allow_negative_stock: boolean;
    max_operator_discount_bps: number;
    default_credit_due_days: number;
    timezone: string;
}

export interface FlashMessages {
    toast?: string | null;
    error?: string | null;
}

export interface SharedPageProps {
    [key: string]: unknown;
    name: string;
    auth: {
        user: AuthUser | null;
    };
    company: CompanyInfo;
    flash?: FlashMessages;
}

export interface PaginationLink {
    url: string | null;
    label: string;
    page?: number | null;
    active: boolean;
}

export interface Paginated<T> {
    current_page: number;
    data: T[];
    first_page_url: string;
    from: number | null;
    last_page: number;
    last_page_url: string;
    links: PaginationLink[];
    next_page_url: string | null;
    path: string;
    per_page: number;
    prev_page_url: string | null;
    to: number | null;
    total: number;
}

export interface User {
    id: number;
    name: string;
    email: string;
    role: Role;
    active: boolean;
    last_login_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface CompanySettings extends CompanyInfo {
    id: number;
    state_registration: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    city: string | null;
    state: string | null;
    zip_code: string | null;
    cost_method: CostMethod;
    updated_at: string;
}

export interface AuditLog {
    id: number;
    user_id: number | null;
    action: string;
    entity_type: string;
    entity_id: number | null;
    summary: string;
    metadata_json: string | null;
    ip_address: string | null;
    created_at: string;
    user?: User | null;
}

export interface Category {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    active: boolean;
    created_at: string;
    updated_at: string;
    products_count?: number;
}

export interface Product {
    id: number;
    category_id: number | null;
    sku: string;
    barcode: string | null;
    name: string;
    description: string | null;
    unit: Unit;
    cost_price_cents: number;
    sale_price_cents: number;
    stock_milli: number;
    min_stock_milli: number;
    image_url: string | null;
    active: boolean;
    created_at: string;
    updated_at: string;
    category?: Category | null;
}

export interface Customer {
    id: number;
    person_type: PersonType;
    name: string;
    document: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    credit_limit_cents: number;
    notes: string | null;
    active: boolean;
    created_at: string;
    updated_at: string;
    open_receivables_cents?: number;
    available_credit_cents?: number;
}

export interface Supplier {
    id: number;
    name: string;
    trade_name: string | null;
    cnpj: string | null;
    contact_name: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    payment_terms_days: number;
    notes: string | null;
    active: boolean;
    created_at: string;
    updated_at: string;
}

export interface StockMovement {
    id: number;
    product_id: number;
    user_id: number;
    movement_type: StockMovementType;
    quantity_delta_milli: number;
    balance_before_milli: number;
    balance_after_milli: number;
    unit_cost_cents: number;
    reference_type: string | null;
    reference_id: number | null;
    document_number: string | null;
    reason: string;
    created_at: string;
    product?: Product;
    user?: User;
}

export interface CashRegister {
    id: number;
    code: string;
    name: string;
    active: boolean;
    created_at: string;
    updated_at: string;
}

export interface CashSession {
    id: number;
    cash_register_id: number;
    user_id: number;
    closed_by: number | null;
    status: CashSessionStatus;
    opening_balance_cents: number;
    opened_at: string;
    closed_at: string | null;
    expected_cash_cents: number | null;
    expected_pix_cents: number | null;
    expected_debit_cents: number | null;
    expected_credit_cents: number | null;
    expected_crediario_cents: number | null;
    counted_cash_cents: number | null;
    counted_pix_cents: number | null;
    counted_debit_cents: number | null;
    counted_credit_cents: number | null;
    counted_crediario_cents: number | null;
    difference_cash_cents: number | null;
    difference_total_cents: number | null;
    opening_notes: string | null;
    closing_notes: string | null;
    created_at: string;
    updated_at: string;
    cash_register?: CashRegister;
    user?: User;
    closer?: User | null;
}

export interface CashMovement {
    id: number;
    cash_session_id: number;
    user_id: number;
    movement_type: CashMovementType;
    amount_cents: number;
    reason: string;
    created_at: string;
    user?: User;
}

export interface Sale {
    id: number;
    code: string;
    cash_session_id: number;
    user_id: number;
    customer_id: number | null;
    status: SaleStatus;
    subtotal_cents: number;
    order_discount_cents: number;
    discount_cents: number;
    total_cents: number;
    total_cost_cents: number;
    paid_cents: number;
    change_cents: number;
    notes: string | null;
    sold_at: string;
    cancelled_at: string | null;
    cancelled_by: number | null;
    cancel_reason: string | null;
    created_at: string;
    updated_at: string;
    user?: User;
    customer?: Customer | null;
    items?: SaleItem[];
    payments?: SalePayment[];
}

export interface SaleItem {
    id: number;
    sale_id: number;
    product_id: number;
    product_sku: string;
    product_name: string;
    unit: Unit;
    quantity_milli: number;
    unit_price_cents: number;
    unit_cost_cents: number;
    line_gross_cents: number;
    discount_cents: number;
    line_total_cents: number;
    line_cost_cents: number;
    created_at: string;
}

export interface SalePayment {
    id: number;
    sale_id: number;
    method: PosPaymentMethod;
    amount_cents: number;
    change_cents: number;
    net_amount_cents: number;
    installments: number;
    created_at: string;
}

export interface PurchaseOrder {
    id: number;
    code: string;
    supplier_id: number;
    user_id: number;
    received_by: number | null;
    invoice_number: string | null;
    status: PurchaseStatus;
    issue_date: string;
    due_date: string;
    received_at: string | null;
    total_cents: number;
    installments: number;
    notes: string | null;
    created_at: string;
    updated_at: string;
    supplier?: Supplier;
    user?: User;
    items?: PurchaseItem[];
}

export interface PurchaseItem {
    id: number;
    purchase_order_id: number;
    product_id: number;
    quantity_milli: number;
    unit_cost_cents: number;
    line_total_cents: number;
    previous_cost_cents: number | null;
    new_cost_cents: number | null;
    created_at: string;
    product?: Product;
}

export interface FinancialCategory {
    id: number;
    code: string;
    name: string;
    kind: FinancialKind;
    dre_group: DreGroup;
    is_system: boolean;
    active: boolean;
    created_at: string;
    updated_at: string;
}

export interface FinancialEntry {
    id: number;
    entry_type: FinancialEntryType;
    category_id: number;
    description: string;
    customer_id: number | null;
    supplier_id: number | null;
    sale_id: number | null;
    purchase_order_id: number | null;
    cash_session_id: number | null;
    user_id: number;
    payment_method: PaymentMethod | null;
    installment_number: number;
    installment_total: number;
    amount_cents: number;
    paid_cents: number;
    status: FinancialEntryStatus;
    competence_date: string;
    due_date: string;
    paid_at: string | null;
    paid_by: number | null;
    notes: string | null;
    created_at: string;
    updated_at: string;
    category?: FinancialCategory;
    customer?: Customer | null;
    supplier?: Supplier | null;
}
