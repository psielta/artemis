use app::domain::ledger::finance::open_customer_receivables_cents;
use app::models::{
    AuditLog, CashRegister, CashSession, CashSessionStatus, CompanySettings, CostMethod, Customer, FinancialCategory,
    PaymentMethod, Product, PurchaseOrder, PurchaseStatus, Role, Sale, SalePayment, SaleStatus, StockMovement,
    StockMovementType, User,
};
use app::seeders;
use laravel::db;
use laravel::model::create;
use laravel::testing::prelude::*;

const ALL_18_TABLES: &[&str] = &[
    "company_settings",
    "users",
    "audit_logs",
    "categories",
    "products",
    "customers",
    "suppliers",
    "stock_movements",
    "cash_registers",
    "cash_sessions",
    "cash_movements",
    "sales",
    "sale_items",
    "sale_payments",
    "purchase_orders",
    "purchase_items",
    "financial_categories",
    "financial_entries",
];

async fn snapshot_18_table_counts() -> laravel::Result<Vec<(&'static str, i64)>> {
    let mut counts = Vec::with_capacity(ALL_18_TABLES.len());
    for &table in ALL_18_TABLES {
        let count = db::table(table).count().await? as i64;
        counts.push((table, count));
    }
    Ok(counts)
}

#[laravel::test]
async fn t_be_01_auth_and_rbac_boundaries_on_dashboard_and_admin(app: Application) -> laravel::Result<()> {
    // Guests redirected to login
    app.get("/dashboard").await.assert_redirect_to("/login");
    app.get("/usuarios").await.assert_redirect_to("/login");
    app.get("/configuracoes").await.assert_redirect_to("/login");
    app.get("/auditoria").await.assert_redirect_to("/login");

    let admin = create!(User {
        name: "Admin RBAC",
        email: "admin-rbac@artemis.local",
        email_verified_at: laravel::now(),
        password: "secret123",
        role: Role::Admin,
        active: true,
    })
    .await?;

    let gerente = User::factory().gerente().create().await?;
    let caixa = User::factory().operador_caixa().create().await?;
    let estoquista = User::factory().estoquista().create().await?;
    let inactive = create!(User {
        name: "Inativo RBAC",
        email: "inativo-rbac@artemis.local",
        email_verified_at: laravel::now(),
        password: "secret123",
        role: Role::Admin,
        active: false,
    })
    .await?;

    // Invalid password -> 422 on email
    app.post("/login")
        .json(json!({ "email": "admin-rbac@artemis.local", "password": "wrong" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    // Inactive user -> rejected on login AND forbidden on active session
    app.post("/login")
        .json(json!({ "email": "inativo-rbac@artemis.local", "password": "secret123" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    app.get("/dashboard").acting_as(&inactive).await.assert_forbidden();
    app.get("/usuarios").acting_as(&inactive).await.assert_forbidden();

    // Valid login succeeds
    app.post("/login")
        .form([("email", "admin-rbac@artemis.local"), ("password", "secret123")])
        .await
        .assert_redirect_to("/dashboard");

    // Operador de caixa: dashboard (pos mode) ok, all admin routes 403
    app.get("/dashboard")
        .acting_as(&caixa)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "pos")
        .equals("executive", serde_json::Value::Null)
        .equals("stock", serde_json::Value::Null);

    app.get("/usuarios").acting_as(&caixa).await.assert_forbidden();
    app.post("/usuarios")
        .acting_as(&caixa)
        .json(json!({
            "name": "Nope",
            "email": "nope@artemis.local",
            "password": "secret123",
            "role": "operador_caixa",
            "active": true
        }))
        .await
        .assert_forbidden();
    app.get("/configuracoes").acting_as(&caixa).await.assert_forbidden();
    app.put("/configuracoes")
        .acting_as(&caixa)
        .json(json!({}))
        .await
        .assert_forbidden();
    app.get("/auditoria").acting_as(&caixa).await.assert_forbidden();

    // Estoquista: dashboard (stock mode) ok, all admin routes 403
    app.get("/dashboard")
        .acting_as(&estoquista)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "stock")
        .equals("executive", serde_json::Value::Null)
        .equals("pos", serde_json::Value::Null);

    app.get("/usuarios").acting_as(&estoquista).await.assert_forbidden();
    app.get("/configuracoes")
        .acting_as(&estoquista)
        .await
        .assert_forbidden();
    app.get("/auditoria").acting_as(&estoquista).await.assert_forbidden();

    // Gerente: read-only on /usuarios and /configuracoes, full read on /auditoria & /dashboard, 403 on mutations
    app.get("/dashboard")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "executive");

    app.get("/usuarios")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Users/Index")
        .equals("can_manage", false);

    app.get("/configuracoes")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Settings/Index")
        .equals("can_edit", false);

    app.get("/auditoria")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Audit/Index");

    app.post("/usuarios")
        .acting_as(&gerente)
        .json(json!({
            "name": "Novo Admin",
            "email": "novo-admin@artemis.local",
            "password": "secret123",
            "role": "admin",
            "active": true
        }))
        .await
        .assert_forbidden();

    app.put(format!("/usuarios/{}", caixa.id))
        .acting_as(&gerente)
        .json(json!({
            "name": "Alterado",
            "email": caixa.email,
            "role": "gerente",
            "active": true
        }))
        .await
        .assert_forbidden();

    app.patch(format!("/usuarios/{}", caixa.id))
        .acting_as(&gerente)
        .json(json!({
            "name": "Alterado",
            "email": caixa.email,
            "role": "gerente",
            "active": true
        }))
        .await
        .assert_forbidden();

    app.delete(format!("/usuarios/{}", caixa.id))
        .acting_as(&gerente)
        .await
        .assert_forbidden();

    app.put("/configuracoes")
        .acting_as(&gerente)
        .json(json!({
            "trade_name": "Hack",
            "legal_name": "Hack Ltda",
            "cnpj": "45.821.390/0001-74",
            "receipt_footer": "Footer",
            "allow_negative_stock": true,
            "cost_method": "last_cost",
            "max_operator_discount_bps": 500,
            "default_credit_due_days": 15,
            "timezone": "America/Sao_Paulo"
        }))
        .await
        .assert_forbidden();

    // Admin has full read & manage flags and password hashes never leak
    app.get("/usuarios")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Users/Index")
        .equals("can_manage", true)
        .each("users.data", |u| u.missing("password").etc());

    app.get("/configuracoes")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Settings/Index")
        .equals("can_edit", true);

    Ok(())
}

#[laravel::test]
async fn admin_users_crud_last_admin_protection_and_audit_logs(app: Application) -> laravel::Result<()> {
    let admin = User::factory().admin().create().await?;

    // Last active admin cannot deactivate or demote themselves (422)
    app.put(format!("/usuarios/{}", admin.id))
        .acting_as(&admin)
        .json(json!({
            "name": admin.name,
            "email": admin.email,
            "role": "admin",
            "active": false
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["active"]);

    app.put(format!("/usuarios/{}", admin.id))
        .acting_as(&admin)
        .json(json!({
            "name": admin.name,
            "email": admin.email,
            "role": "gerente",
            "active": true
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["role"]);

    app.delete(format!("/usuarios/{}", admin.id))
        .acting_as(&admin)
        .json(json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["active"]);

    let reloaded_admin = User::find_or_fail(admin.id).await?;
    assert!(reloaded_admin.active);
    assert_eq!(reloaded_admin.role, Role::Admin);

    // Admin creates a new user
    app.post("/usuarios")
        .acting_as(&admin)
        .json(json!({
            "name": "Lucas Martins",
            "email": "LUCAS@ARTEMIS.LOCAL",
            "password": "password123",
            "role": "estoquista",
            "active": true
        }))
        .await
        .assert_redirect_to("/usuarios");

    let created = User::first_where(User::email.eq("lucas@artemis.local"))
        .await?
        .expect("created user");
    assert_eq!(created.name, "Lucas Martins");
    assert_eq!(created.role, Role::Estoquista);
    assert!(created.active);

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": admin.id,
            "action": "user.created",
            "entity_type": "user",
            "entity_id": created.id,
        }),
    )
    .await;

    // Duplicate email fails with 422
    app.post("/usuarios")
        .acting_as(&admin)
        .json(json!({
            "name": "Duplicado",
            "email": "lucas@artemis.local",
            "password": "password123",
            "role": "estoquista",
            "active": true
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);

    // Admin promotes user to admin and edits name
    app.patch(format!("/usuarios/{}", created.id))
        .acting_as(&admin)
        .json(json!({
            "name": "Lucas Martins Silva",
            "email": "lucas@artemis.local",
            "role": "admin",
            "active": true
        }))
        .await
        .assert_redirect_to("/usuarios");

    let promoted = User::find_or_fail(created.id).await?;
    assert_eq!(promoted.name, "Lucas Martins Silva");
    assert_eq!(promoted.role, Role::Admin);

    // Admin resets password and verifies login works with the new password
    app.put(format!("/usuarios/{}/senha", created.id))
        .acting_as(&admin)
        .json(json!({
            "password": "newpassword99",
            "password_confirmation": "newpassword99"
        }))
        .await
        .assert_redirect_to("/usuarios");

    app.post("/login")
        .form([("email", "lucas@artemis.local"), ("password", "newpassword99")])
        .await
        .assert_redirect_to("/dashboard");

    // Admin soft-deactivates the second user
    app.delete(format!("/usuarios/{}", created.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to("/usuarios");

    let deactivated = User::find_or_fail(created.id).await?;
    assert!(!deactivated.active);

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": admin.id,
            "action": "user.deactivated",
            "entity_type": "user",
            "entity_id": created.id,
        }),
    )
    .await;

    Ok(())
}

#[laravel::test]
async fn admin_company_settings_update_and_audit_filters(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;

    // Rejects invalid timezone & invalid discount bps
    app.put("/configuracoes")
        .acting_as(&admin)
        .json(json!({
            "trade_name": "Artemis Super",
            "legal_name": "Artemis Super Ltda",
            "cnpj": "45.821.390/0001-74",
            "receipt_footer": "Obrigado!",
            "allow_negative_stock": false,
            "cost_method": "weighted_avg",
            "max_operator_discount_bps": 1000,
            "default_credit_due_days": 30,
            "timezone": "Mars/Olympus"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["timezone"]);

    // Valid update persists and writes audit log
    app.put("/configuracoes")
        .acting_as(&admin)
        .json(json!({
            "trade_name": "Artemis Supermercado",
            "legal_name": "Artemis Mercado & Variedades Ltda",
            "cnpj": "45.821.390/0001-74",
            "state_registration": "244.891.203.118",
            "phone": "(19) 3251-4899",
            "email": "FINANCEIRO@ARTEMIS.LOCAL",
            "address": "Av. Brasil, 2000",
            "city": "Campinas",
            "state": "sp",
            "zip_code": "13073-012",
            "receipt_footer": "Volte sempre ao Artemis Supermercado!",
            "allow_negative_stock": true,
            "cost_method": "last_cost",
            "max_operator_discount_bps": 1500,
            "default_credit_due_days": 45,
            "timezone": "America/Sao_Paulo"
        }))
        .await
        .assert_redirect_to("/configuracoes");

    let updated = CompanySettings::find_or_fail(1).await?;
    assert_eq!(updated.trade_name, "Artemis Supermercado");
    assert_eq!(updated.email.as_deref(), Some("financeiro@artemis.local"));
    assert_eq!(updated.state.as_deref(), Some("SP"));
    assert!(updated.allow_negative_stock);
    assert_eq!(updated.cost_method, CostMethod::LastCost);
    assert_eq!(updated.max_operator_discount_bps, 1500);
    assert_eq!(updated.default_credit_due_days, 45);

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": admin.id,
            "action": "company_settings.updated",
            "entity_type": "company_settings",
            "entity_id": 1,
        }),
    )
    .await;

    // Audit endpoint filters cleanly by action, entity_type, user_id, search
    let url = format!(
        "/auditoria?user_id={}&action=company_settings.updated&entity_type=company_settings&search=supermercado",
        admin.id
    );
    app.get(&url)
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Audit/Index")
        .equals("logs.total", 1)
        .equals("logs.data.0.action", "company_settings.updated");

    Ok(())
}

#[laravel::test]
async fn t_be_11_demo_seeder_is_idempotent_and_dashboard_kpis_match_seeded_data(
    app: Application,
) -> laravel::Result<()> {
    seeders::seed_base().await?;
    seeders::demo::run().await?;

    let first_counts = snapshot_18_table_counts().await?;

    // Run a SECOND time to prove strict idempotency across ALL 18 tables
    seeders::seed_base().await?;
    seeders::demo::run().await?;

    let second_counts = snapshot_18_table_counts().await?;
    assert_eq!(
        first_counts, second_counts,
        "Running seed_base() + demo::run() twice must keep exact row counts across all 18 tables"
    );

    let count_of = |name: &str| -> i64 { first_counts.iter().find(|(t, _)| *t == name).map(|(_, c)| *c).unwrap() };

    // Assert exact master & transactional demo seed counts from blueprint Section 5
    assert_eq!(count_of("company_settings"), 1);
    assert_eq!(count_of("users"), 4);
    assert_eq!(count_of("categories"), 6);
    assert_eq!(count_of("products"), 24);
    assert_eq!(count_of("customers"), 6);
    assert_eq!(count_of("suppliers"), 4);
    assert_eq!(count_of("cash_registers"), 2);
    assert_eq!(count_of("cash_sessions"), 3);
    assert_eq!(count_of("cash_movements"), 4);
    assert_eq!(count_of("sales"), 16);
    assert_eq!(count_of("sale_payments"), 17); // 15 single + 2 for mixed PIX+Dinheiro
    assert_eq!(count_of("purchase_orders"), 3);
    assert_eq!(count_of("financial_categories"), 10);
    assert!(count_of("stock_movements") > 24);
    assert!(count_of("financial_entries") > 15);
    assert!(count_of("audit_logs") >= 8);

    // Product stock distribution: 18 healthy, 4 low, 2 zero + every product matches its stock ledger
    let products = Product::query().get().await?;
    let healthy = products.iter().filter(|p| p.stock_milli > p.min_stock_milli).count();
    let low = products
        .iter()
        .filter(|p| p.stock_milli > 0 && p.stock_milli <= p.min_stock_milli)
        .count();
    let zero = products.iter().filter(|p| p.stock_milli == 0).count();
    assert_eq!(healthy, 18);
    assert_eq!(low, 4);
    assert_eq!(zero, 2);

    for product in &products {
        let product_id = product.id;
        let ledger_sum = db::query!(
            "SELECT COALESCE(SUM(quantity_delta_milli), 0)
             FROM stock_movements
             WHERE product_id = {product_id}"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
        assert_eq!(
            product.stock_milli, ledger_sum,
            "Stock ledger sum must match product {} ({})",
            product.sku, product.name
        );
    }

    // Cash sessions invariants: 1 open on CX-01 for caixa@artemis.local, CX-02 free, 1 zero-diff, 1 -R$2.50 diff
    let caixa_user = User::first_where(User::email.eq("caixa@artemis.local"))
        .await?
        .expect("caixa user");
    let cx01 = CashRegister::first_where(CashRegister::code.eq("CX-01"))
        .await?
        .expect("CX-01");
    let cx02 = CashRegister::first_where(CashRegister::code.eq("CX-02"))
        .await?
        .expect("CX-02");

    let open_sessions = CashSession::query()
        .filter(CashSession::status.eq(CashSessionStatus::Open))
        .get()
        .await?;
    assert_eq!(open_sessions.len(), 1);
    assert_eq!(open_sessions[0].cash_register_id, cx01.id);
    assert_eq!(open_sessions[0].user_id, caixa_user.id);
    assert_eq!(open_sessions[0].opening_balance_cents, 20_000);

    let cx02_open = CashSession::query()
        .filter(CashSession::cash_register_id.eq(cx02.id) & CashSession::status.eq(CashSessionStatus::Open))
        .exists()
        .await?;
    assert!(!cx02_open, "CX-02 must stay free for immediate testing");

    let closed_sessions = CashSession::query()
        .filter(CashSession::status.eq(CashSessionStatus::Closed))
        .get()
        .await?;
    assert_eq!(closed_sessions.len(), 2);
    assert!(closed_sessions.iter().any(|s| s.difference_cash_cents == Some(0)));
    assert!(closed_sessions.iter().any(|s| s.difference_cash_cents == Some(-250)));

    // Mixed payment sale VND-000014: PIX + Dinheiro with change
    let mixed = Sale::first_where(Sale::code.eq("VND-000014"))
        .await?
        .expect("mixed sale");
    assert_eq!(mixed.change_cents, 1_000);
    let mixed_payments = SalePayment::query()
        .filter(SalePayment::sale_id.eq(mixed.id))
        .get()
        .await?;
    assert_eq!(mixed_payments.len(), 2);
    assert!(mixed_payments.iter().any(|p| p.method == PaymentMethod::Pix));
    assert!(
        mixed_payments
            .iter()
            .any(|p| p.method == PaymentMethod::Dinheiro && p.change_cents == 1_000)
    );
    let mixed_net_sum: i64 = mixed_payments.iter().map(|p| p.net_amount_cents).sum();
    assert_eq!(mixed_net_sum, mixed.total_cents);

    // Cancelled sale VND-000010: full stock & financial reversal
    let cancelled = Sale::first_where(Sale::code.eq("VND-000010"))
        .await?
        .expect("cancelled sale");
    assert_eq!(cancelled.status, SaleStatus::Cancelled);
    let refund_stock_moves = StockMovement::query()
        .filter(
            StockMovement::reference_id.eq(cancelled.id)
                & StockMovement::movement_type.eq(StockMovementType::EstornoVenda),
        )
        .count()
        .await?;
    assert_eq!(refund_stock_moves, 3);
    let refund_cat = FinancialCategory::first_where(FinancialCategory::code.eq("SYS-ESTORNO-VENDAS"))
        .await?
        .expect("refund category");
    app.assert_database_has(
        "financial_entries",
        json!({
            "sale_id": cancelled.id,
            "category_id": refund_cat.id,
            "entry_type": "payable",
            "status": "paid",
        }),
    )
    .await;

    // Customer near credit limit (João Pedro Almeida)
    let joao = Customer::first_where(Customer::document.eq("31245879011"))
        .await?
        .expect("João Pedro");
    let joao_open = open_customer_receivables_cents(joao.id).await?;
    assert!(
        joao_open > 40_000 && joao_open <= joao.credit_limit_cents,
        "João Pedro should have open crediário close to his R$ 500 limit (got {joao_open} / {})",
        joao.credit_limit_cents
    );

    // Purchase orders: 2 received + 1 ordered
    let po_ordered = PurchaseOrder::first_where(PurchaseOrder::code.eq("CMP-000003"))
        .await?
        .expect("CMP-000003");
    assert_eq!(po_ordered.status, PurchaseStatus::Ordered);

    // All 4 seeded users can authenticate with artemis123
    for email in [
        "admin@artemis.local",
        "gerente@artemis.local",
        "caixa@artemis.local",
        "estoque@artemis.local",
    ] {
        app.post("/login")
            .form([("email", email), ("password", "artemis123")])
            .await
            .assert_redirect_to("/dashboard");
    }

    // Executive Dashboard renders coherent KPIs, charts, top products, alerts
    let admin = User::first_where(User::email.eq("admin@artemis.local"))
        .await?
        .expect("admin");
    let estoque = User::first_where(User::email.eq("estoque@artemis.local"))
        .await?
        .expect("estoquista");

    app.get("/dashboard")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "executive")
        .equals("stock_alerts.total_active_products", 24)
        .equals("stock_alerts.low_stock_count", 4)
        .equals("stock_alerts.out_of_stock_count", 2)
        .equals("executive.kpis.sales_today_count", 3)
        .equals("executive.kpis.open_sessions_count", 1)
        .equals("executive.kpis.pending_purchases_count", 1)
        .satisfies("executive.kpis.sales_today_cents", |v: i64| v > 0)
        .satisfies("executive.kpis.revenue_month_cents", |v: i64| v > 0)
        .satisfies("executive.kpis.gross_profit_month_cents", |v: i64| v > 0)
        .satisfies("executive.kpis.gross_margin_bps", |v: i64| v > 0 && v < 10_000)
        .satisfies("executive.kpis", |kpis: serde_json::Value| {
            let rev = kpis["revenue_month_cents"].as_i64().unwrap_or(0);
            let cmv = kpis["cmv_month_cents"].as_i64().unwrap_or(0);
            let profit = kpis["gross_profit_month_cents"].as_i64().unwrap_or(0);
            profit == rev - cmv
        })
        .satisfies("executive.kpis.payable_overdue_count", |v: i64| v >= 1)
        .satisfies("executive.kpis.payable_due_7d_count", |v: i64| v >= 1)
        .satisfies("executive.kpis.receivable_overdue_count", |v: i64| v >= 1)
        .satisfies("executive.kpis.receivable_due_7d_count", |v: i64| v >= 1)
        .has_count("executive.revenue_last_14_days", 14)
        .has_count("executive.payment_distribution", 5)
        .each("executive.payment_distribution", |row| {
            row.satisfies("total_cents", |v: i64| v > 0).etc()
        })
        .has_count("executive.top_products", 10)
        .has("executive.upcoming_payables")
        .has("executive.upcoming_receivables");

    // Operator dashboard shows active CX-01 session and today's 3 sales without executive finance
    app.get("/dashboard")
        .acting_as(&caixa_user)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "pos")
        .equals("executive", serde_json::Value::Null)
        .equals("pos.my_sales_today_count", 3)
        .equals("pos.active_session.register_code", "CX-01");

    // Stock clerk dashboard shows pending purchase and stock alerts without executive finance
    app.get("/dashboard")
        .acting_as(&estoque)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard/Index")
        .equals("view_mode", "stock")
        .equals("executive", serde_json::Value::Null)
        .equals("stock.pending_purchases_count", 1);

    // Ensure Audit logs page renders seeded audit entries cleanly
    let audit_count = AuditLog::query().count().await?;
    assert!(audit_count >= 8);
    app.get("/auditoria")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Admin/Audit/Index")
        .has("logs.data.0.action");

    Ok(())
}
