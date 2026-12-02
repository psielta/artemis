use std::collections::HashMap;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::{Timestamp, ZonedDateTime, civil::Date};

use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::finance::{
    CreateEntryCmd, CreateInstallmentsCmd, SystemCategory, create_entry, create_installments, ensure_system_categories,
    resolve_system_category,
};
use crate::domain::ledger::stock::{MoveStockCmd, record_movement};
use crate::domain::money::{line_cost_cents, line_gross_cents, weighted_avg_cost};
use crate::domain::settings::ensure_company_settings;
use crate::models::{
    CashMovement, CashMovementType, CashRegister, CashSession, CashSessionStatus, Category, Customer, DreGroup,
    FinancialCategory, FinancialEntryStatus, FinancialEntryType, FinancialKind, PaymentMethod, PersonType, Product,
    PurchaseItem, PurchaseOrder, PurchaseStatus, Role, Sale, SaleItem, SalePayment, SaleStatus, StockMovementType,
    Supplier, Unit, User,
};

struct UserSpec {
    name: &'static str,
    email: &'static str,
    role: Role,
}

struct CategorySpec {
    slug: &'static str,
    name: &'static str,
    description: &'static str,
}

struct ProductSpec {
    category_slug: &'static str,
    sku: &'static str,
    barcode: &'static str,
    name: &'static str,
    unit: Unit,
    cost_price_cents: i64,
    sale_price_cents: i64,
    min_stock_milli: i64,
    target_stock_milli: i64,
}

struct CustomerSpec {
    person_type: PersonType,
    name: &'static str,
    document: &'static str,
    phone: &'static str,
    email: &'static str,
    address: &'static str,
    credit_limit_cents: i64,
    notes: &'static str,
}

struct SupplierSpec {
    name: &'static str,
    trade_name: &'static str,
    cnpj: &'static str,
    contact_name: &'static str,
    phone: &'static str,
    email: &'static str,
    address: &'static str,
    payment_terms_days: i32,
}

struct OpCategorySpec {
    code: &'static str,
    name: &'static str,
    kind: FinancialKind,
    dre_group: DreGroup,
}

struct PurchaseItemSpec {
    sku: &'static str,
    qty_milli: i64,
    unit_cost_cents: i64,
}

struct PurchaseSpec {
    code: &'static str,
    supplier_cnpj: &'static str,
    invoice_number: Option<&'static str>,
    status: PurchaseStatus,
    days_ago: i64,
    due_offset_from_today: i64,
    installments: i32,
    notes: &'static str,
    items: &'static [PurchaseItemSpec],
}

enum SalePaymentPlan {
    Single {
        method: PaymentMethod,
        installments: i32,
        cash_extra_cents: i64,
        first_due_offset_from_today: Option<i64>,
    },
    MixedPixAndCash {
        pix_share_pct: i64,
        cash_change_cents: i64,
    },
}

struct SaleLineSpec {
    sku: &'static str,
    qty_milli: i64,
    discount_cents: i64,
}

struct SaleSpec {
    code: &'static str,
    session_idx: usize,
    user_email: &'static str,
    customer_doc: Option<&'static str>,
    days_ago: i64,
    hour: i8,
    minute: i8,
    order_discount_cents: i64,
    cancelled: bool,
    cancel_reason: Option<&'static str>,
    notes: Option<&'static str>,
    lines: &'static [SaleLineSpec],
    payment: SalePaymentPlan,
}

const USERS: &[UserSpec] = &[
    UserSpec {
        name: "Carlos Eduardo Mendes",
        email: "admin@artemis.local",
        role: Role::Admin,
    },
    UserSpec {
        name: "Fernanda Lima",
        email: "gerente@artemis.local",
        role: Role::Gerente,
    },
    UserSpec {
        name: "Mariana Costa",
        email: "caixa@artemis.local",
        role: Role::OperadorCaixa,
    },
    UserSpec {
        name: "Rafael Oliveira",
        email: "estoque@artemis.local",
        role: Role::Estoquista,
    },
];

const CATEGORIES: &[CategorySpec] = &[
    CategorySpec {
        slug: "bebidas",
        name: "Bebidas",
        description: "Refrigerantes, águas, sucos e cervejas.",
    },
    CategorySpec {
        slug: "mercearia",
        name: "Mercearia",
        description: "Grãos, cafés, azeites, leites e alimentos secos.",
    },
    CategorySpec {
        slug: "hortifruti-acougue",
        name: "Hortifruti & Açougue",
        description: "Frutas, legumes e cortes frescos vendidos por quilo.",
    },
    CategorySpec {
        slug: "limpeza",
        name: "Limpeza",
        description: "Detergentes, sabões, amaciantes e água sanitária.",
    },
    CategorySpec {
        slug: "higiene-pessoal",
        name: "Higiene Pessoal",
        description: "Sabonetes, cremes dentais e papel higiênico.",
    },
    CategorySpec {
        slug: "padaria-frios",
        name: "Padaria & Frios",
        description: "Queijos, presuntos fatiados, pães e manteigas.",
    },
];

// 24 products: 18 healthy, 4 low (BEB-004, MER-003, HFT-004, PAD-002), 2 zero (MER-004, LMP-004)
const PRODUCTS: &[ProductSpec] = &[
    ProductSpec {
        category_slug: "bebidas",
        sku: "BEB-001",
        barcode: "7894900011517",
        name: "Coca-Cola Original 2L",
        unit: Unit::Un,
        cost_price_cents: 720,
        sale_price_cents: 1190,
        min_stock_milli: 12_000,
        target_stock_milli: 36_000,
    },
    ProductSpec {
        category_slug: "bebidas",
        sku: "BEB-002",
        barcode: "7891991010856",
        name: "Cerveja Heineken Caixa 12x350ml",
        unit: Unit::Cx,
        cost_price_cents: 5490,
        sale_price_cents: 7990,
        min_stock_milli: 4_000,
        target_stock_milli: 10_000,
    },
    ProductSpec {
        category_slug: "bebidas",
        sku: "BEB-003",
        barcode: "7891098001504",
        name: "Água Mineral Sem Gás 1,5L",
        unit: Unit::Un,
        cost_price_cents: 145,
        sale_price_cents: 350,
        min_stock_milli: 20_000,
        target_stock_milli: 48_000,
    },
    ProductSpec {
        category_slug: "bebidas",
        sku: "BEB-004",
        barcode: "7891000100103",
        name: "Suco de Laranja Integral 1L",
        unit: Unit::Lt,
        cost_price_cents: 690,
        sale_price_cents: 1150,
        min_stock_milli: 8_000,
        target_stock_milli: 5_000, // LOW
    },
    ProductSpec {
        category_slug: "mercearia",
        sku: "MER-001",
        barcode: "7896006711117",
        name: "Arroz Tipo 1 Camil 5kg",
        unit: Unit::Un,
        cost_price_cents: 2250,
        sale_price_cents: 3190,
        min_stock_milli: 10_000,
        target_stock_milli: 28_000,
    },
    ProductSpec {
        category_slug: "mercearia",
        sku: "MER-002",
        barcode: "7896006716112",
        name: "Feijão Carioca Kicaldo 1kg",
        unit: Unit::Un,
        cost_price_cents: 620,
        sale_price_cents: 949,
        min_stock_milli: 12_000,
        target_stock_milli: 30_000,
    },
    ProductSpec {
        category_slug: "mercearia",
        sku: "MER-003",
        barcode: "7896089011357",
        name: "Café Torrado e Moído Pilão 500g",
        unit: Unit::Un,
        cost_price_cents: 1480,
        sale_price_cents: 2290,
        min_stock_milli: 8_000,
        target_stock_milli: 3_000, // LOW
    },
    ProductSpec {
        category_slug: "mercearia",
        sku: "MER-004",
        barcode: "7891107000110",
        name: "Azeite de Oliva Extra Virgem 500ml",
        unit: Unit::Un,
        cost_price_cents: 2990,
        sale_price_cents: 4490,
        min_stock_milli: 6_000,
        target_stock_milli: 0, // ZERO
    },
    ProductSpec {
        category_slug: "mercearia",
        sku: "MER-005",
        barcode: "7891025101604",
        name: "Leite Integral Caixa 12x1L",
        unit: Unit::Cx,
        cost_price_cents: 4680,
        sale_price_cents: 6490,
        min_stock_milli: 5_000,
        target_stock_milli: 12_000,
    },
    ProductSpec {
        category_slug: "hortifruti-acougue",
        sku: "HFT-001",
        barcode: "7890001000011",
        name: "Banana Nanica",
        unit: Unit::Kg,
        cost_price_cents: 380,
        sale_price_cents: 690,
        min_stock_milli: 10_000,
        target_stock_milli: 22_500,
    },
    ProductSpec {
        category_slug: "hortifruti-acougue",
        sku: "HFT-002",
        barcode: "7890001000028",
        name: "Picanha Bovina Resfriada",
        unit: Unit::Kg,
        cost_price_cents: 5890,
        sale_price_cents: 8490,
        min_stock_milli: 5_000,
        target_stock_milli: 12_400,
    },
    ProductSpec {
        category_slug: "hortifruti-acougue",
        sku: "HFT-003",
        barcode: "7890001000035",
        name: "Tomate Italiano",
        unit: Unit::Kg,
        cost_price_cents: 490,
        sale_price_cents: 890,
        min_stock_milli: 8_000,
        target_stock_milli: 18_000,
    },
    ProductSpec {
        category_slug: "hortifruti-acougue",
        sku: "HFT-004",
        barcode: "7890001000042",
        name: "Peito de Frango Sem Osso",
        unit: Unit::Kg,
        cost_price_cents: 1550,
        sale_price_cents: 2390,
        min_stock_milli: 6_000,
        target_stock_milli: 3_500, // LOW
    },
    ProductSpec {
        category_slug: "limpeza",
        sku: "LMP-001",
        barcode: "7891150036819",
        name: "Detergente Líquido Ypê Neutro 500ml",
        unit: Unit::Un,
        cost_price_cents: 175,
        sale_price_cents: 299,
        min_stock_milli: 20_000,
        target_stock_milli: 55_000,
    },
    ProductSpec {
        category_slug: "limpeza",
        sku: "LMP-002",
        barcode: "7891150054202",
        name: "Sabão Líquido OMO 3L",
        unit: Unit::Lt,
        cost_price_cents: 1120,
        sale_price_cents: 1790,
        min_stock_milli: 10_000,
        target_stock_milli: 24_000,
    },
    ProductSpec {
        category_slug: "limpeza",
        sku: "LMP-003",
        barcode: "7891022101249",
        name: "Água Sanitária Qboa 2L",
        unit: Unit::Lt,
        cost_price_cents: 280,
        sale_price_cents: 490,
        min_stock_milli: 12_000,
        target_stock_milli: 26_000,
    },
    ProductSpec {
        category_slug: "limpeza",
        sku: "LMP-004",
        barcode: "7891022638004",
        name: "Amaciante Concentrado Downy 1,5L",
        unit: Unit::Un,
        cost_price_cents: 1690,
        sale_price_cents: 2690,
        min_stock_milli: 6_000,
        target_stock_milli: 0, // ZERO
    },
    ProductSpec {
        category_slug: "higiene-pessoal",
        sku: "HIG-001",
        barcode: "7891150001428",
        name: "Sabonete Dove Original 90g",
        unit: Unit::Un,
        cost_price_cents: 290,
        sale_price_cents: 499,
        min_stock_milli: 15_000,
        target_stock_milli: 40_000,
    },
    ProductSpec {
        category_slug: "higiene-pessoal",
        sku: "HIG-002",
        barcode: "7891024135006",
        name: "Creme Dental Colgate Total 12 90g",
        unit: Unit::Un,
        cost_price_cents: 540,
        sale_price_cents: 899,
        min_stock_milli: 12_000,
        target_stock_milli: 25_000,
    },
    ProductSpec {
        category_slug: "higiene-pessoal",
        sku: "HIG-003",
        barcode: "7896007541010",
        name: "Papel Higiênico Neve Folha Dupla 12un",
        unit: Unit::Un,
        cost_price_cents: 1490,
        sale_price_cents: 2290,
        min_stock_milli: 8_000,
        target_stock_milli: 18_000,
    },
    ProductSpec {
        category_slug: "padaria-frios",
        sku: "PAD-001",
        barcode: "7890002000010",
        name: "Queijo Mussarela Fatiado",
        unit: Unit::Kg,
        cost_price_cents: 3490,
        sale_price_cents: 5290,
        min_stock_milli: 4_000,
        target_stock_milli: 9_500,
    },
    ProductSpec {
        category_slug: "padaria-frios",
        sku: "PAD-002",
        barcode: "7890002000027",
        name: "Presunto Cozido Sadia",
        unit: Unit::Kg,
        cost_price_cents: 2450,
        sale_price_cents: 3890,
        min_stock_milli: 4_000,
        target_stock_milli: 2_200, // LOW
    },
    ProductSpec {
        category_slug: "padaria-frios",
        sku: "PAD-003",
        barcode: "7896002360326",
        name: "Pão de Forma Integral Pullman 480g",
        unit: Unit::Un,
        cost_price_cents: 690,
        sale_price_cents: 1090,
        min_stock_milli: 8_000,
        target_stock_milli: 16_000,
    },
    ProductSpec {
        category_slug: "padaria-frios",
        sku: "PAD-004",
        barcode: "7891000315507",
        name: "Manteiga Com Sal Aviação 200g",
        unit: Unit::Un,
        cost_price_cents: 980,
        sale_price_cents: 1490,
        min_stock_milli: 8_000,
        target_stock_milli: 15_000,
    },
];

const CUSTOMERS: &[CustomerSpec] = &[
    CustomerSpec {
        person_type: PersonType::Pf,
        name: "João Pedro Almeida",
        document: "31245879011",
        phone: "(19) 99124-3310",
        email: "joao.almeida@email.com",
        address: "Rua Barão de Jaguara, 812 - Centro, Campinas/SP",
        credit_limit_cents: 50_000, // R$ 500,00 — crediário aberto próximo do limite!
        notes: "Cliente frequente com crediário mensal.",
    },
    CustomerSpec {
        person_type: PersonType::Pf,
        name: "Ana Beatriz Ferreira",
        document: "48912345022",
        phone: "(19) 99874-1122",
        email: "ana.ferreira@email.com",
        address: "Av. Norte-Sul, 1290 - Cambuí, Campinas/SP",
        credit_limit_cents: 100_000, // R$ 1.000,00
        notes: "Prefere pagamento via cartão ou crediário 30 dias.",
    },
    CustomerSpec {
        person_type: PersonType::Pf,
        name: "Marcos Vinícius Souza",
        document: "52789412033",
        phone: "(19) 98210-4405",
        email: "marcos.souza@email.com",
        address: "Rua Conceição, 450 - Centro, Campinas/SP",
        credit_limit_cents: 0, // Sem crediário
        notes: "Compras somente à vista.",
    },
    CustomerSpec {
        person_type: PersonType::Pf,
        name: "Juliana Rocha Santos",
        document: "61934567044",
        phone: "(19) 99655-7780",
        email: "juliana.rocha@email.com",
        address: "Rua Maria Monteiro, 610 - Cambuí, Campinas/SP",
        credit_limit_cents: 30_000, // R$ 300,00
        notes: "Cliente cadastrada no clube de ofertas.",
    },
    CustomerSpec {
        person_type: PersonType::Pj,
        name: "Restaurante Sabor do Campo Ltda",
        document: "12345678000190",
        phone: "(19) 3254-9010",
        email: "compras@sabordocampo.com.br",
        address: "Av. Moraes Salles, 2100 - Nova Campinas, Campinas/SP",
        credit_limit_cents: 250_000, // R$ 2.500,00
        notes: "Faturamento quinzenal de insumos e bebidas.",
    },
    CustomerSpec {
        person_type: PersonType::Pj,
        name: "Padaria Pão Dourado ME",
        document: "23456789000181",
        phone: "(19) 3232-7188",
        email: "financeiro@paodourado.com.br",
        address: "Rua José Paulino, 980 - Centro, Campinas/SP",
        credit_limit_cents: 150_000, // R$ 1.500,00
        notes: "Reposição semanal de laticínios e frios.",
    },
];

const SUPPLIERS: &[SupplierSpec] = &[
    SupplierSpec {
        name: "Distribuidora Paulista de Bebidas S/A",
        trade_name: "Paulista Bebidas",
        cnpj: "34567890000172",
        contact_name: "Roberto Andrade",
        phone: "(19) 3741-2200",
        email: "pedidos@paulistabebidas.com.br",
        address: "Rod. Anhanguera, Km 98 - Campinas/SP",
        payment_terms_days: 15,
    },
    SupplierSpec {
        name: "Atacadão Campineiro de Alimentos Ltda",
        trade_name: "Campineiro Atacado",
        cnpj: "45678901000163",
        contact_name: "Patrícia Nogueira",
        phone: "(19) 3716-8800",
        email: "comercial@campineiroatacado.com.br",
        address: "Av. John Boyd Dunlop, 4100 - Campinas/SP",
        payment_terms_days: 30,
    },
    SupplierSpec {
        name: "Hortifruti Serra Verde Produtores Ltda",
        trade_name: "Serra Verde Horti",
        cnpj: "56789012000154",
        contact_name: "Eduardo Campos",
        phone: "(19) 3746-1190",
        email: "entregas@serraverdehorti.com.br",
        address: "CEASA Campinas, Box 42 - Campinas/SP",
        payment_terms_days: 7,
    },
    SupplierSpec {
        name: "Química & Higiene Brasil Ind. Ltda",
        trade_name: "QH Brasil",
        cnpj: "67890123000145",
        contact_name: "Camila Duarte",
        phone: "(11) 4588-3300",
        email: "vendas@qhbrasil.com.br",
        address: "Distrito Industrial, Lote 18 - Jundiaí/SP",
        payment_terms_days: 45,
    },
];

const OPERATIONAL_CATEGORIES: &[OpCategorySpec] = &[
    OpCategorySpec {
        code: "OP-ALUGUEL",
        name: "Aluguel do Imóvel",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-ENERGIA",
        name: "Energia Elétrica",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-FOLHA",
        name: "Folha de Pagamento",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-INTERNET",
        name: "Internet e Sistemas",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-TAXAS-CARTAO",
        name: "Taxas de Cartão",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-MANUTENCAO",
        name: "Manutenção Predial",
        kind: FinancialKind::Despesa,
        dre_group: DreGroup::DespesaOperacional,
    },
    OpCategorySpec {
        code: "OP-OUTRAS-REC",
        name: "Outras Receitas",
        kind: FinancialKind::Receita,
        dre_group: DreGroup::OutrasReceitas,
    },
];

const PURCHASES: &[PurchaseSpec] = &[
    PurchaseSpec {
        code: "CMP-000001",
        supplier_cnpj: "45678901000163",
        invoice_number: Some("NF-048210"),
        status: PurchaseStatus::Received,
        days_ago: 12,
        due_offset_from_today: 18,
        installments: 2,
        notes: "Reposição de mercearia seca e leite caixa.",
        items: &[
            PurchaseItemSpec {
                sku: "MER-001",
                qty_milli: 15_000,
                unit_cost_cents: 2290,
            },
            PurchaseItemSpec {
                sku: "MER-002",
                qty_milli: 20_000,
                unit_cost_cents: 635,
            },
            PurchaseItemSpec {
                sku: "MER-005",
                qty_milli: 6_000,
                unit_cost_cents: 4720,
            },
        ],
    },
    PurchaseSpec {
        code: "CMP-000002",
        supplier_cnpj: "34567890000172",
        invoice_number: Some("NF-091042"),
        status: PurchaseStatus::Received,
        days_ago: 7,
        due_offset_from_today: 6,
        installments: 1,
        notes: "Pedido semanal de bebidas geladas e caixas.",
        items: &[
            PurchaseItemSpec {
                sku: "BEB-001",
                qty_milli: 20_000,
                unit_cost_cents: 735,
            },
            PurchaseItemSpec {
                sku: "BEB-002",
                qty_milli: 5_000,
                unit_cost_cents: 5520,
            },
            PurchaseItemSpec {
                sku: "BEB-003",
                qty_milli: 24_000,
                unit_cost_cents: 150,
            },
        ],
    },
    PurchaseSpec {
        code: "CMP-000003",
        supplier_cnpj: "56789012000154",
        invoice_number: None,
        status: PurchaseStatus::Ordered,
        days_ago: 1,
        due_offset_from_today: 7,
        installments: 1,
        notes: "Pedido pronto para conferência e recebimento de mercadorias (inclui reposição dos itens zerados).",
        items: &[
            PurchaseItemSpec {
                sku: "HFT-001",
                qty_milli: 15_000,
                unit_cost_cents: 390,
            },
            PurchaseItemSpec {
                sku: "HFT-003",
                qty_milli: 10_000,
                unit_cost_cents: 510,
            },
            PurchaseItemSpec {
                sku: "MER-004",
                qty_milli: 12_000,
                unit_cost_cents: 3050,
            },
            PurchaseItemSpec {
                sku: "LMP-004",
                qty_milli: 10_000,
                unit_cost_cents: 1720,
            },
        ],
    },
];

const SALES: &[SaleSpec] = &[
    // Session 0 (closed, zerada) — 6 sales
    SaleSpec {
        code: "VND-000001",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: None,
        days_ago: 13,
        hour: 9,
        minute: 25,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "MER-001",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-002",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-001",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Dinheiro,
            installments: 1,
            cash_extra_cents: 577,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000002",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: Some("31245879011"), // João Pedro — near R$ 500 limit (~R$ 453,36 open)
        days_ago: 12,
        hour: 11,
        minute: 10,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: Some("Compra mensal no crediário"),
        lines: &[
            SaleLineSpec {
                sku: "HFT-002",
                qty_milli: 2_400,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-004",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Crediario,
            installments: 2,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(-2), // 1st parcel overdue!
        },
    },
    SaleSpec {
        code: "VND-000003",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: Some("12345678000190"), // Restaurante Sabor do Campo
        days_ago: 11,
        hour: 14,
        minute: 45,
        order_discount_cents: 1_500,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "HFT-002",
                qty_milli: 3_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-001",
                qty_milli: 2_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-003",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Pix,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000004",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: Some("61934567044"), // Juliana
        days_ago: 10,
        hour: 16,
        minute: 15,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "MER-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-004",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-004",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::CartaoDebito,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000005",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: Some("48912345022"), // Ana Beatriz
        days_ago: 9,
        hour: 10,
        minute: 30,
        order_discount_cents: 500,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "MER-005",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-004",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::CartaoCredito,
            installments: 2,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(21),
        },
    },
    SaleSpec {
        code: "VND-000006",
        session_idx: 0,
        user_email: "caixa@artemis.local",
        customer_doc: Some("52789412033"), // Marcos
        days_ago: 8,
        hour: 17,
        minute: 20,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "BEB-001",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-003",
                qty_milli: 6_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-001",
                qty_milli: 2_250,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-001",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Dinheiro,
            installments: 1,
            cash_extra_cents: 781,
            first_due_offset_from_today: None,
        },
    },
    // Session 1 (closed, diff -R$ 2,50) — 7 sales (including 1 cancelled)
    SaleSpec {
        code: "VND-000007",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: Some("23456789000181"), // Padaria Pão Dourado
        days_ago: 7,
        hour: 9,
        minute: 40,
        order_discount_cents: 2_000,
        cancelled: false,
        cancel_reason: None,
        notes: Some("Abastecimento semanal padaria"),
        lines: &[
            SaleLineSpec {
                sku: "MER-005",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-004",
                qty_milli: 6_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-001",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Crediario,
            installments: 2,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(5),
        },
    },
    SaleSpec {
        code: "VND-000008",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: None,
        days_ago: 6,
        hour: 13,
        minute: 15,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "HFT-004",
                qty_milli: 2_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-001",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-004",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Pix,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000009",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: Some("12345678000190"), // Restaurante Sabor do Campo
        days_ago: 5,
        hour: 15,
        minute: 5,
        order_discount_cents: 1_000,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "BEB-002",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-001",
                qty_milli: 6_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-002",
                qty_milli: 2_800,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-003",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::CartaoCredito,
            installments: 3,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(25),
        },
    },
    SaleSpec {
        code: "VND-000010",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: Some("52789412033"),
        days_ago: 4,
        hour: 11,
        minute: 50,
        order_discount_cents: 0,
        cancelled: true,
        cancel_reason: Some("Cliente desistiu da compra após finalização no caixa"),
        notes: Some("Venda estornada integralmente"),
        lines: &[
            SaleLineSpec {
                sku: "BEB-002",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-001",
                qty_milli: 1_200,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-003",
                qty_milli: 1_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Pix,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000011",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: Some("48912345022"), // Ana Beatriz
        days_ago: 3,
        hour: 16,
        minute: 25,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "MER-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-004",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-002",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-001",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Crediario,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(4),
        },
    },
    SaleSpec {
        code: "VND-000012",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: None,
        days_ago: 2,
        hour: 14,
        minute: 10,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "HFT-001",
                qty_milli: 3_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-003",
                qty_milli: 2_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-002",
                qty_milli: 800,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::CartaoDebito,
            installments: 1,
            cash_extra_cents: 0,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000013",
        session_idx: 1,
        user_email: "gerente@artemis.local",
        customer_doc: Some("12345678000190"), // Restaurante Sabor do Campo
        days_ago: 1,
        hour: 17,
        minute: 35,
        order_discount_cents: 1_200,
        cancelled: false,
        cancel_reason: None,
        notes: Some("Pedido corporativo restaurante"),
        lines: &[
            SaleLineSpec {
                sku: "MER-001",
                qty_milli: 4_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-002",
                qty_milli: 6_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-001",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-004",
                qty_milli: 3_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Crediario,
            installments: 2,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(6),
        },
    },
    // Session 2 (OPEN TODAY, CX-01, caixa@artemis.local) — 3 sales today
    SaleSpec {
        code: "VND-000014",
        session_idx: 2,
        user_email: "caixa@artemis.local",
        customer_doc: Some("61934567044"), // Juliana — MIXED PIX + DINHEIRO with troco
        days_ago: 0,
        hour: 9,
        minute: 15,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: Some("Pagamento misto PIX + Dinheiro com troco"),
        lines: &[
            SaleLineSpec {
                sku: "BEB-001",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-001",
                qty_milli: 750,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-002",
                qty_milli: 500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-003",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "PAD-004",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "MER-003",
                qty_milli: 1_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::MixedPixAndCash {
            pix_share_pct: 55,
            cash_change_cents: 1_000, // R$ 10,00 de troco
        },
    },
    SaleSpec {
        code: "VND-000015",
        session_idx: 2,
        user_email: "caixa@artemis.local",
        customer_doc: None,
        days_ago: 0,
        hour: 10,
        minute: 40,
        order_discount_cents: 500,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "BEB-002",
                qty_milli: 1_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-001",
                qty_milli: 1_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HFT-004",
                qty_milli: 1_500,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "BEB-003",
                qty_milli: 4_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::Dinheiro,
            installments: 1,
            cash_extra_cents: 1_490,
            first_due_offset_from_today: None,
        },
    },
    SaleSpec {
        code: "VND-000016",
        session_idx: 2,
        user_email: "caixa@artemis.local",
        customer_doc: Some("23456789000181"), // Padaria Pão Dourado
        days_ago: 0,
        hour: 11,
        minute: 30,
        order_discount_cents: 0,
        cancelled: false,
        cancel_reason: None,
        notes: None,
        lines: &[
            SaleLineSpec {
                sku: "MER-005",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-003",
                qty_milli: 2_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "LMP-001",
                qty_milli: 6_000,
                discount_cents: 0,
            },
            SaleLineSpec {
                sku: "HIG-002",
                qty_milli: 2_000,
                discount_cents: 0,
            },
        ],
        payment: SalePaymentPlan::Single {
            method: PaymentMethod::CartaoCredito,
            installments: 2,
            cash_extra_cents: 0,
            first_due_offset_from_today: Some(30),
        },
    },
];

#[derive(Default)]
struct SessionExpected {
    cash: i64,
    pix: i64,
    debit: i64,
    credit: i64,
    crediario: i64,
}

pub async fn run() -> laravel::Result<()> {
    let settings = ensure_company_settings().await?;
    ensure_system_categories().await?;

    let tz = settings.timezone.clone();
    let now = laravel::now();
    let local_now = now.in_tz(&tz).unwrap_or_else(|_| now.clone());
    let today = local_now.date();

    let users = seed_users().await?;
    let categories = seed_categories().await?;
    let mut products = seed_products(&categories).await?;
    let customers = seed_customers().await?;
    let suppliers = seed_suppliers().await?;
    let registers = seed_cash_registers().await?;
    let op_categories = seed_operational_categories().await?;

    // Guard transactional history by deterministic sentinel code for strict idempotency
    if Sale::first_where(Sale::code.eq("VND-000001")).await?.is_some() {
        return Ok(());
    }

    let admin = &users["admin@artemis.local"];
    let gerente = &users["gerente@artemis.local"];
    let caixa = &users["caixa@artemis.local"];
    let estoque = &users["estoque@artemis.local"];

    let sales_pdv_cat = resolve_system_category(SystemCategory::SalesPdv).await?;
    let sales_refund_cat = resolve_system_category(SystemCategory::SalesRefund).await?;
    let purchase_cat = resolve_system_category(SystemCategory::MerchandisePurchase).await?;

    db::transaction(async |_| {
        // 1. Seed initial inventory entries so final stock matches targets exactly
        let mut purchased_in: HashMap<&'static str, i64> = HashMap::new();
        for po in PURCHASES {
            if po.status == PurchaseStatus::Received {
                for item in po.items {
                    *purchased_in.entry(item.sku).or_insert(0) += item.qty_milli;
                }
            }
        }

        let mut net_sold_out: HashMap<&'static str, i64> = HashMap::new();
        for sale in SALES {
            if !sale.cancelled {
                for line in sale.lines {
                    *net_sold_out.entry(line.sku).or_insert(0) += line.qty_milli;
                }
            }
        }

        let initial_ts = historical_ts(&local_now, 14, 8, 0);
        for spec in PRODUCTS {
            let product = products.get_mut(spec.sku).expect("seeded product present");
            let sold = net_sold_out.get(spec.sku).copied().unwrap_or(0);
            let bought = purchased_in.get(spec.sku).copied().unwrap_or(0);
            let initial_qty = spec.target_stock_milli + sold - bought;
            assert!(
                initial_qty > 0,
                "initial stock for {} must be positive (got {})",
                spec.sku,
                initial_qty
            );

            let mv = record_movement(MoveStockCmd {
                product_id: product.id,
                user_id: estoque.id,
                movement_type: StockMovementType::Entrada,
                quantity_delta_milli: initial_qty,
                unit_cost_cents: Some(product.cost_price_cents),
                reference_type: Some("manual".to_string()),
                reference_id: None,
                document_number: Some("INV-INICIAL".to_string()),
                reason: "Inventário inicial de implantação Artemis".to_string(),
                allow_inactive: false,
            })
            .await?;

            set_stock_movement_timestamp(mv.id, initial_ts).await?;
            product.stock_milli = mv.balance_after_milli;
        }

        // 2. Seed 3 Purchase Orders (2 received + 1 ordered)
        for po_spec in PURCHASES {
            let supplier = &suppliers[po_spec.supplier_cnpj];
            let issue_date = today.minus(po_spec.days_ago.days());
            let due_date = date_with_offset(today, po_spec.due_offset_from_today);
            let created_ts = historical_ts(&local_now, po_spec.days_ago, 9, 0);
            let received_ts = if po_spec.status == PurchaseStatus::Received {
                Some(historical_ts(&local_now, po_spec.days_ago, 11, 30))
            } else {
                None
            };

            let mut total_cents = 0_i64;
            for item in po_spec.items {
                total_cents += line_cost_cents(item.qty_milli, item.unit_cost_cents)?;
            }

            let po = create!(PurchaseOrder {
                code: po_spec.code.to_string(),
                supplier_id: supplier.id,
                user_id: estoque.id,
                received_by: received_ts.map(|_| estoque.id),
                invoice_number: po_spec.invoice_number.map(str::to_string),
                status: po_spec.status,
                issue_date,
                due_date,
                received_at: received_ts,
                total_cents,
                installments: po_spec.installments,
                notes: Some(po_spec.notes.to_string()),
                created_at: created_ts,
                updated_at: received_ts.unwrap_or(created_ts),
            })
            .await?;

            for item in po_spec.items {
                let product = products.get_mut(item.sku).expect("product exists for purchase item");
                let line_total = line_cost_cents(item.qty_milli, item.unit_cost_cents)?;

                let (previous_cost, new_cost) = if po_spec.status == PurchaseStatus::Received {
                    let prev = product.cost_price_cents;
                    let next = weighted_avg_cost(product.stock_milli, prev, item.qty_milli, item.unit_cost_cents)?;
                    update!(product { cost_price_cents: next }).await?;

                    let mv = record_movement(MoveStockCmd {
                        product_id: product.id,
                        user_id: estoque.id,
                        movement_type: StockMovementType::Compra,
                        quantity_delta_milli: item.qty_milli,
                        unit_cost_cents: Some(item.unit_cost_cents),
                        reference_type: Some("purchase_order".to_string()),
                        reference_id: Some(po.id),
                        document_number: po_spec
                            .invoice_number
                            .map(str::to_string)
                            .or_else(|| Some(po.code.clone())),
                        reason: format!("Recebimento de compra {}", po.code),
                        allow_inactive: false,
                    })
                    .await?;

                    if let Some(ts) = received_ts {
                        set_stock_movement_timestamp(mv.id, ts).await?;
                    }
                    product.stock_milli = mv.balance_after_milli;

                    (Some(prev), Some(next))
                } else {
                    (None, None)
                };

                create!(PurchaseItem {
                    purchase_order_id: po.id,
                    product_id: product.id,
                    quantity_milli: item.qty_milli,
                    unit_cost_cents: item.unit_cost_cents,
                    line_total_cents: line_total,
                    previous_cost_cents: previous_cost,
                    new_cost_cents: new_cost,
                    created_at: created_ts,
                })
                .await?;
            }

            if po_spec.status == PurchaseStatus::Received {
                create_installments(CreateInstallmentsCmd {
                    entry_type: FinancialEntryType::Payable,
                    category_id: purchase_cat.id,
                    description_prefix: format!("Compra {} — {}", po.code, supplier.name),
                    customer_id: None,
                    supplier_id: Some(supplier.id),
                    sale_id: None,
                    purchase_order_id: Some(po.id),
                    cash_session_id: None,
                    user_id: estoque.id,
                    payment_method: Some(PaymentMethod::Boleto),
                    total_cents,
                    installments: po_spec.installments,
                    competence_date: issue_date,
                    first_due_date: due_date,
                    interval_days: 30,
                    notes: po_spec.invoice_number.map(|nf| format!("Nota Fiscal {nf}")),
                })
                .await?;

                let audit = record_audit(AuditCmd {
                    user_id: Some(estoque.id),
                    action: "purchase.received".to_string(),
                    entity_type: "purchase_order".to_string(),
                    entity_id: Some(po.id),
                    summary: format!("Pedido de compra {} recebido ({})", po.code, supplier.name),
                    metadata: Some(serde_json::json!({
                        "code": po.code,
                        "invoice_number": po.invoice_number,
                        "total_cents": total_cents,
                        "installments": po.installments,
                    })),
                    ip_address: Some("127.0.0.1".to_string()),
                })
                .await?;
                if let Some(ts) = received_ts {
                    set_audit_timestamp(audit.id, ts).await?;
                }
            }
        }

        // 3. Seed 3 Cash Sessions (2 closed + 1 OPEN on CX-01 for caixa@artemis.local)
        let cx01 = &registers["CX-01"];

        let s0_open_ts = historical_ts(&local_now, 13, 8, 0);
        let s0_close_ts = historical_ts(&local_now, 8, 19, 0);
        let s1_open_ts = historical_ts(&local_now, 7, 8, 0);
        let s1_close_ts = historical_ts(&local_now, 1, 19, 0);
        let (s2_open_ts, s2_sup_ts, s2_sale1_ts, s2_sale2_ts, s2_sangria_ts, s2_sale3_ts) = today_timeline(&local_now)?;

        let mut session0 = create!(CashSession {
            cash_register_id: cx01.id,
            user_id: caixa.id,
            closed_by: Some(gerente.id),
            status: CashSessionStatus::Closed,
            opening_balance_cents: 20_000,
            opened_at: s0_open_ts,
            closed_at: Some(s0_close_ts),
            expected_cash_cents: None::<i64>,
            expected_pix_cents: None::<i64>,
            expected_debit_cents: None::<i64>,
            expected_credit_cents: None::<i64>,
            expected_crediario_cents: None::<i64>,
            counted_cash_cents: None::<i64>,
            counted_pix_cents: None::<i64>,
            counted_debit_cents: None::<i64>,
            counted_credit_cents: None::<i64>,
            counted_crediario_cents: None::<i64>,
            difference_cash_cents: None::<i64>,
            difference_total_cents: None::<i64>,
            opening_notes: Some("Abertura turno semanal — fundo padrão R$ 200,00".to_string()),
            closing_notes: Some("Conferência zerada sem divergências.".to_string()),
            created_at: s0_open_ts,
            updated_at: s0_close_ts,
        })
        .await?;

        let mut session1 = create!(CashSession {
            cash_register_id: cx01.id,
            user_id: gerente.id,
            closed_by: Some(admin.id),
            status: CashSessionStatus::Closed,
            opening_balance_cents: 25_000,
            opened_at: s1_open_ts,
            closed_at: Some(s1_close_ts),
            expected_cash_cents: None::<i64>,
            expected_pix_cents: None::<i64>,
            expected_debit_cents: None::<i64>,
            expected_credit_cents: None::<i64>,
            expected_crediario_cents: None::<i64>,
            counted_cash_cents: None::<i64>,
            counted_pix_cents: None::<i64>,
            counted_debit_cents: None::<i64>,
            counted_credit_cents: None::<i64>,
            counted_crediario_cents: None::<i64>,
            difference_cash_cents: None::<i64>,
            difference_total_cents: None::<i64>,
            opening_notes: Some("Abertura turno gerencial".to_string()),
            closing_notes: Some("Pequena quebra de caixa (-R$ 2,50) em moedas de troco.".to_string()),
            created_at: s1_open_ts,
            updated_at: s1_close_ts,
        })
        .await?;

        let session2 = create!(CashSession {
            cash_register_id: cx01.id,
            user_id: caixa.id,
            closed_by: None::<i64>,
            status: CashSessionStatus::Open,
            opening_balance_cents: 20_000,
            opened_at: s2_open_ts,
            closed_at: None::<Timestamp>,
            expected_cash_cents: None::<i64>,
            expected_pix_cents: None::<i64>,
            expected_debit_cents: None::<i64>,
            expected_credit_cents: None::<i64>,
            expected_crediario_cents: None::<i64>,
            counted_cash_cents: None::<i64>,
            counted_pix_cents: None::<i64>,
            counted_debit_cents: None::<i64>,
            counted_credit_cents: None::<i64>,
            counted_crediario_cents: None::<i64>,
            difference_cash_cents: None::<i64>,
            difference_total_cents: None::<i64>,
            opening_notes: Some("Fundo de troco inicial do dia (CX-01)".to_string()),
            closing_notes: None::<String>,
            created_at: s2_open_ts,
            updated_at: s2_open_ts,
        })
        .await?;

        let session_ids = [session0.id, session1.id, session2.id];
        let mut session_expected = [
            SessionExpected {
                cash: 20_000,
                ..Default::default()
            },
            SessionExpected {
                cash: 25_000,
                ..Default::default()
            },
            SessionExpected {
                cash: 20_000,
                ..Default::default()
            },
        ];

        // Cash movements across sessions
        create!(CashMovement {
            cash_session_id: session0.id,
            user_id: caixa.id,
            movement_type: CashMovementType::Suprimento,
            amount_cents: 5_000,
            reason: "Reforço de moedas e cédulas de R$ 2,00".to_string(),
            created_at: historical_ts(&local_now, 12, 9, 0),
        })
        .await?;
        session_expected[0].cash += 5_000;

        create!(CashMovement {
            cash_session_id: session1.id,
            user_id: gerente.id,
            movement_type: CashMovementType::Sangria,
            amount_cents: 10_000,
            reason: "Recolhimento de excesso para cofre".to_string(),
            created_at: historical_ts(&local_now, 3, 18, 0),
        })
        .await?;
        session_expected[1].cash -= 10_000;

        create!(CashMovement {
            cash_session_id: session2.id,
            user_id: caixa.id,
            movement_type: CashMovementType::Suprimento,
            amount_cents: 10_000,
            reason: "Reforço de troco da abertura da manhã".to_string(),
            created_at: s2_sup_ts,
        })
        .await?;
        session_expected[2].cash += 10_000;

        create!(CashMovement {
            cash_session_id: session2.id,
            user_id: caixa.id,
            movement_type: CashMovementType::Sangria,
            amount_cents: 8_000,
            reason: "Sangria preventiva para cofre central".to_string(),
            created_at: s2_sangria_ts,
        })
        .await?;
        session_expected[2].cash -= 8_000;

        // 4. Seed 16 Sales (VND-000001..VND-000016)
        let today_sale_timestamps = [s2_sale1_ts, s2_sale2_ts, s2_sale3_ts];
        let mut today_sale_cursor = 0usize;

        for sale_spec in SALES {
            let seller = &users[sale_spec.user_email];
            let customer_id = sale_spec.customer_doc.map(|doc| customers[doc].id);
            let session_id = session_ids[sale_spec.session_idx];

            let sold_at = if sale_spec.days_ago == 0 {
                let ts = today_sale_timestamps[today_sale_cursor];
                today_sale_cursor += 1;
                ts
            } else {
                historical_ts(&local_now, sale_spec.days_ago, sale_spec.hour, sale_spec.minute)
            };
            let sold_date = sold_at.in_tz(&tz).map(|z| z.date()).unwrap_or(today);

            let mut subtotal_cents = 0_i64;
            let mut item_discounts_cents = 0_i64;
            let mut total_cost_cents = 0_i64;
            let mut computed_lines = Vec::with_capacity(sale_spec.lines.len());

            for line in sale_spec.lines {
                let prod = &products[line.sku];
                let line_gross = line_gross_cents(line.qty_milli, prod.sale_price_cents)?;
                let line_cost = line_cost_cents(line.qty_milli, prod.cost_price_cents)?;
                let line_total = line_gross - line.discount_cents;
                subtotal_cents += line_gross;
                item_discounts_cents += line.discount_cents;
                total_cost_cents += line_cost;
                computed_lines.push((
                    prod.id,
                    prod.sku.clone(),
                    prod.name.clone(),
                    prod.unit.as_str().to_string(),
                    line.qty_milli,
                    prod.sale_price_cents,
                    prod.cost_price_cents,
                    line_gross,
                    line.discount_cents,
                    line_total,
                    line_cost,
                ));
            }

            let discount_cents = item_discounts_cents + sale_spec.order_discount_cents;
            let total_cents = subtotal_cents - discount_cents;

            let payment_rows: Vec<(PaymentMethod, i64, i64, i64, i32, Option<i64>)> = match sale_spec.payment {
                SalePaymentPlan::Single {
                    method,
                    installments,
                    cash_extra_cents,
                    first_due_offset_from_today,
                } => {
                    let change = if method == PaymentMethod::Dinheiro {
                        cash_extra_cents
                    } else {
                        0
                    };
                    vec![(
                        method,
                        total_cents + change,
                        change,
                        total_cents,
                        installments,
                        first_due_offset_from_today,
                    )]
                }
                SalePaymentPlan::MixedPixAndCash {
                    pix_share_pct,
                    cash_change_cents,
                } => {
                    let pix_net = (total_cents * pix_share_pct) / 100;
                    let cash_net = total_cents - pix_net;
                    vec![
                        (PaymentMethod::Pix, pix_net, 0, pix_net, 1, None),
                        (
                            PaymentMethod::Dinheiro,
                            cash_net + cash_change_cents,
                            cash_change_cents,
                            cash_net,
                            1,
                            None,
                        ),
                    ]
                }
            };

            let paid_cents: i64 = payment_rows.iter().map(|p| p.1).sum();
            let change_cents: i64 = payment_rows.iter().map(|p| p.2).sum();

            let cancelled_at = if sale_spec.cancelled {
                Some(sold_at.plus(25.minutes()))
            } else {
                None
            };

            let sale = create!(Sale {
                code: sale_spec.code.to_string(),
                cash_session_id: session_id,
                user_id: seller.id,
                customer_id,
                status: if sale_spec.cancelled {
                    SaleStatus::Cancelled
                } else {
                    SaleStatus::Completed
                },
                subtotal_cents,
                order_discount_cents: sale_spec.order_discount_cents,
                discount_cents,
                total_cents,
                total_cost_cents,
                paid_cents,
                change_cents,
                notes: sale_spec.notes.map(str::to_string),
                sold_at,
                cancelled_at,
                cancelled_by: cancelled_at.map(|_| gerente.id),
                cancel_reason: sale_spec.cancel_reason.map(str::to_string),
                created_at: sold_at,
                updated_at: cancelled_at.unwrap_or(sold_at),
            })
            .await?;

            for (
                product_id,
                sku,
                name,
                unit,
                qty_milli,
                unit_price_cents,
                unit_cost_cents,
                line_gross_cents,
                line_discount_cents,
                line_total_cents,
                line_cost_cents,
            ) in &computed_lines
            {
                create!(SaleItem {
                    sale_id: sale.id,
                    product_id: *product_id,
                    product_sku: sku.clone(),
                    product_name: name.clone(),
                    unit: unit.clone(),
                    quantity_milli: *qty_milli,
                    unit_price_cents: *unit_price_cents,
                    unit_cost_cents: *unit_cost_cents,
                    line_gross_cents: *line_gross_cents,
                    discount_cents: *line_discount_cents,
                    line_total_cents: *line_total_cents,
                    line_cost_cents: *line_cost_cents,
                    created_at: sold_at,
                })
                .await?;

                let mv_out = record_movement(MoveStockCmd {
                    product_id: *product_id,
                    user_id: seller.id,
                    movement_type: StockMovementType::Venda,
                    quantity_delta_milli: -(*qty_milli),
                    unit_cost_cents: Some(*unit_cost_cents),
                    reference_type: Some("sale".to_string()),
                    reference_id: Some(sale.id),
                    document_number: Some(sale.code.clone()),
                    reason: format!("Venda PDV {}", sale.code),
                    allow_inactive: false,
                })
                .await?;
                set_stock_movement_timestamp(mv_out.id, sold_at).await?;
                if let Some(p) = products.get_mut(sku.as_str()) {
                    p.stock_milli = mv_out.balance_after_milli;
                }

                if let Some(cancel_ts) = cancelled_at {
                    let mv_back = record_movement(MoveStockCmd {
                        product_id: *product_id,
                        user_id: gerente.id,
                        movement_type: StockMovementType::EstornoVenda,
                        quantity_delta_milli: *qty_milli,
                        unit_cost_cents: Some(*unit_cost_cents),
                        reference_type: Some("sale".to_string()),
                        reference_id: Some(sale.id),
                        document_number: Some(sale.code.clone()),
                        reason: format!("Estorno de venda {}", sale.code),
                        allow_inactive: true,
                    })
                    .await?;
                    set_stock_movement_timestamp(mv_back.id, cancel_ts).await?;
                    if let Some(p) = products.get_mut(sku.as_str()) {
                        p.stock_milli = mv_back.balance_after_milli;
                    }
                }
            }

            for (method, amount_cents, change, net_amount_cents, installments, due_offset) in payment_rows {
                create!(SalePayment {
                    sale_id: sale.id,
                    method,
                    amount_cents,
                    change_cents: change,
                    net_amount_cents,
                    installments,
                    created_at: sold_at,
                })
                .await?;

                if !sale_spec.cancelled {
                    let exp = &mut session_expected[sale_spec.session_idx];
                    match method {
                        PaymentMethod::Dinheiro => exp.cash += net_amount_cents,
                        PaymentMethod::Pix => exp.pix += net_amount_cents,
                        PaymentMethod::CartaoDebito => exp.debit += net_amount_cents,
                        PaymentMethod::CartaoCredito => exp.credit += net_amount_cents,
                        PaymentMethod::Crediario => exp.crediario += net_amount_cents,
                        _ => {}
                    }
                }

                match method {
                    PaymentMethod::Dinheiro | PaymentMethod::Pix | PaymentMethod::CartaoDebito => {
                        create_entry(CreateEntryCmd {
                            entry_type: FinancialEntryType::Receivable,
                            category_id: sales_pdv_cat.id,
                            description: format!("Venda {} ({})", sale.code, method_label(method)),
                            customer_id,
                            supplier_id: None,
                            sale_id: Some(sale.id),
                            purchase_order_id: None,
                            cash_session_id: Some(session_id),
                            user_id: seller.id,
                            payment_method: Some(method),
                            installment_number: 1,
                            installment_total: 1,
                            amount_cents: net_amount_cents,
                            paid_cents: net_amount_cents,
                            status: FinancialEntryStatus::Paid,
                            competence_date: sold_date,
                            due_date: sold_date,
                            paid_at: Some(sold_at),
                            paid_by: Some(seller.id),
                            notes: None,
                        })
                        .await?;

                        if let Some(cancel_ts) = cancelled_at {
                            create_entry(CreateEntryCmd {
                                entry_type: FinancialEntryType::Payable,
                                category_id: sales_refund_cat.id,
                                description: format!("Estorno venda {}", sale.code),
                                customer_id,
                                supplier_id: None,
                                sale_id: Some(sale.id),
                                purchase_order_id: None,
                                cash_session_id: Some(session_id),
                                user_id: gerente.id,
                                payment_method: Some(method),
                                installment_number: 1,
                                installment_total: 1,
                                amount_cents: net_amount_cents,
                                paid_cents: net_amount_cents,
                                status: FinancialEntryStatus::Paid,
                                competence_date: sold_date,
                                due_date: sold_date,
                                paid_at: Some(cancel_ts),
                                paid_by: Some(gerente.id),
                                notes: sale_spec.cancel_reason.map(str::to_string),
                            })
                            .await?;
                        }
                    }
                    PaymentMethod::CartaoCredito | PaymentMethod::Crediario => {
                        let first_due = due_offset
                            .map(|off| date_with_offset(today, off))
                            .unwrap_or_else(|| sold_date.plus(30.days()));

                        create_installments(CreateInstallmentsCmd {
                            entry_type: FinancialEntryType::Receivable,
                            category_id: sales_pdv_cat.id,
                            description_prefix: format!("Venda {} ({})", sale.code, method_label(method)),
                            customer_id,
                            supplier_id: None,
                            sale_id: Some(sale.id),
                            purchase_order_id: None,
                            cash_session_id: Some(session_id),
                            user_id: seller.id,
                            payment_method: Some(method),
                            total_cents: net_amount_cents,
                            installments,
                            competence_date: sold_date,
                            first_due_date: first_due,
                            interval_days: 30,
                            notes: None,
                        })
                        .await?;
                    }
                    _ => {}
                }
            }

            if sale_spec.cancelled {
                let audit = record_audit(AuditCmd {
                    user_id: Some(gerente.id),
                    action: "sale.cancelled".to_string(),
                    entity_type: "sale".to_string(),
                    entity_id: Some(sale.id),
                    summary: format!("Venda {} cancelada e estornada", sale.code),
                    metadata: Some(serde_json::json!({
                        "code": sale.code,
                        "total_cents": total_cents,
                        "reason": sale_spec.cancel_reason,
                    })),
                    ip_address: Some("127.0.0.1".to_string()),
                })
                .await?;
                if let Some(cancel_ts) = cancelled_at {
                    set_audit_timestamp(audit.id, cancel_ts).await?;
                }
            } else if sale_spec.days_ago == 0 || sale_spec.code == "VND-000001" || sale_spec.code == "VND-000002" {
                let audit = record_audit(AuditCmd {
                    user_id: Some(seller.id),
                    action: "sale.completed".to_string(),
                    entity_type: "sale".to_string(),
                    entity_id: Some(sale.id),
                    summary: format!("Venda {} finalizada no PDV", sale.code),
                    metadata: Some(serde_json::json!({
                        "code": sale.code,
                        "total_cents": total_cents,
                        "discount_cents": discount_cents,
                    })),
                    ip_address: Some("127.0.0.1".to_string()),
                })
                .await?;
                set_audit_timestamp(audit.id, sold_at).await?;
            }
        }

        // 5. Finalize closed Cash Session snapshots with exact mathematical reconciliation
        let exp0 = &session_expected[0];
        update!(session0 {
            expected_cash_cents: Some(exp0.cash),
            expected_pix_cents: Some(exp0.pix),
            expected_debit_cents: Some(exp0.debit),
            expected_credit_cents: Some(exp0.credit),
            expected_crediario_cents: Some(exp0.crediario),
            counted_cash_cents: Some(exp0.cash),
            counted_pix_cents: Some(exp0.pix),
            counted_debit_cents: Some(exp0.debit),
            counted_credit_cents: Some(exp0.credit),
            counted_crediario_cents: Some(exp0.crediario),
            difference_cash_cents: Some(0_i64),
            difference_total_cents: Some(0_i64),
        })
        .await?;

        let exp1 = &session_expected[1];
        let diff_cash_s1 = -250_i64; // -R$ 2,50
        update!(session1 {
            expected_cash_cents: Some(exp1.cash),
            expected_pix_cents: Some(exp1.pix),
            expected_debit_cents: Some(exp1.debit),
            expected_credit_cents: Some(exp1.credit),
            expected_crediario_cents: Some(exp1.crediario),
            counted_cash_cents: Some(exp1.cash + diff_cash_s1),
            counted_pix_cents: Some(exp1.pix),
            counted_debit_cents: Some(exp1.debit),
            counted_credit_cents: Some(exp1.credit),
            counted_crediario_cents: Some(exp1.crediario),
            difference_cash_cents: Some(diff_cash_s1),
            difference_total_cents: Some(diff_cash_s1),
        })
        .await?;

        // 6. Seed Operational Financial Entries (mix of paid, due in 7d, and 1 overdue)
        let first_of_month = local_now.first_of_month().map(|z| z.date()).unwrap_or(today);
        let month_competence = |days_ago: i64| -> Date {
            let candidate = today.minus(days_ago.days());
            if candidate < first_of_month {
                first_of_month
            } else {
                candidate
            }
        };

        // Paid operational expenses
        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-ALUGUEL"].id,
            description: "Aluguel mensal ponto comercial — Loja Campinas".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: admin.id,
            payment_method: Some(PaymentMethod::Transferencia),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 380_000,
            paid_cents: 380_000,
            status: FinancialEntryStatus::Paid,
            competence_date: month_competence(1),
            due_date: month_competence(1),
            paid_at: Some(historical_ts(&local_now, 1, 10, 0)),
            paid_by: Some(admin.id),
            notes: Some("Pago via TED bancária".to_string()),
        })
        .await?;

        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-INTERNET"].id,
            description: "Internet fibra óptica + licença PDV".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: gerente.id,
            payment_method: Some(PaymentMethod::Boleto),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 24_990,
            paid_cents: 24_990,
            status: FinancialEntryStatus::Paid,
            competence_date: month_competence(2),
            due_date: today.minus(2.days()),
            paid_at: Some(historical_ts(&local_now, 2, 15, 0)),
            paid_by: Some(gerente.id),
            notes: None,
        })
        .await?;

        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-TAXAS-CARTAO"].id,
            description: "Taxas de adquirente cartão débito/crédito".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: gerente.id,
            payment_method: Some(PaymentMethod::Transferencia),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 18_540,
            paid_cents: 18_540,
            status: FinancialEntryStatus::Paid,
            competence_date: today,
            due_date: today,
            paid_at: Some(historical_ts(&local_now, 1, 16, 0)),
            paid_by: Some(gerente.id),
            notes: None,
        })
        .await?;

        // Paid other revenue
        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Receivable,
            category_id: op_categories["OP-OUTRAS-REC"].id,
            description: "Bonificação de display promocional — Paulista Bebidas".to_string(),
            customer_id: None,
            supplier_id: Some(suppliers["34567890000172"].id),
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: gerente.id,
            payment_method: Some(PaymentMethod::Pix),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 35_000,
            paid_cents: 35_000,
            status: FinancialEntryStatus::Paid,
            competence_date: month_competence(1),
            due_date: today.minus(3.days()),
            paid_at: Some(historical_ts(&local_now, 3, 11, 20)),
            paid_by: Some(gerente.id),
            notes: Some("Verba de ponto extra de cervejas".to_string()),
        })
        .await?;

        // Pending OVERDUE payable (vencida!)
        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-MANUTENCAO"].id,
            description: "Manutenção preventiva freezer do açougue".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: admin.id,
            payment_method: Some(PaymentMethod::Boleto),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 42_000,
            paid_cents: 0,
            status: FinancialEntryStatus::Pending,
            competence_date: month_competence(3),
            due_date: today.minus(3.days()),
            paid_at: None,
            paid_by: None,
            notes: Some("Aguardando conferência da OS técnica".to_string()),
        })
        .await?;

        // Pending payables DUE WITHIN 7 DAYS
        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-ENERGIA"].id,
            description: "Conta de energia elétrica CPFL — Loja".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: gerente.id,
            payment_method: Some(PaymentMethod::Boleto),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 89_000,
            paid_cents: 0,
            status: FinancialEntryStatus::Pending,
            competence_date: today,
            due_date: today.plus(3.days()),
            paid_at: None,
            paid_by: None,
            notes: None,
        })
        .await?;

        create_entry(CreateEntryCmd {
            entry_type: FinancialEntryType::Payable,
            category_id: op_categories["OP-FOLHA"].id,
            description: "Adiantamento salarial equipe operacional".to_string(),
            customer_id: None,
            supplier_id: None,
            sale_id: None,
            purchase_order_id: None,
            cash_session_id: None,
            user_id: admin.id,
            payment_method: Some(PaymentMethod::Transferencia),
            installment_number: 1,
            installment_total: 1,
            amount_cents: 450_000,
            paid_cents: 0,
            status: FinancialEntryStatus::Pending,
            competence_date: today,
            due_date: today.plus(5.days()),
            paid_at: None,
            paid_by: None,
            notes: None,
        })
        .await?;

        // 7. Seed Administrative & Session Audit Logs
        let audit_init = record_audit(AuditCmd {
            user_id: Some(admin.id),
            action: "company_settings.initialized".to_string(),
            entity_type: "company_settings".to_string(),
            entity_id: Some(settings.id),
            summary: format!("Empresa {} configurada no Artemis ERP", settings.trade_name),
            metadata: Some(serde_json::json!({
                "trade_name": settings.trade_name,
                "cnpj": settings.cnpj,
                "cost_method": settings.cost_method,
            })),
            ip_address: Some("127.0.0.1".to_string()),
        })
        .await?;
        set_audit_timestamp(audit_init.id, initial_ts).await?;

        let audit_s0_close = record_audit(AuditCmd {
            user_id: Some(gerente.id),
            action: "cash_session.closed".to_string(),
            entity_type: "cash_session".to_string(),
            entity_id: Some(session0.id),
            summary: "Sessão do CX-01 fechada sem divergências".to_string(),
            metadata: Some(serde_json::json!({
                "register": "CX-01",
                "expected_cash_cents": exp0.cash,
                "difference_cash_cents": 0,
            })),
            ip_address: Some("127.0.0.1".to_string()),
        })
        .await?;
        set_audit_timestamp(audit_s0_close.id, s0_close_ts).await?;

        let audit_s1_close = record_audit(AuditCmd {
            user_id: Some(admin.id),
            action: "cash_session.closed".to_string(),
            entity_type: "cash_session".to_string(),
            entity_id: Some(session1.id),
            summary: "Sessão do CX-01 fechada com quebra de -R$ 2,50".to_string(),
            metadata: Some(serde_json::json!({
                "register": "CX-01",
                "expected_cash_cents": exp1.cash,
                "counted_cash_cents": exp1.cash + diff_cash_s1,
                "difference_cash_cents": diff_cash_s1,
            })),
            ip_address: Some("127.0.0.1".to_string()),
        })
        .await?;
        set_audit_timestamp(audit_s1_close.id, s1_close_ts).await?;

        let audit_s2_open = record_audit(AuditCmd {
            user_id: Some(caixa.id),
            action: "cash_session.opened".to_string(),
            entity_type: "cash_session".to_string(),
            entity_id: Some(session2.id),
            summary: "Sessão aberta no Caixa 01 - Principal (fundo R$ 200,00)".to_string(),
            metadata: Some(serde_json::json!({
                "register": "CX-01",
                "opening_balance_cents": 20_000,
            })),
            ip_address: Some("127.0.0.1".to_string()),
        })
        .await?;
        set_audit_timestamp(audit_s2_open.id, s2_open_ts).await?;

        Ok(())
    })
    .await
}

async fn seed_users() -> laravel::Result<HashMap<&'static str, User>> {
    let mut map = HashMap::with_capacity(USERS.len());
    for spec in USERS {
        let user = if let Some(existing) = User::first_where(User::email.eq(spec.email)).await? {
            existing
        } else {
            create!(User {
                name: spec.name,
                email: spec.email,
                email_verified_at: laravel::now(),
                password: "artemis123",
                role: spec.role,
                active: true,
            })
            .await?
        };
        map.insert(spec.email, user);
    }
    Ok(map)
}

async fn seed_categories() -> laravel::Result<HashMap<&'static str, Category>> {
    let mut map = HashMap::with_capacity(CATEGORIES.len());
    for spec in CATEGORIES {
        let cat = if let Some(existing) = Category::first_where(Category::slug.eq(spec.slug)).await? {
            existing
        } else {
            create!(Category {
                name: spec.name,
                slug: spec.slug,
                description: Some(spec.description.to_string()),
                active: true,
            })
            .await?
        };
        map.insert(spec.slug, cat);
    }
    Ok(map)
}

async fn seed_products(
    categories: &HashMap<&'static str, Category>,
) -> laravel::Result<HashMap<&'static str, Product>> {
    let mut map = HashMap::with_capacity(PRODUCTS.len());
    for spec in PRODUCTS {
        let product = if let Some(existing) = Product::first_where(Product::sku.eq(spec.sku)).await? {
            existing
        } else {
            let category_id = categories.get(spec.category_slug).map(|c| c.id);
            create!(Product {
                category_id,
                sku: spec.sku,
                barcode: Some(spec.barcode.to_string()),
                name: spec.name,
                description: None::<String>,
                unit: spec.unit,
                cost_price_cents: spec.cost_price_cents,
                sale_price_cents: spec.sale_price_cents,
                stock_milli: 0_i64,
                min_stock_milli: spec.min_stock_milli,
                image_url: None::<String>,
                active: true,
            })
            .await?
        };
        map.insert(spec.sku, product);
    }
    Ok(map)
}

async fn seed_customers() -> laravel::Result<HashMap<&'static str, Customer>> {
    let mut map = HashMap::with_capacity(CUSTOMERS.len());
    for spec in CUSTOMERS {
        let customer = if let Some(existing) = Customer::first_where(Customer::document.eq(spec.document)).await? {
            existing
        } else {
            create!(Customer {
                person_type: spec.person_type,
                name: spec.name,
                document: Some(spec.document.to_string()),
                phone: Some(spec.phone.to_string()),
                email: Some(spec.email.to_string()),
                address: Some(spec.address.to_string()),
                credit_limit_cents: spec.credit_limit_cents,
                notes: Some(spec.notes.to_string()),
                active: true,
            })
            .await?
        };
        map.insert(spec.document, customer);
    }
    Ok(map)
}

async fn seed_suppliers() -> laravel::Result<HashMap<&'static str, Supplier>> {
    let mut map = HashMap::with_capacity(SUPPLIERS.len());
    for spec in SUPPLIERS {
        let supplier = if let Some(existing) = Supplier::first_where(Supplier::cnpj.eq(spec.cnpj)).await? {
            existing
        } else {
            create!(Supplier {
                name: spec.name,
                trade_name: Some(spec.trade_name.to_string()),
                cnpj: Some(spec.cnpj.to_string()),
                contact_name: Some(spec.contact_name.to_string()),
                phone: Some(spec.phone.to_string()),
                email: Some(spec.email.to_string()),
                address: Some(spec.address.to_string()),
                payment_terms_days: spec.payment_terms_days,
                notes: None::<String>,
                active: true,
            })
            .await?
        };
        map.insert(spec.cnpj, supplier);
    }
    Ok(map)
}

async fn seed_cash_registers() -> laravel::Result<HashMap<&'static str, CashRegister>> {
    let specs = [("CX-01", "Caixa 01 - Principal"), ("CX-02", "Caixa 02 - Rápido")];
    let mut map = HashMap::with_capacity(specs.len());
    for (code, name) in specs {
        let register = if let Some(existing) = CashRegister::first_where(CashRegister::code.eq(code)).await? {
            existing
        } else {
            create!(CashRegister {
                code,
                name,
                active: true,
            })
            .await?
        };
        map.insert(code, register);
    }
    Ok(map)
}

async fn seed_operational_categories() -> laravel::Result<HashMap<&'static str, FinancialCategory>> {
    let mut map = HashMap::with_capacity(OPERATIONAL_CATEGORIES.len());
    for spec in OPERATIONAL_CATEGORIES {
        let cat = if let Some(existing) = FinancialCategory::first_where(FinancialCategory::code.eq(spec.code)).await? {
            existing
        } else {
            create!(FinancialCategory {
                code: spec.code,
                name: spec.name,
                kind: spec.kind,
                dre_group: spec.dre_group,
                is_system: false,
                active: true,
            })
            .await?
        };
        map.insert(spec.code, cat);
    }
    Ok(map)
}

fn historical_ts(local_now: &ZonedDateTime, days_ago: i64, hour: i8, minute: i8) -> Timestamp {
    let day = if days_ago == 0 {
        local_now.date()
    } else {
        local_now.date().minus(days_ago.days())
    };
    day.at(hour, minute, 0, 0)
        .in_tz(local_now.time_zone().iana_name().unwrap_or("UTC"))
        .map(|z| z.timestamp())
        .unwrap_or_else(|_| local_now.minus(days_ago.days()).timestamp())
}

fn today_timeline(
    local_now: &ZonedDateTime,
) -> laravel::Result<(Timestamp, Timestamp, Timestamp, Timestamp, Timestamp, Timestamp)> {
    let day_start = local_now.start_of_day()?.timestamp();
    let now_ts = local_now.timestamp();
    let elapsed_secs = now_ts.as_second().saturating_sub(day_start.as_second()).max(60);

    let at = |preferred_secs: i64, frac_num: i64, frac_den: i64| -> Timestamp {
        let scaled = (elapsed_secs * frac_num) / frac_den;
        let offset = preferred_secs.min(scaled).max(1);
        day_start.plus(offset.seconds())
    };

    Ok((
        at(8 * 3600, 1, 6),
        at(8 * 3600 + 1800, 2, 6),
        at(9 * 3600 + 900, 3, 6),
        at(10 * 3600 + 2400, 4, 6),
        at(11 * 3600, 5, 6),
        at(11 * 3600 + 2700, 11, 12),
    ))
}

fn date_with_offset(base: Date, offset_days: i64) -> Date {
    if offset_days >= 0 {
        base.plus(offset_days.days())
    } else {
        base.minus((-offset_days).days())
    }
}

fn method_label(method: PaymentMethod) -> &'static str {
    match method {
        PaymentMethod::Dinheiro => "Dinheiro",
        PaymentMethod::Pix => "PIX",
        PaymentMethod::CartaoDebito => "Cartão de Débito",
        PaymentMethod::CartaoCredito => "Cartão de Crédito",
        PaymentMethod::Crediario => "Crediário",
        PaymentMethod::Boleto => "Boleto",
        PaymentMethod::Transferencia => "Transferência",
    }
}

async fn set_stock_movement_timestamp(id: i64, ts: Timestamp) -> laravel::Result<()> {
    db::query!("UPDATE stock_movements SET created_at = {ts} WHERE id = {id}")
        .update()
        .await?;
    Ok(())
}

async fn set_audit_timestamp(id: i64, ts: Timestamp) -> laravel::Result<()> {
    db::query!("UPDATE audit_logs SET created_at = {ts} WHERE id = {id}")
        .update()
        .await?;
    Ok(())
}
