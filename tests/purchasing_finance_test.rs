use app::domain::ledger::finance::{CreateEntryCmd, SystemCategory, create_entry, resolve_system_category};
use app::models::{
    CashRegister, CashSession, CashSessionStatus, Category, CompanySettings, CostMethod, DreGroup, FinancialCategory,
    FinancialEntry, FinancialEntryStatus, FinancialEntryType, PaymentMethod, Product, PurchaseItem, PurchaseOrder,
    PurchaseStatus, Sale, SaleItem, SaleStatus, StockMovement, StockMovementType, Supplier, Unit, User,
};
use app::seeders;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

async fn create_supplier(name: &str, payment_terms_days: i32) -> laravel::Result<Supplier> {
    create!(Supplier {
        name,
        trade_name: Some(format!("{name} Fantasia")),
        cnpj: None::<String>,
        contact_name: Some("Contato Comercial".to_string()),
        phone: Some("(19) 3333-4444".to_string()),
        email: None::<String>,
        address: None::<String>,
        payment_terms_days,
        notes: None::<String>,
        active: true,
    })
    .await
}

async fn create_product(
    sku: &str,
    name: &str,
    unit: Unit,
    cost_price_cents: i64,
    sale_price_cents: i64,
    stock_milli: i64,
) -> laravel::Result<Product> {
    let category = match Category::first_where(Category::slug.eq("geral-teste")).await? {
        Some(existing) => existing,
        None => {
            create!(Category {
                name: "Geral Teste",
                slug: "geral-teste",
                description: None::<String>,
                active: true,
            })
            .await?
        }
    };

    create!(Product {
        category_id: Some(category.id),
        sku,
        barcode: None::<String>,
        name,
        description: None::<String>,
        unit,
        cost_price_cents,
        sale_price_cents,
        stock_milli,
        min_stock_milli: 1000,
        image_url: None::<String>,
        active: true,
    })
    .await
}

#[laravel::test]
async fn t_be_09_purchase_receipt_updates_stock_weighted_cost_generates_payables_and_is_idempotent(
    app: Application,
) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;
    let supplier = create_supplier("Distribuidora Alfa", 15).await?;

    // T-BE-09 exact scenario: 2 UN at R$ 10,00 receives 3 UN at R$ 15,00 -> 5 UN at R$ 13,00
    let product = create_product("SKU-TBE09", "Café Torrado 500g", Unit::Un, 1000, 2200, 2000).await?;

    let today = laravel::time::today();
    let due_date = today.plus(15.days());

    app.post("/compras")
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "invoice_number": "NF-009876",
            "issue_date": today.to_string(),
            "due_date": due_date.to_string(),
            "installments": 2,
            "status": "draft",
            "notes": "Pedido de reposição mensal",
            "items": [
                {
                    "product_id": product.id,
                    "quantity_milli": 3000,
                    "unit_cost_cents": 1500
                }
            ]
        }))
        .await
        .assert_redirect();

    let order = PurchaseOrder::query()
        .order_by(PurchaseOrder::id.desc())
        .first()
        .await?
        .expect("purchase order created");

    assert_eq!(order.code, format!("CMP-{:06}", order.id));
    assert_eq!(order.status, PurchaseStatus::Draft);
    assert_eq!(order.total_cents, 4500);
    assert_eq!(order.installments, 2);

    // Index list with filters & create/edit pages render cleanly
    app.get(format!("/compras?status=draft&search={}", order.code))
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Purchasing/Index")
        .equals("orders.total", 1);

    app.get("/compras/nova")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Purchasing/Form");

    app.get(format!("/compras/{}/editar", order.id))
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Purchasing/Form");

    // Cost preview on detail page before receiving
    app.get(format!("/compras/{}", order.id))
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Purchasing/Show")
        .equals("cost_previews.0.current_cost_cents", 1000)
        .equals("cost_previews.0.projected_cost_cents", 1300)
        .equals("cost_previews.0.current_stock_milli", 2000)
        .equals("cost_previews.0.projected_stock_milli", 5000);

    // Transition draft -> ordered
    app.post(format!("/compras/{}/ordenar", order.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to(format!("/compras/{}", order.id));

    let ordered = PurchaseOrder::find_or_fail(order.id).await?;
    assert_eq!(ordered.status, PurchaseStatus::Ordered);

    // Atomic receipt
    app.post(format!("/compras/{}/receber", order.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to(format!("/compras/{}", order.id));

    let received = PurchaseOrder::find_or_fail(order.id).await?;
    assert_eq!(received.status, PurchaseStatus::Received);
    assert!(received.received_at.is_some());
    assert_eq!(received.received_by, Some(admin.id));

    let updated_product = Product::find_or_fail(product.id).await?;
    assert_eq!(updated_product.stock_milli, 5000);
    assert_eq!(updated_product.cost_price_cents, 1300);

    let item = PurchaseItem::first_where(PurchaseItem::purchase_order_id.eq(order.id))
        .await?
        .expect("purchase item");
    assert_eq!(item.previous_cost_cents, Some(1000));
    assert_eq!(item.new_cost_cents, Some(1300));

    let movements = StockMovement::query()
        .filter(StockMovement::product_id.eq(product.id))
        .get()
        .await?;
    assert_eq!(movements.len(), 1);
    assert_eq!(movements[0].movement_type, StockMovementType::Compra);
    assert_eq!(movements[0].balance_before_milli, 2000);
    assert_eq!(movements[0].quantity_delta_milli, 3000);
    assert_eq!(movements[0].balance_after_milli, 5000);
    assert_eq!(movements[0].unit_cost_cents, 1500);
    assert_eq!(movements[0].document_number.as_deref(), Some("NF-009876"));

    let payables = FinancialEntry::query()
        .with(FinancialEntry::category)
        .filter(FinancialEntry::purchase_order_id.eq(order.id))
        .order_by(FinancialEntry::installment_number)
        .get()
        .await?;
    assert_eq!(payables.len(), 2);
    assert_eq!(payables[0].entry_type, FinancialEntryType::Payable);
    assert_eq!(payables[0].category.dre_group, DreGroup::CmvEstoque);
    assert_eq!(payables[0].supplier_id, Some(supplier.id));
    assert_eq!(payables[0].amount_cents, 2250);
    assert_eq!(payables[0].due_date, due_date);
    assert_eq!(payables[1].amount_cents, 2250);
    assert_eq!(payables[1].due_date, due_date.plus(30.days()));

    app.assert_database_has(
        "audit_logs",
        json!({
            "action": "purchase.received",
            "entity_type": "purchase_order",
            "entity_id": order.id,
        }),
    )
    .await;

    // 2nd receive attempt MUST fail with 409 Conflict without duplicating stock or payables
    app.post(format!("/compras/{}/receber", order.id))
        .acting_as(&admin)
        .await
        .assert_status(409);

    let product_after_retry = Product::find_or_fail(product.id).await?;
    assert_eq!(product_after_retry.stock_milli, 5000);
    assert_eq!(product_after_retry.cost_price_cents, 1300);
    assert_eq!(
        FinancialEntry::query()
            .filter(FinancialEntry::purchase_order_id.eq(order.id))
            .count()
            .await?,
        2
    );

    // Editing a received order MUST fail with 409
    app.put(format!("/compras/{}", order.id))
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "invoice_number": "NF-EDIT",
            "issue_date": today.to_string(),
            "due_date": due_date.to_string(),
            "installments": 1,
            "items": [
                {
                    "product_id": product.id,
                    "quantity_milli": 1000,
                    "unit_cost_cents": 1500
                }
            ]
        }))
        .await
        .assert_status(409);

    Ok(())
}

#[laravel::test]
async fn purchase_validates_units_edits_draft_and_supports_last_cost_method(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;
    let supplier = create_supplier("Fornecedor Fracionado", 30).await?;
    let discrete_prod = create_product("SKU-UN", "Arroz 5kg", Unit::Un, 2000, 3200, 1000).await?;
    let weight_prod = create_product("SKU-KG", "Queijo Mussarela", Unit::Kg, 3000, 4800, 2000).await?;

    let today = laravel::time::today();

    // Fractional quantity on discrete UN must be rejected with 422
    app.post("/compras")
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.plus(30.days()).to_string(),
            "installments": 1,
            "items": [
                {
                    "product_id": discrete_prod.id,
                    "quantity_milli": 1500,
                    "unit_cost_cents": 2000
                }
            ]
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["items.0.quantity_milli"]);

    // Fractional KG works with half-up rounding: 1.250 KG * R$ 39,90 = 4987.5 -> 4988 cents
    app.post("/compras")
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.plus(30.days()).to_string(),
            "installments": 1,
            "items": [
                {
                    "product_id": weight_prod.id,
                    "quantity_milli": 1250,
                    "unit_cost_cents": 3990
                }
            ]
        }))
        .await
        .assert_redirect();

    let order = PurchaseOrder::query()
        .order_by(PurchaseOrder::id.desc())
        .first()
        .await?
        .expect("order created");
    assert_eq!(order.total_cents, 4988);

    // Edit draft before receipt (change cost to 4200 cents)
    app.put(format!("/compras/{}", order.id))
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "invoice_number": "NF-KG-01",
            "issue_date": today.to_string(),
            "due_date": today.plus(30.days()).to_string(),
            "installments": 1,
            "items": [
                {
                    "product_id": weight_prod.id,
                    "quantity_milli": 1000,
                    "unit_cost_cents": 4200
                }
            ]
        }))
        .await
        .assert_redirect();

    // Switch cost_method to last_cost and receive directly from draft
    let mut settings = CompanySettings::find_or_fail(1).await?;
    update!(settings {
        cost_method: CostMethod::LastCost
    })
    .await?;

    app.post(format!("/compras/{}/receber", order.id))
        .acting_as(&admin)
        .await
        .assert_redirect();

    let updated = Product::find_or_fail(weight_prod.id).await?;
    assert_eq!(updated.stock_milli, 3000);
    assert_eq!(updated.cost_price_cents, 4200);

    Ok(())
}

#[laravel::test]
async fn t_be_10_finance_settlement_overdue_filter_categories_cashflow_and_dre_identities(
    app: Application,
) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let gerente = User::factory().gerente().create().await?;
    let today = laravel::time::today();

    // 1. Custom Financial Category CRUD + System Category protection
    let sys_purchase_cat = resolve_system_category(SystemCategory::MerchandisePurchase).await?;

    // System category cannot be deleted or have code/kind/dre_group altered
    app.delete(format!("/financeiro/categorias/{}", sys_purchase_cat.id))
        .acting_as(&gerente)
        .await
        .assert_unprocessable();

    app.put(format!("/financeiro/categorias/{}", sys_purchase_cat.id))
        .acting_as(&gerente)
        .json(json!({
            "code": "HACKED-CODE",
            "name": sys_purchase_cat.name,
            "kind": "despesa",
            "dre_group": "despesa_operacional",
            "active": true
        }))
        .await
        .assert_unprocessable();

    // Create operational expense & other revenue categories
    app.post("/financeiro/categorias")
        .acting_as(&gerente)
        .json(json!({
            "code": "DESP-ALUGUEL",
            "name": "Aluguel e Condomínio",
            "kind": "despesa",
            "dre_group": "despesa_operacional",
            "active": true
        }))
        .await
        .assert_redirect_to("/financeiro/categorias");

    app.post("/financeiro/categorias")
        .acting_as(&gerente)
        .json(json!({
            "code": "REC-BONIF",
            "name": "Bonificações de Fornecedores",
            "kind": "receita",
            "dre_group": "outras_receitas",
            "active": true
        }))
        .await
        .assert_redirect_to("/financeiro/categorias");

    let rent_cat = FinancialCategory::first_where(FinancialCategory::code.eq("DESP-ALUGUEL"))
        .await?
        .expect("rent category");
    let bonus_cat = FinancialCategory::first_where(FinancialCategory::code.eq("REC-BONIF"))
        .await?
        .expect("bonus category");

    // Custom category CRUD (update + delete unused; block delete when in use)
    app.post("/financeiro/categorias")
        .acting_as(&gerente)
        .json(json!({
            "code": "DESP-TEMP",
            "name": "Despesa Temporária",
            "kind": "despesa",
            "dre_group": "despesa_operacional",
            "active": true
        }))
        .await
        .assert_redirect_to("/financeiro/categorias");

    let temp_cat = FinancialCategory::first_where(FinancialCategory::code.eq("DESP-TEMP"))
        .await?
        .expect("temp category");

    app.put(format!("/financeiro/categorias/{}", temp_cat.id))
        .acting_as(&gerente)
        .json(json!({
            "code": "DESP-TEMP",
            "name": "Despesa Temporária Atualizada",
            "kind": "despesa",
            "dre_group": "despesa_operacional",
            "active": false
        }))
        .await
        .assert_redirect_to("/financeiro/categorias");
    assert!(!FinancialCategory::find_or_fail(temp_cat.id).await?.active);

    app.delete(format!("/financeiro/categorias/{}", temp_cat.id))
        .acting_as(&gerente)
        .await
        .assert_redirect_to("/financeiro/categorias");
    assert!(FinancialCategory::find(temp_cat.id).await?.is_none());

    app.get("/financeiro/categorias")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance/Categories/Index");

    // 2. Manual multi-installment entry creation (R$ 100,00 in 3x = 3334 + 3333 + 3333)
    app.post("/financeiro/lancamentos")
        .acting_as(&gerente)
        .json(json!({
            "entry_type": "payable",
            "category_id": rent_cat.id,
            "description": "Manutenção Preventiva",
            "amount_cents": 10000,
            "installments": 3,
            "competence_date": today.to_string(),
            "due_date": today.plus(10.days()).to_string(),
            "interval_days": 30
        }))
        .await
        .assert_redirect_to("/financeiro/contas-pagar");

    let installments = FinancialEntry::query()
        .filter(FinancialEntry::category_id.eq(rent_cat.id))
        .order_by(FinancialEntry::installment_number)
        .get()
        .await?;
    assert_eq!(installments.len(), 3);
    assert_eq!(
        installments.iter().map(|e| e.amount_cents).collect::<Vec<_>>(),
        vec![3334, 3333, 3333]
    );

    // Deleting a custom category that has linked entries MUST fail with 422
    app.delete(format!("/financeiro/categorias/{}", rent_cat.id))
        .acting_as(&gerente)
        .await
        .assert_unprocessable();

    // Edit pending 3rd installment works; editing settled 1st fails with 409
    let third_entry = &installments[2];
    app.put(format!("/financeiro/lancamentos/{}", third_entry.id))
        .acting_as(&gerente)
        .json(json!({
            "category_id": rent_cat.id,
            "description": "Manutenção Preventiva (3/3) Editada",
            "amount_cents": 3333,
            "competence_date": today.to_string(),
            "due_date": today.plus(75.days()).to_string(),
            "payment_method": "boleto"
        }))
        .await
        .assert_redirect_to("/financeiro/contas-pagar");

    assert_eq!(
        FinancialEntry::find_or_fail(third_entry.id).await?.description,
        "Manutenção Preventiva (3/3) Editada"
    );

    // 3. Atomic settlement (baixa) -> status='paid', 2nd settle -> 409 Conflict
    let first_entry = &installments[0];
    app.post(format!("/financeiro/lancamentos/{}/baixar", first_entry.id))
        .acting_as(&gerente)
        .json(json!({
            "payment_method": "pix",
            "notes": "Comprovante PIX #123"
        }))
        .await
        .assert_redirect_to("/financeiro/contas-pagar");

    let settled = FinancialEntry::find_or_fail(first_entry.id).await?;
    assert_eq!(settled.status, FinancialEntryStatus::Paid);
    assert_eq!(settled.paid_cents, 3334);
    assert!(settled.paid_at.is_some());
    assert_eq!(settled.paid_by, Some(gerente.id));
    assert_eq!(settled.payment_method, Some(PaymentMethod::Pix));

    app.assert_database_has(
        "audit_logs",
        json!({
            "action": "finance.entry.settled",
            "entity_type": "financial_entry",
            "entity_id": first_entry.id,
        }),
    )
    .await;

    // 2nd settlement MUST return 409 Conflict
    app.post(format!("/financeiro/lancamentos/{}/baixar", first_entry.id))
        .acting_as(&gerente)
        .json(json!({ "payment_method": "dinheiro" }))
        .await
        .assert_status(409);

    // Editing a settled entry MUST return 409 Conflict
    app.put(format!("/financeiro/lancamentos/{}", first_entry.id))
        .acting_as(&gerente)
        .json(json!({
            "category_id": rent_cat.id,
            "description": "Tentativa Edição Liquidado",
            "amount_cents": 3334,
            "competence_date": today.to_string(),
            "due_date": today.to_string()
        }))
        .await
        .assert_status(409);

    // Cancel pending 2nd installment -> cancelled; cancelling paid 1st -> 409
    let second_entry = &installments[1];
    app.post(format!("/financeiro/lancamentos/{}/cancelar", second_entry.id))
        .acting_as(&gerente)
        .await
        .assert_redirect_to("/financeiro/contas-pagar");
    assert_eq!(
        FinancialEntry::find_or_fail(second_entry.id).await?.status,
        FinancialEntryStatus::Cancelled
    );

    app.post(format!("/financeiro/lancamentos/{}/cancelar", first_entry.id))
        .acting_as(&gerente)
        .await
        .assert_status(409);

    // 4. Overdue filter (status='pending' AND due_date < today)
    let overdue_entry = create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Payable,
        category_id: rent_cat.id,
        description: "Conta Vencida Teste".to_string(),
        customer_id: None,
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Boleto),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 666,
        paid_cents: 0,
        status: FinancialEntryStatus::Pending,
        competence_date: today,
        due_date: today.minus(5.days()),
        paid_at: None,
        paid_by: None,
        notes: None,
    })
    .await?;

    app.get("/financeiro/contas-pagar?status=overdue")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance/Entries/Index")
        .equals("summary.overdue_count", 1)
        .equals("summary.overdue_total_cents", 666)
        .equals("entries.total", 1)
        .equals("entries.data.0.id", overdue_entry.id);

    // Also verify receivables index Inertia page renders cleanly
    app.get("/financeiro/contas-receber")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance/Entries/Index")
        .equals("entry_type", "receivable");

    // 5. Cash Flow Realized + Projected + Opening Balance
    let period_from = today.minus(2.days());
    let period_to = today.plus(12.days());

    // Historical paid receivable BEFORE period_from (+50_000 -> opening balance)
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Receivable,
        category_id: bonus_cat.id,
        description: "Saldo Anterior".to_string(),
        customer_id: None,
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Transferencia),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 50_000,
        paid_cents: 50_000,
        status: FinancialEntryStatus::Paid,
        competence_date: today.minus(40.days()),
        due_date: today.minus(40.days()),
        paid_at: Some(laravel::now().minus(10.days()).timestamp()),
        paid_by: Some(gerente.id),
        notes: None,
    })
    .await?;

    // Realized receivable today (+15_000)
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Receivable,
        category_id: bonus_cat.id,
        description: "Bonificação Recebida Hoje".to_string(),
        customer_id: None,
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Pix),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 15_000,
        paid_cents: 15_000,
        status: FinancialEntryStatus::Paid,
        competence_date: today,
        due_date: today,
        paid_at: Some(laravel::now().timestamp()),
        paid_by: Some(gerente.id),
        notes: None,
    })
    .await?;

    // Pending receivable inside period (+8_000, due in 5 days)
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Receivable,
        category_id: bonus_cat.id,
        description: "Recebível Futuro".to_string(),
        customer_id: None,
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Boleto),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 8_000,
        paid_cents: 0,
        status: FinancialEntryStatus::Pending,
        competence_date: today.plus(5.days()),
        due_date: today.plus(5.days()),
        paid_at: None,
        paid_by: None,
        notes: None,
    })
    .await?;

    // Realized in period: in=15_000, out=3_334 (first_entry) -> net=+11_666 -> closing_realized=61_666
    // Projected in period [today-2d .. today+12d]:
    //   pending in: 8_000 (due today+5d)
    //   pending out: 0 (overdue_entry is today-5d; 3rd installment is today+70d)
    //   -> closing_projected = 61_666 + 8_000 = 69_666
    app.get(format!("/financeiro/fluxo-caixa?from={period_from}&to={period_to}"))
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance/CashFlow/Index")
        .equals("summary.opening_balance_cents", 50_000)
        .equals("summary.realized_in_cents", 15_000)
        .equals("summary.realized_out_cents", 3334)
        .equals("summary.realized_net_cents", 11_666)
        .equals("summary.closing_realized_balance_cents", 61_666)
        .equals("summary.projected_in_cents", 8_000)
        .equals("summary.projected_out_cents", 0)
        .equals("summary.closing_projected_balance_cents", 69_666);

    // 6. DRE Mathematical Identity & cmv_estoque exclusion
    let register = create!(CashRegister {
        code: "CX-DRE",
        name: "Caixa DRE",
        active: true,
    })
    .await?;
    let session = create!(CashSession {
        cash_register_id: register.id,
        user_id: gerente.id,
        closed_by: None::<i64>,
        status: CashSessionStatus::Open,
        opening_balance_cents: 10_000,
        opened_at: laravel::now().timestamp(),
        closed_at: None::<laravel::time::Timestamp>,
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
        opening_notes: None::<String>,
        closing_notes: None::<String>,
    })
    .await?;

    let prod = create_product("SKU-DRE", "Produto DRE", Unit::Un, 5000, 10000, 10000).await?;

    // Completed sale: subtotal=20_000, discount=2_000, total=18_000, CMV=10_000
    let completed_sale = create!(Sale {
        code: "VND-DRE001",
        cash_session_id: session.id,
        user_id: gerente.id,
        customer_id: None::<i64>,
        status: SaleStatus::Completed,
        subtotal_cents: 20_000,
        order_discount_cents: 2_000,
        discount_cents: 2_000,
        total_cents: 18_000,
        total_cost_cents: 10_000,
        paid_cents: 18_000,
        change_cents: 0,
        notes: None::<String>,
        sold_at: laravel::now().timestamp(),
        cancelled_at: None::<laravel::time::Timestamp>,
        cancelled_by: None::<i64>,
        cancel_reason: None::<String>,
    })
    .await?;

    create!(SaleItem {
        sale_id: completed_sale.id,
        product_id: prod.id,
        product_sku: prod.sku.clone(),
        product_name: prod.name.clone(),
        unit: "UN",
        quantity_milli: 2000,
        unit_price_cents: 10_000,
        unit_cost_cents: 5_000,
        line_gross_cents: 20_000,
        discount_cents: 2_000,
        line_total_cents: 18_000,
        line_cost_cents: 10_000,
    })
    .await?;

    // Cancelled sale: subtotal=5_000, discount=500, total=4_500, line_cost=2_500 (must NOT count in CMV!)
    let cancelled_sale = create!(Sale {
        code: "VND-DRE002",
        cash_session_id: session.id,
        user_id: gerente.id,
        customer_id: None::<i64>,
        status: SaleStatus::Cancelled,
        subtotal_cents: 5_000,
        order_discount_cents: 500,
        discount_cents: 500,
        total_cents: 4_500,
        total_cost_cents: 2_500,
        paid_cents: 4_500,
        change_cents: 0,
        notes: None::<String>,
        sold_at: laravel::now().timestamp(),
        cancelled_at: Some(laravel::now().timestamp()),
        cancelled_by: Some(gerente.id),
        cancel_reason: Some("Desistência".to_string()),
    })
    .await?;

    create!(SaleItem {
        sale_id: cancelled_sale.id,
        product_id: prod.id,
        product_sku: prod.sku.clone(),
        product_name: prod.name.clone(),
        unit: "UN",
        quantity_milli: 500,
        unit_price_cents: 10_000,
        unit_cost_cents: 5_000,
        line_gross_cents: 5_000,
        discount_cents: 500,
        line_total_cents: 4_500,
        line_cost_cents: 2_500,
    })
    .await?;

    // Add a cmv_estoque payable (R$ 300,00) on competence_date = today — MUST BE EXCLUDED from Despesas Operacionais!
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Payable,
        category_id: sys_purchase_cat.id,
        description: "Compra Mercadoria CMV".to_string(),
        customer_id: None,
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Boleto),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 30_000,
        paid_cents: 0,
        status: FinancialEntryStatus::Pending,
        competence_date: today,
        due_date: today.plus(30.days()),
        paid_at: None,
        paid_by: None,
        notes: None,
    })
    .await?;

    // Query DRE for single day `today..today`:
    //   Gross Revenue: 20_000 + 5_000 = 25_000
    //   Discounts:      2_000 +   500 =  2_500
    //   Cancellations:                   4_500
    //   Net Revenue:   25_000 - 2_500 - 4_500 = 18_000
    //   CMV:                            10_000 (only completed sale)
    //   Gross Profit:  18_000 - 10_000 = 8_000 (margin_bps = 4444)
    //   Other Revenues (today):         15_000 (Bonificação Recebida Hoje)
    //   Operating Expenses (today, non-cancelled, despesa_operacional):
    //       first_entry (paid, 3334) + third_entry (pending, 3333) + overdue_entry (pending, 666) = 7_333
    //       (second_entry 3333 is cancelled -> excluded! cmv_estoque 30_000 -> excluded!)
    //   Net Result:    8_000 + 15_000 - 7_333 = 15_667 (margin_bps = (15667 * 10000) / 18000 = 8703)
    app.get(format!("/financeiro/dre?from={today}&to={today}"))
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance/Dre/Index")
        .equals("dre.gross_revenue_cents", 25_000)
        .equals("dre.discounts_cents", 2_500)
        .equals("dre.cancellations_cents", 4_500)
        .equals("dre.net_revenue_cents", 18_000)
        .equals("dre.cmv_cents", 10_000)
        .equals("dre.gross_profit_cents", 8_000)
        .equals("dre.gross_margin_bps", 4444)
        .equals("dre.other_revenues_cents", 15_000)
        .equals("dre.operating_expenses_cents", 7_333)
        .equals("dre.excluded_cmv_purchases_cents", 30_000)
        .equals("dre.net_result_cents", 15_667)
        .equals("dre.net_margin_bps", 8703);

    Ok(())
}

#[laravel::test]
async fn purchasing_and_finance_rbac_enforces_strict_role_boundaries(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;
    let gerente = User::factory().gerente().create().await?;
    let caixa = User::factory().operador_caixa().create().await?;
    let estoquista = User::factory().estoquista().create().await?;

    let supplier = create_supplier("Fornecedor RBAC", 30).await?;
    let product = create_product("SKU-RBAC", "Produto RBAC", Unit::Un, 500, 1200, 1000).await?;
    let today = laravel::time::today();

    // Operador de caixa -> 403 on ALL purchasing & finance routes
    app.get("/compras").acting_as(&caixa).await.assert_forbidden();
    app.get("/compras/nova").acting_as(&caixa).await.assert_forbidden();
    app.post("/compras")
        .acting_as(&caixa)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.to_string(),
            "installments": 1,
            "items": [{ "product_id": product.id, "quantity_milli": 1000, "unit_cost_cents": 500 }]
        }))
        .await
        .assert_forbidden();

    for path in [
        "/financeiro/contas-pagar",
        "/financeiro/contas-receber",
        "/financeiro/categorias",
        "/financeiro/fluxo-caixa",
        "/financeiro/dre",
    ] {
        app.get(path).acting_as(&caixa).await.assert_forbidden();
        app.get(path).acting_as(&estoquista).await.assert_forbidden();
    }

    // Estoquista -> 403 on finance mutations
    let sys_cat = resolve_system_category(SystemCategory::MerchandisePurchase).await?;
    app.post("/financeiro/lancamentos")
        .acting_as(&estoquista)
        .json(json!({
            "entry_type": "payable",
            "category_id": sys_cat.id,
            "description": "Bloqueado",
            "amount_cents": 1000,
            "competence_date": today.to_string(),
            "due_date": today.to_string()
        }))
        .await
        .assert_forbidden();

    // Estoquista CAN create & cancel a DRAFT purchase order
    app.post("/compras")
        .acting_as(&estoquista)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.plus(10.days()).to_string(),
            "installments": 1,
            "status": "draft",
            "items": [{ "product_id": product.id, "quantity_milli": 1000, "unit_cost_cents": 600 }]
        }))
        .await
        .assert_redirect();

    let draft_order = PurchaseOrder::query()
        .order_by(PurchaseOrder::id.desc())
        .first()
        .await?
        .expect("draft order");

    app.post(format!("/compras/{}/cancelar", draft_order.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect();
    assert_eq!(
        PurchaseOrder::find_or_fail(draft_order.id).await?.status,
        PurchaseStatus::Cancelled
    );

    // Estoquista CANNOT cancel an ORDERED purchase order -> 403; Gerente CAN!
    app.post("/compras")
        .acting_as(&estoquista)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.plus(10.days()).to_string(),
            "installments": 1,
            "status": "ordered",
            "items": [{ "product_id": product.id, "quantity_milli": 2000, "unit_cost_cents": 600 }]
        }))
        .await
        .assert_redirect();

    let ordered_po = PurchaseOrder::query()
        .order_by(PurchaseOrder::id.desc())
        .first()
        .await?
        .expect("ordered po");

    app.post(format!("/compras/{}/cancelar", ordered_po.id))
        .acting_as(&estoquista)
        .await
        .assert_forbidden();

    app.post(format!("/compras/{}/cancelar", ordered_po.id))
        .acting_as(&gerente)
        .await
        .assert_redirect();
    assert_eq!(
        PurchaseOrder::find_or_fail(ordered_po.id).await?.status,
        PurchaseStatus::Cancelled
    );

    // Estoquista CAN receive an ordered purchase order!
    app.post("/compras")
        .acting_as(&admin)
        .json(json!({
            "supplier_id": supplier.id,
            "issue_date": today.to_string(),
            "due_date": today.plus(10.days()).to_string(),
            "installments": 1,
            "status": "ordered",
            "items": [{ "product_id": product.id, "quantity_milli": 2000, "unit_cost_cents": 800 }]
        }))
        .await
        .assert_redirect();

    let receive_po = PurchaseOrder::query()
        .order_by(PurchaseOrder::id.desc())
        .first()
        .await?
        .expect("po to receive");

    app.post(format!("/compras/{}/receber", receive_po.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect();
    assert_eq!(
        PurchaseOrder::find_or_fail(receive_po.id).await?.status,
        PurchaseStatus::Received
    );

    Ok(())
}
