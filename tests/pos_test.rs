use app::domain::ledger::finance::open_customer_receivables_cents;
use app::models::{
    CashRegister, CashSession, CashSessionStatus, Category, Customer, FinancialEntry, FinancialEntryStatus,
    FinancialEntryType, PaymentMethod, PersonType, Product, Sale, SalePayment, SaleStatus, StockMovement,
    StockMovementType, Unit, User,
};
use app::seeders;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

async fn setup_base_fixtures() -> laravel::Result<(CashRegister, CashRegister, Product, Product)> {
    seeders::seed_base().await?;

    let reg1 = create!(CashRegister {
        code: "CX-T1",
        name: "Caixa Teste 01",
        active: true,
    })
    .await?;

    let reg2 = create!(CashRegister {
        code: "CX-T2",
        name: "Caixa Teste 02",
        active: true,
    })
    .await?;

    let cat = create!(Category {
        name: "Mercearia Teste",
        slug: "mercearia-teste",
        description: None::<String>,
        active: true,
    })
    .await?;

    let prod_un = create!(Product {
        category_id: Some(cat.id),
        sku: "SKU-UN-100",
        barcode: Some("7891000100103".to_string()),
        name: "Café Torrado 500g",
        description: None::<String>,
        unit: Unit::Un,
        cost_price_cents: 1200,
        sale_price_cents: 5000,
        stock_milli: 20_000,
        min_stock_milli: 2000,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    let prod_kg = create!(Product {
        category_id: Some(cat.id),
        sku: "SKU-KG-200",
        barcode: Some("7891000200202".to_string()),
        name: "Queijo Mussarela",
        description: None::<String>,
        unit: Unit::Kg,
        cost_price_cents: 2500,
        sale_price_cents: 3990,
        stock_milli: 10_000,
        min_stock_milli: 1000,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    Ok((reg1, reg2, prod_un, prod_kg))
}

#[laravel::test]
async fn t_be_04_cash_session_conflicts_no_session_sale_and_sangria_limit(app: Application) -> laravel::Result<()> {
    let (reg1, reg2, prod_un, _) = setup_base_fixtures().await?;
    let op1 = User::factory().operador_caixa().create().await?;
    let op2 = User::factory().operador_caixa().create().await?;

    // Sale without an open cash session -> 422
    app.post("/pdv/vendas")
        .acting_as(&op1)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 1000 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 5000 }]
        }))
        .await
        .assert_unprocessable();

    // Open session on reg1 for op1 -> 201
    let open_res = app
        .post("/caixa/sessoes")
        .acting_as(&op1)
        .json(json!({
            "cash_register_id": reg1.id,
            "opening_balance_cents": 10_000,
            "opening_notes": "Turno manhã"
        }))
        .await;
    open_res.assert_created();
    let session_id = open_res.json()["id"].as_i64().unwrap();

    // 2nd open session on SAME register by another operator -> 409 Conflict
    app.post("/caixa/sessoes")
        .acting_as(&op2)
        .json(json!({
            "cash_register_id": reg1.id,
            "opening_balance_cents": 5000
        }))
        .await
        .assert_status(409);

    // 2nd open session for SAME operator on another register -> 409 Conflict
    app.post("/caixa/sessoes")
        .acting_as(&op1)
        .json(json!({
            "cash_register_id": reg2.id,
            "opening_balance_cents": 5000
        }))
        .await
        .assert_status(409);

    // Inactive register cannot be opened -> 422
    let inactive_reg = create!(CashRegister {
        code: "CX-OFF",
        name: "Caixa Inativo",
        active: false,
    })
    .await?;

    app.post("/caixa/sessoes")
        .acting_as(&op2)
        .json(json!({
            "cash_register_id": inactive_reg.id,
            "opening_balance_cents": 0
        }))
        .await
        .assert_unprocessable();

    // Sangria exceeding live expected cash (10_000) -> 422
    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op1)
        .json(json!({
            "movement_type": "sangria",
            "amount_cents": 10_001,
            "reason": "Retirada excessiva"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["amount_cents"]);

    // Valid suprimento + valid sangria
    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op1)
        .json(json!({
            "movement_type": "suprimento",
            "amount_cents": 5000,
            "reason": "Reforço de troco"
        }))
        .await
        .assert_created();

    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op1)
        .json(json!({
            "movement_type": "sangria",
            "amount_cents": 15_000,
            "reason": "Depósito cofre"
        }))
        .await
        .assert_created();

    app.assert_database_has(
        "audit_logs",
        json!({
            "action": "cash_session.opened",
            "entity_id": session_id,
        }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn t_be_05_cash_closing_reconciliation_and_immutability(app: Application) -> laravel::Result<()> {
    let (reg1, _, prod_un, _) = setup_base_fixtures().await?;
    let op = User::factory().operador_caixa().create().await?;

    let prod_80 = create!(Product {
        category_id: prod_un.category_id,
        sku: "SKU-80",
        barcode: None::<String>,
        name: "Azeite Extra Virgem",
        description: None::<String>,
        unit: Unit::Un,
        cost_price_cents: 4000,
        sale_price_cents: 8000,
        stock_milli: 10_000,
        min_stock_milli: 1000,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    // Open with R$ 100,00 (10_000)
    let open_res = app
        .post("/caixa/sessoes")
        .acting_as(&op)
        .json(json!({
            "cash_register_id": reg1.id,
            "opening_balance_cents": 10_000
        }))
        .await;
    open_res.assert_created();
    let session_id = open_res.json()["id"].as_i64().unwrap();

    // Sale Dinheiro R$ 50,00 paid R$ 100,00 (change R$ 50,00 -> net +5_000)
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 1000 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 10_000 }]
        }))
        .await
        .assert_created();

    // Sale PIX R$ 80,00 (net +8_000)
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_80.id, "quantity_milli": 1000 }],
            "payments": [{ "method": "pix", "amount_cents": 8000 }]
        }))
        .await
        .assert_created();

    // Suprimento R$ 20,00 (+2_000)
    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op)
        .json(json!({
            "movement_type": "suprimento",
            "amount_cents": 2000,
            "reason": "Troco extra"
        }))
        .await
        .assert_created();

    // Sangria R$ 30,00 (-3_000)
    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op)
        .json(json!({
            "movement_type": "sangria",
            "amount_cents": 3000,
            "reason": "Retirada parcial"
        }))
        .await
        .assert_created();

    // Close with counted_cash = 13_800, counted_pix = 8_000
    app.post(format!("/caixa/sessoes/{session_id}/fechar"))
        .acting_as(&op)
        .json(json!({
            "counted_cash_cents": 13_800,
            "counted_pix_cents": 8000,
            "counted_debit_cents": 0,
            "counted_credit_cents": 0,
            "counted_crediario_cents": 0,
            "closing_notes": "Falta de R$ 2,00"
        }))
        .await
        .assert_ok();

    let closed = CashSession::find_or_fail(session_id).await?;
    assert_eq!(closed.status, CashSessionStatus::Closed);
    assert_eq!(closed.closed_by, Some(op.id));
    assert_eq!(closed.expected_cash_cents, Some(14_000));
    assert_eq!(closed.expected_pix_cents, Some(8000));
    assert_eq!(closed.counted_cash_cents, Some(13_800));
    assert_eq!(closed.difference_cash_cents, Some(-200));
    assert_eq!(closed.difference_total_cents, Some(-200));

    // Re-closing returns 409 Conflict
    app.post(format!("/caixa/sessoes/{session_id}/fechar"))
        .acting_as(&op)
        .json(json!({ "counted_cash_cents": 14_000 }))
        .await
        .assert_status(409);

    // Movement on closed session returns 409 Conflict
    app.post(format!("/caixa/sessoes/{session_id}/movimentos"))
        .acting_as(&op)
        .json(json!({
            "movement_type": "suprimento",
            "amount_cents": 1000,
            "reason": "Após fechamento"
        }))
        .await
        .assert_status(409);

    // Sale on closed session fails with 422
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "cash_session_id": session_id,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 1000 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 5000 }]
        }))
        .await
        .assert_unprocessable();

    // Session reconciliation Inertia page renders cleanly
    app.get(format!("/caixa/sessoes/{session_id}"))
        .acting_as(&op)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Pos/CashSessionShow")
        .equals("session.difference_cash_cents", -200);

    Ok(())
}

#[laravel::test]
async fn t_be_06_multi_payment_change_discount_cap_units_and_atomic_stock(app: Application) -> laravel::Result<()> {
    let (reg1, reg2, prod_un, prod_kg) = setup_base_fixtures().await?;
    let op = User::factory().operador_caixa().create().await?;
    let manager = User::factory().gerente().create().await?;

    app.post("/caixa/sessoes")
        .acting_as(&op)
        .json(json!({ "cash_register_id": reg1.id, "opening_balance_cents": 10_000 }))
        .await
        .assert_created();

    app.post("/caixa/sessoes")
        .acting_as(&manager)
        .json(json!({ "cash_register_id": reg2.id, "opening_balance_cents": 10_000 }))
        .await
        .assert_created();

    // 1. Total R$ 100,00 (2 UN * R$ 50,00), paid with PIX R$ 60 + Dinheiro R$ 50 -> change 1000, cash net 4000
    let res = app
        .post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [
                { "product_id": prod_un.id, "quantity_milli": 1000 },
                { "product_id": prod_un.id, "quantity_milli": 1000 }
            ],
            "payments": [
                { "method": "pix", "amount_cents": 6000 },
                { "method": "dinheiro", "amount_cents": 5000 }
            ]
        }))
        .await;
    res.assert_created();

    let body = res.json();
    let sale_id = body["sale"]["id"].as_i64().unwrap();
    let sale = Sale::find_or_fail(sale_id).await?;
    assert!(sale.code.starts_with("VND-"));
    assert_eq!(sale.subtotal_cents, 10_000);
    assert_eq!(sale.total_cents, 10_000);
    assert_eq!(sale.paid_cents, 11_000);
    assert_eq!(sale.change_cents, 1000);

    let payments = SalePayment::query()
        .filter(SalePayment::sale_id.eq(sale_id))
        .get()
        .await?;
    let cash_pm = payments
        .iter()
        .find(|p| p.method == PaymentMethod::Dinheiro)
        .expect("cash payment");
    let pix_pm = payments
        .iter()
        .find(|p| p.method == PaymentMethod::Pix)
        .expect("pix payment");
    assert_eq!(cash_pm.amount_cents, 5000);
    assert_eq!(cash_pm.change_cents, 1000);
    assert_eq!(cash_pm.net_amount_cents, 4000);
    assert_eq!(pix_pm.net_amount_cents, 6000);
    assert_eq!(payments.iter().map(|p| p.net_amount_cents).sum::<i64>(), 10_000);

    // Aggregated stock deduction for repeated product_id (20_000 - 2_000 = 18_000)
    let updated_prod = Product::find_or_fail(prod_un.id).await?;
    assert_eq!(updated_prod.stock_milli, 18_000);

    // 2. Reject change on non-cash payment (PIX R$ 110 on R$ 100 -> 422)
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "pix", "amount_cents": 11_000 }]
        }))
        .await
        .assert_unprocessable();

    // 3. Reject installments > 1 on PIX -> 422
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "pix", "amount_cents": 10_000, "installments": 2 }]
        }))
        .await
        .assert_unprocessable();

    // 4. Operator discount > 10% (1001 cents on 10_000) -> 403 Forbidden
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "order_discount_cents": 1001,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "pix", "amount_cents": 8999 }]
        }))
        .await
        .assert_forbidden();

    // Operator discount == 10% (1000 cents on 10_000) -> 201 Created
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "order_discount_cents": 1000,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "pix", "amount_cents": 9000 }]
        }))
        .await
        .assert_created();

    // Manager discount > 10% (25%) -> 201 Created
    app.post("/pdv/vendas")
        .acting_as(&manager)
        .json(json!({
            "order_discount_cents": 2500,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "pix", "amount_cents": 7500 }]
        }))
        .await
        .assert_created();

    // 5. Fractional UN rejected (422); fractional 1,250 KG accepted with half-up rounding (4988 cents)
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 1500 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 10_000 }]
        }))
        .await
        .assert_unprocessable();

    let kg_res = app
        .post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_kg.id, "quantity_milli": 1250 }],
            "payments": [{ "method": "pix", "amount_cents": 4988 }]
        }))
        .await;
    kg_res.assert_created();
    assert_eq!(kg_res.json()["sale"]["total_cents"], 4988);

    // 6. Insufficient stock fails atomically (no partial sale, no stock change)
    let before_sales = Sale::query().count().await?;
    let before_stock = Product::find_or_fail(prod_un.id).await?.stock_milli;
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 99_000 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 500_000 }]
        }))
        .await
        .assert_unprocessable();
    assert_eq!(Sale::query().count().await?, before_sales);
    assert_eq!(Product::find_or_fail(prod_un.id).await?.stock_milli, before_stock);

    Ok(())
}

#[laravel::test]
async fn t_be_07_crediario_credit_limit_and_exact_installments(app: Application) -> laravel::Result<()> {
    let (reg1, _, prod_un, _) = setup_base_fixtures().await?;
    let op = User::factory().operador_caixa().create().await?;

    app.post("/caixa/sessoes")
        .acting_as(&op)
        .json(json!({ "cash_register_id": reg1.id, "opening_balance_cents": 0 }))
        .await
        .assert_created();

    let customer = create!(Customer {
        person_type: PersonType::Pf,
        name: "Maria Silva Crediário",
        document: Some("52998224725".to_string()),
        phone: Some("19999990000".to_string()),
        email: None::<String>,
        address: None::<String>,
        credit_limit_cents: 15_000,
        notes: None::<String>,
        active: true,
    })
    .await?;

    // Crediário without customer -> 422
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "crediario", "amount_cents": 10_000, "installments": 3 }]
        }))
        .await
        .assert_unprocessable();

    // Crediário exceeding limit (20_000 > 15_000) -> 422
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "customer_id": customer.id,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 4000 }],
            "payments": [{ "method": "crediario", "amount_cents": 20_000, "installments": 2 }]
        }))
        .await
        .assert_unprocessable();

    // Approved Crediário: R$ 100,00 in 3x -> [3334, 3333, 3333]
    let res = app
        .post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "customer_id": customer.id,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "crediario", "amount_cents": 10_000, "installments": 3 }]
        }))
        .await;
    res.assert_created();
    let sale_id = res.json()["sale"]["id"].as_i64().unwrap();

    let installments = FinancialEntry::query()
        .filter(FinancialEntry::sale_id.eq(sale_id))
        .order_by(FinancialEntry::installment_number.asc())
        .get()
        .await?;
    assert_eq!(installments.len(), 3);
    assert_eq!(
        installments.iter().map(|e| e.amount_cents).collect::<Vec<_>>(),
        vec![3334, 3333, 3333]
    );
    assert!(installments.iter().all(|e| e.status == FinancialEntryStatus::Pending));
    assert!(installments.iter().all(|e| e.customer_id == Some(customer.id)));

    // Open receivables reduced available credit to R$ 50,00 (5_000)
    assert_eq!(open_customer_receivables_cents(customer.id).await?, 10_000);

    // Search endpoint reports exact available credit
    let cust_search = app.get("/pdv/clientes?q=Maria").acting_as(&op).await.assert_ok().json();
    assert_eq!(cust_search[0]["open_receivables_cents"], 10_000);
    assert_eq!(cust_search[0]["available_credit_cents"], 5000);

    // Another R$ 100,00 crediário now exceeds remaining limit (10_000 + 10_000 > 15_000) -> 422
    app.post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "customer_id": customer.id,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [{ "method": "crediario", "amount_cents": 10_000, "installments": 2 }]
        }))
        .await
        .assert_unprocessable();

    Ok(())
}

#[laravel::test]
async fn t_be_08_idempotent_sale_cancellation_restores_stock_and_finance(app: Application) -> laravel::Result<()> {
    let (reg1, _, mut prod_un, _) = setup_base_fixtures().await?;
    let op = User::factory().operador_caixa().create().await?;
    let manager = User::factory().gerente().create().await?;

    app.post("/caixa/sessoes")
        .acting_as(&op)
        .json(json!({ "cash_register_id": reg1.id, "opening_balance_cents": 0 }))
        .await
        .assert_created();

    let customer = create!(Customer {
        person_type: PersonType::Pf,
        name: "João Estorno",
        document: Some("11144477735".to_string()),
        phone: None::<String>,
        email: None::<String>,
        address: None::<String>,
        credit_limit_cents: 50_000,
        notes: None::<String>,
        active: true,
    })
    .await?;

    // Mixed sale: R$ 100,00 = PIX R$ 60 (paid) + Crediário R$ 40 em 2x (pending)
    let res = app
        .post("/pdv/vendas")
        .acting_as(&op)
        .json(json!({
            "customer_id": customer.id,
            "items": [{ "product_id": prod_un.id, "quantity_milli": 2000 }],
            "payments": [
                { "method": "pix", "amount_cents": 6000 },
                { "method": "crediario", "amount_cents": 4000, "installments": 2 }
            ]
        }))
        .await;
    res.assert_created();
    let sale_id = res.json()["sale"]["id"].as_i64().unwrap();

    assert_eq!(Product::find_or_fail(prod_un.id).await?.stock_milli, 18_000);
    assert_eq!(open_customer_receivables_cents(customer.id).await?, 4000);

    // Even if product is deactivated after sale, refund must still restore stock (allow_inactive: true)
    prod_un = Product::find_or_fail(prod_un.id).await?;
    update!(prod_un { active: false }).await?;

    // Operator cannot cancel -> 403
    app.post(format!("/vendas/{sale_id}/cancelar"))
        .acting_as(&op)
        .json(json!({ "cancel_reason": "Tentativa sem permissão" }))
        .await
        .assert_forbidden();

    // Manager cancels -> 200 OK
    app.post(format!("/vendas/{sale_id}/cancelar"))
        .acting_as(&manager)
        .json(json!({ "cancel_reason": "Cliente desistiu da compra" }))
        .await
        .assert_ok();

    let cancelled = Sale::find_or_fail(sale_id).await?;
    assert_eq!(cancelled.status, SaleStatus::Cancelled);
    assert_eq!(cancelled.cancelled_by, Some(manager.id));
    assert_eq!(cancelled.cancel_reason.as_deref(), Some("Cliente desistiu da compra"));

    // Stock restored back to 20_000 with EstornoVenda movement
    assert_eq!(Product::find_or_fail(prod_un.id).await?.stock_milli, 20_000);
    let refund_moves = StockMovement::query()
        .filter(
            StockMovement::product_id.eq(prod_un.id) & StockMovement::movement_type.eq(StockMovementType::EstornoVenda),
        )
        .count()
        .await?;
    assert_eq!(refund_moves, 1);

    // Pending crediário installments cancelled -> open receivables back to 0
    assert_eq!(open_customer_receivables_cents(customer.id).await?, 0);

    // Paid PIX receivable generated exactly 1 payable paid refund entry of 6000
    let refund_entries = FinancialEntry::query()
        .filter(FinancialEntry::sale_id.eq(sale_id) & FinancialEntry::entry_type.eq(FinancialEntryType::Payable))
        .get()
        .await?;
    assert_eq!(refund_entries.len(), 1);
    assert_eq!(refund_entries[0].amount_cents, 6000);
    assert_eq!(refund_entries[0].status, FinancialEntryStatus::Paid);

    // Second cancel call returns 409 Conflict with ZERO duplicate stock or financial refund!
    app.post(format!("/vendas/{sale_id}/cancelar"))
        .acting_as(&manager)
        .json(json!({ "cancel_reason": "Duplicado" }))
        .await
        .assert_status(409);

    assert_eq!(Product::find_or_fail(prod_un.id).await?.stock_milli, 20_000);
    let refund_entries_after = FinancialEntry::query()
        .filter(FinancialEntry::sale_id.eq(sale_id) & FinancialEntry::entry_type.eq(FinancialEntryType::Payable))
        .count()
        .await?;
    assert_eq!(refund_entries_after, 1);

    Ok(())
}

#[laravel::test]
async fn pos_rbac_visibility_and_inertia_pages_work_end_to_end(app: Application) -> laravel::Result<()> {
    let (reg1, reg2, prod_un, _) = setup_base_fixtures().await?;
    let admin = User::factory().admin().create().await?;
    let gerente = User::factory().gerente().create().await?;
    let op1 = User::factory().operador_caixa().create().await?;
    let op2 = User::factory().operador_caixa().create().await?;
    let estoquista = User::factory().estoquista().create().await?;

    // Estoquista receives 403 on all POS/Cash/Sales routes
    app.get("/pdv").acting_as(&estoquista).await.assert_forbidden();
    app.get("/pdv/produtos").acting_as(&estoquista).await.assert_forbidden();
    app.get("/pdv/clientes").acting_as(&estoquista).await.assert_forbidden();
    app.get("/caixa").acting_as(&estoquista).await.assert_forbidden();
    app.get("/vendas").acting_as(&estoquista).await.assert_forbidden();
    app.post("/caixa/sessoes")
        .acting_as(&estoquista)
        .json(json!({ "cash_register_id": reg1.id, "opening_balance_cents": 0 }))
        .await
        .assert_forbidden();

    // Operator cannot create cash registers -> 403; Admin/Gerente can -> 201
    app.post("/caixa/terminais")
        .acting_as(&op1)
        .json(json!({ "code": "CX-99", "name": "Não Autorizado" }))
        .await
        .assert_forbidden();

    let reg3_id = app
        .post("/caixa/terminais")
        .acting_as(&gerente)
        .json(json!({ "code": "CX-03", "name": "Caixa 03" }))
        .await
        .assert_created()
        .json()["id"]
        .as_i64()
        .unwrap();

    app.put(format!("/caixa/terminais/{reg3_id}"))
        .acting_as(&gerente)
        .json(json!({ "code": "CX-03", "name": "Caixa 03 Express", "active": true }))
        .await
        .assert_ok();

    app.post(format!("/caixa/terminais/{reg3_id}/toggle"))
        .acting_as(&gerente)
        .json(json!({}))
        .await
        .assert_ok();
    assert!(!CashRegister::find_or_fail(reg3_id).await?.active);

    app.post(format!("/caixa/terminais/{reg3_id}/toggle"))
        .acting_as(&gerente)
        .json(json!({}))
        .await
        .assert_ok();
    assert!(CashRegister::find_or_fail(reg3_id).await?.active);

    // Open sessions for op1 and op2
    let s1 = app
        .post("/caixa/sessoes")
        .acting_as(&op1)
        .json(json!({ "cash_register_id": reg1.id, "opening_balance_cents": 5000 }))
        .await
        .assert_created()
        .json()["id"]
        .as_i64()
        .unwrap();

    let s2 = app
        .post("/caixa/sessoes")
        .acting_as(&op2)
        .json(json!({ "cash_register_id": reg2.id, "opening_balance_cents": 5000 }))
        .await
        .assert_created()
        .json()["id"]
        .as_i64()
        .unwrap();

    // op1 cannot close or move cash on op2's session -> 403
    app.post(format!("/caixa/sessoes/{s2}/fechar"))
        .acting_as(&op1)
        .json(json!({ "counted_cash_cents": 5000 }))
        .await
        .assert_forbidden();

    app.post(format!("/caixa/sessoes/{s2}/movimentos"))
        .acting_as(&op1)
        .json(json!({ "movement_type": "suprimento", "amount_cents": 1000, "reason": "Invasão" }))
        .await
        .assert_forbidden();

    // gerente CAN close op2's session -> 200
    app.post(format!("/caixa/sessoes/{s2}/fechar"))
        .acting_as(&gerente)
        .json(json!({ "counted_cash_cents": 5000 }))
        .await
        .assert_ok();

    // op1 makes a sale; op2 gets 403 viewing op1's sale or receipt; admin sees it
    let sale_id = app
        .post("/pdv/vendas")
        .acting_as(&op1)
        .json(json!({
            "items": [{ "product_id": prod_un.id, "quantity_milli": 1000 }],
            "payments": [{ "method": "dinheiro", "amount_cents": 5000 }]
        }))
        .await
        .assert_created()
        .json()["sale"]["id"]
        .as_i64()
        .unwrap();

    app.get(format!("/vendas/{sale_id}"))
        .acting_as(&op2)
        .await
        .assert_forbidden();

    app.get(format!("/vendas/{sale_id}/cupom"))
        .acting_as(&op2)
        .await
        .assert_forbidden();

    // Product search endpoint finds by barcode & name
    let search_res = app
        .get("/pdv/produtos?q=7891000100103")
        .acting_as(&op1)
        .await
        .assert_ok()
        .json();
    assert_eq!(search_res[0]["id"], prod_un.id);

    // Verify all Inertia pages render cleanly
    app.get("/pdv")
        .acting_as(&op1)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Pos/Index")
        .equals("open_session.id", s1);

    app.get("/caixa")
        .acting_as(&op1)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Pos/CashIndex");

    app.get("/vendas")
        .acting_as(&op1)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Sales/Index");

    app.get(format!("/vendas/{sale_id}"))
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Sales/Show")
        .equals("can_cancel", true)
        .equals("can_view_margin", true);

    app.get(format!("/vendas/{sale_id}"))
        .acting_as(&op1)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Sales/Show")
        .equals("can_cancel", false)
        .equals("can_view_margin", false);

    app.get(format!("/vendas/{sale_id}/cupom"))
        .acting_as(&op1)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Sales/Receipt")
        .equals("receipt.sale.id", sale_id);

    Ok(())
}
