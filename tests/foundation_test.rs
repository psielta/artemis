use app::domain::codes;
use app::domain::ledger::audit::{AuditCmd, record_audit};
use app::domain::ledger::finance::{
    CreateInstallmentsCmd, SystemCategory, create_installments, open_customer_receivables_cents,
    resolve_system_category,
};
use app::domain::ledger::stock::{MoveStockCmd, StockError, record_movement};
use app::models::{
    Category, CompanySettings, Customer, FinancialEntryStatus, FinancialEntryType, PaymentMethod, PersonType, Product,
    Role, StockMovement, StockMovementType, Unit, User,
};
use app::seeders;
use laravel::db;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test]
async fn root_redirects_guests_to_login_and_authenticated_to_dashboard(app: Application) -> laravel::Result<()> {
    app.get("/").await.assert_redirect_to("/login");

    app.get("/login")
        .await
        .assert_ok()
        .assert_inertia()
        .component("Auth/Login")
        .has("company");

    let user = User::factory().admin().create().await?;

    app.get("/").acting_as(&user).await.assert_redirect_to("/dashboard");

    app.get("/dashboard")
        .acting_as(&user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("auth.user.email", &user.email)
        .equals("auth.user.role", "admin")
        .has("company.trade_name")
        .has("flash");

    Ok(())
}

#[laravel::test]
async fn auth_login_rejects_invalid_and_inactive_users_and_blocks_inactive_sessions(
    app: Application,
) -> laravel::Result<()> {
    let active_user = create!(User {
        name: "Operador Ativo",
        email: "ativo@artemis.local",
        email_verified_at: laravel::now(),
        password: "secret-password",
        role: Role::OperadorCaixa,
        active: true,
    })
    .await?;

    let inactive_user = create!(User {
        name: "Usuario Desativado",
        email: "inativo@artemis.local",
        email_verified_at: laravel::now(),
        password: "secret-password",
        role: Role::OperadorCaixa,
        active: false,
    })
    .await?;

    app.post("/login")
        .json(json!({
            "email": "ativo@artemis.local",
            "password": "wrong-password"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    app.post("/login")
        .json(json!({
            "email": "inativo@artemis.local",
            "password": "secret-password"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    app.get("/dashboard").acting_as(&inactive_user).await.assert_forbidden();

    app.post("/login")
        .form([("email", "ativo@artemis.local"), ("password", "secret-password")])
        .await
        .assert_redirect_to("/dashboard");

    let reloaded = User::find_or_fail(active_user.id).await?;
    assert!(reloaded.last_login_at.is_some());

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": active_user.id,
            "action": "auth.login",
            "entity_type": "user",
        }),
    )
    .await;

    app.put("/perfil")
        .acting_as(&reloaded)
        .form([("name", "Operador Renomeado"), ("email", "ativo@artemis.local")])
        .await
        .assert_redirect_to("/perfil");

    let updated = User::find_or_fail(active_user.id).await?;
    assert_eq!(updated.name, "Operador Renomeado");

    Ok(())
}

#[laravel::test]
async fn rbac_middleware_enforces_role_boundaries(app: Application) -> laravel::Result<()> {
    let admin = User::factory().admin().create().await?;
    let gerente = User::factory().gerente().create().await?;
    let caixa = User::factory().operador_caixa().create().await?;
    let estoquista = User::factory().estoquista().create().await?;

    // Operador de caixa
    app.get("/pdv").acting_as(&caixa).await.assert_ok();
    app.get("/caixa").acting_as(&caixa).await.assert_ok();
    app.get("/vendas").acting_as(&caixa).await.assert_ok();
    app.get("/clientes").acting_as(&caixa).await.assert_ok();
    app.get("/produtos").acting_as(&caixa).await.assert_ok();
    app.get("/estoque").acting_as(&caixa).await.assert_ok();

    app.get("/compras").acting_as(&caixa).await.assert_forbidden();
    app.get("/fornecedores").acting_as(&caixa).await.assert_forbidden();
    app.get("/financeiro/contas-pagar")
        .acting_as(&caixa)
        .await
        .assert_forbidden();
    app.get("/financeiro/dre").acting_as(&caixa).await.assert_forbidden();
    app.get("/usuarios").acting_as(&caixa).await.assert_forbidden();
    app.get("/configuracoes").acting_as(&caixa).await.assert_forbidden();
    app.get("/auditoria").acting_as(&caixa).await.assert_forbidden();

    // Estoquista
    app.get("/produtos").acting_as(&estoquista).await.assert_ok();
    app.get("/estoque").acting_as(&estoquista).await.assert_ok();
    app.get("/fornecedores").acting_as(&estoquista).await.assert_ok();
    app.get("/compras").acting_as(&estoquista).await.assert_ok();

    app.get("/pdv").acting_as(&estoquista).await.assert_forbidden();
    app.get("/vendas").acting_as(&estoquista).await.assert_forbidden();
    app.get("/clientes").acting_as(&estoquista).await.assert_forbidden();
    app.get("/financeiro/dre")
        .acting_as(&estoquista)
        .await
        .assert_forbidden();
    app.get("/usuarios").acting_as(&estoquista).await.assert_forbidden();

    // Gerente & Admin
    app.get("/pdv").acting_as(&gerente).await.assert_ok();
    app.get("/compras").acting_as(&gerente).await.assert_ok();
    app.get("/financeiro/dre").acting_as(&gerente).await.assert_ok();
    app.get("/usuarios").acting_as(&gerente).await.assert_ok();
    app.get("/auditoria").acting_as(&gerente).await.assert_ok();

    app.get("/configuracoes").acting_as(&admin).await.assert_ok();

    Ok(())
}

#[laravel::test]
async fn atomic_stock_ledger_enforces_non_negative_policy_and_tracks_balances(
    _app: Application,
) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let user = User::factory().admin().create().await?;

    let category = create!(Category {
        name: "Bebidas Teste",
        slug: "bebidas-teste",
        description: None::<String>,
        active: true,
    })
    .await?;

    let mut product = create!(Product {
        category_id: Some(category.id),
        sku: "SKU-001",
        barcode: Some("7891234567890".to_string()),
        name: "Refrigerante 2L",
        description: None::<String>,
        unit: Unit::Un,
        cost_price_cents: 650,
        sale_price_cents: 1090,
        stock_milli: 2000,
        min_stock_milli: 1000,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    let err = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::Venda,
        quantity_delta_milli: -3000,
        unit_cost_cents: None,
        reference_type: Some("sale".to_string()),
        reference_id: Some(99),
        document_number: Some("VND-000099".to_string()),
        reason: "Venda PDV".to_string(),
        allow_inactive: false,
    })
    .await
    .expect_err("must reject negative stock when policy forbids it");

    assert!(err.is::<StockError>());
    assert_eq!(err.status().as_u16(), 422);

    let unchanged = Product::find_or_fail(product.id).await?;
    assert_eq!(unchanged.stock_milli, 2000);
    assert_eq!(
        StockMovement::query()
            .filter(StockMovement::product_id.eq(product.id))
            .count()
            .await?,
        0
    );

    let entry = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::Entrada,
        quantity_delta_milli: 3000,
        unit_cost_cents: Some(700),
        reference_type: Some("manual".to_string()),
        reference_id: None,
        document_number: Some("NF-101".to_string()),
        reason: "Reposição manual".to_string(),
        allow_inactive: false,
    })
    .await?;

    assert_eq!(entry.balance_before_milli, 2000);
    assert_eq!(entry.quantity_delta_milli, 3000);
    assert_eq!(entry.balance_after_milli, 5000);
    assert_eq!(entry.unit_cost_cents, 700);

    let deduction = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::Venda,
        quantity_delta_milli: -1000,
        unit_cost_cents: None,
        reference_type: Some("sale".to_string()),
        reference_id: Some(10),
        document_number: Some("VND-000010".to_string()),
        reason: "Venda PDV".to_string(),
        allow_inactive: false,
    })
    .await?;
    assert_eq!(deduction.balance_before_milli, 5000);
    assert_eq!(deduction.balance_after_milli, 4000);

    update!(product { active: false }).await?;

    let inactive_err = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::Venda,
        quantity_delta_milli: -1000,
        unit_cost_cents: None,
        reference_type: Some("sale".to_string()),
        reference_id: None,
        document_number: None,
        reason: "Venda produto inativo".to_string(),
        allow_inactive: false,
    })
    .await
    .expect_err("inactive product must fail");
    assert_eq!(inactive_err.status().as_u16(), 422);

    let refund = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::EstornoVenda,
        quantity_delta_milli: 1000,
        unit_cost_cents: None,
        reference_type: Some("sale".to_string()),
        reference_id: Some(10),
        document_number: Some("VND-000010".to_string()),
        reason: "Estorno de venda".to_string(),
        allow_inactive: true,
    })
    .await?;
    assert_eq!(refund.balance_after_milli, 5000);

    update!(product { active: true }).await?;
    let mut settings = CompanySettings::find_or_fail(1).await?;
    update!(settings {
        allow_negative_stock: true
    })
    .await?;

    let neg = record_movement(MoveStockCmd {
        product_id: product.id,
        user_id: user.id,
        movement_type: StockMovementType::Saida,
        quantity_delta_milli: -7000,
        unit_cost_cents: None,
        reference_type: Some("manual".to_string()),
        reference_id: None,
        document_number: None,
        reason: "Saída com política negativa liberada".to_string(),
        allow_inactive: false,
    })
    .await?;
    assert_eq!(neg.balance_after_milli, -2000);

    Ok(())
}

#[laravel::test]
async fn finance_ledger_installments_codes_audit_and_base_seeder_are_idempotent(
    _app: Application,
) -> laravel::Result<()> {
    seeders::database().await?;
    seeders::database().await?;

    let admin_count = User::query()
        .filter(User::email.eq("admin@artemis.local"))
        .count()
        .await?;
    assert_eq!(admin_count, 1);

    let user = User::first_where(User::email.eq("admin@artemis.local"))
        .await?
        .expect("admin user");

    let cat1 = resolve_system_category(SystemCategory::SalesPdv).await?;
    let cat2 = resolve_system_category(SystemCategory::SalesPdv).await?;
    assert_eq!(cat1.id, cat2.id);

    let customer = create!(Customer {
        person_type: PersonType::Pf,
        name: "Cliente Crediario",
        document: Some("12345678901".to_string()),
        phone: None::<String>,
        email: None::<String>,
        address: None::<String>,
        credit_limit_cents: 50_000,
        notes: None::<String>,
        active: true,
    })
    .await?;

    let today = laravel::time::today();
    let entries = create_installments(CreateInstallmentsCmd {
        entry_type: FinancialEntryType::Receivable,
        category_id: cat1.id,
        description_prefix: "Crediário VND-000001".to_string(),
        customer_id: Some(customer.id),
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: user.id,
        payment_method: Some(PaymentMethod::Crediario),
        total_cents: 10_000,
        installments: 3,
        competence_date: today,
        first_due_date: today.plus(30.days()),
        interval_days: 30,
        notes: None,
    })
    .await?;

    assert_eq!(entries.len(), 3);
    assert_eq!(
        entries.iter().map(|e| e.amount_cents).collect::<Vec<_>>(),
        vec![3334, 3333, 3333]
    );
    assert!(entries.iter().all(|e| e.status == FinancialEntryStatus::Pending));
    assert_eq!(open_customer_receivables_cents(customer.id).await?, 10_000);

    let rollback_res: laravel::Result<()> = db::transaction(async |_| {
        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "test.rollback".to_string(),
            entity_type: "test".to_string(),
            entity_id: Some(1),
            summary: "Should be rolled back".to_string(),
            metadata: Some(json!({ "ok": false })),
            ip_address: None,
        })
        .await?;
        Err(laravel::Error::msg("forced rollback"))
    })
    .await;
    assert!(rollback_res.is_err());

    assert_eq!(codes::format_code("VND", 42), "VND-000042");
    assert_ne!(codes::temp_code("VND"), codes::temp_code("VND"));

    Ok(())
}
