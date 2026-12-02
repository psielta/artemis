use app::domain::ledger::finance::{CreateEntryCmd, SystemCategory, create_entry, resolve_system_category};
use app::domain::money::{line_cost_cents, line_gross_cents, margin_bps};
use app::models::{
    Category, CompanySettings, Customer, FinancialEntryStatus, FinancialEntryType, PaymentMethod, PersonType, Product,
    StockMovement, StockMovementType, Supplier, Unit, User,
};
use app::seeders;
use laravel::model::{create, update};
use laravel::testing::prelude::*;

#[laravel::test]
async fn categories_crud_slug_uniqueness_filters_and_soft_inactivation(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;

    // Create category with accents -> automatic normalized slug
    app.post("/categorias")
        .acting_as(&admin)
        .json(json!({
            "name": "Açougue & Frios",
            "description": "Carnes e frios fatiados"
        }))
        .await
        .assert_redirect_to("/categorias");

    let cat = Category::first_where(Category::name.eq("Açougue & Frios"))
        .await?
        .expect("category created");
    assert_eq!(cat.slug, "acougue-frios");
    assert!(cat.active);

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": admin.id,
            "action": "category.created",
            "entity_type": "category",
            "entity_id": cat.id,
        }),
    )
    .await;

    // Duplicate name (case-insensitive) -> 422
    app.post("/categorias")
        .acting_as(&admin)
        .json(json!({ "name": "AÇOUGUE & FRIOS" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);

    // Slug collision -> unique suffix -2
    app.post("/categorias")
        .acting_as(&admin)
        .json(json!({ "name": "Bebidas" }))
        .await
        .assert_redirect_to("/categorias");
    app.post("/categorias")
        .acting_as(&admin)
        .json(json!({ "name": "Bebidas!" }))
        .await
        .assert_redirect_to("/categorias");

    let bebidas = Category::first_where(Category::name.eq("Bebidas"))
        .await?
        .expect("bebidas");
    let bebidas_bang = Category::first_where(Category::name.eq("Bebidas!"))
        .await?
        .expect("bebidas!");
    assert_eq!(bebidas.slug, "bebidas");
    assert_eq!(bebidas_bang.slug, "bebidas-2");

    // Link a product to Bebidas so we can test products_count and soft-inactivation
    create!(Product {
        category_id: Some(bebidas.id),
        sku: "CAT-TEST-001",
        barcode: None::<String>,
        name: "Água Mineral 500ml",
        description: None::<String>,
        unit: Unit::Un,
        cost_price_cents: 120,
        sale_price_cents: 250,
        stock_milli: 0,
        min_stock_milli: 0,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    // Index search & active filter + products_count
    app.get("/categorias?search=bebidas&status=active")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Catalog/Categories/Index")
        .equals("can_manage", true)
        .equals("categories.data.0.name", "Bebidas")
        .equals("categories.data.0.products_count", 1);

    // Update category
    app.put(format!("/categorias/{}", cat.id))
        .acting_as(&admin)
        .json(json!({
            "name": "Açougue Premium",
            "description": "Cortes especiais",
            "active": true
        }))
        .await
        .assert_redirect_to("/categorias");

    let updated = Category::find_or_fail(cat.id).await?;
    assert_eq!(updated.name, "Açougue Premium");
    assert_eq!(updated.slug, "acougue-premium");

    // Delete unreferenced category -> physically removed
    app.delete(format!("/categorias/{}", bebidas_bang.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to("/categorias");
    assert!(Category::find(bebidas_bang.id).await?.is_none());

    // Delete category with linked products -> soft-inactivated (active = false)
    app.delete(format!("/categorias/{}", bebidas.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to("/categorias");

    let inactivated = Category::find_or_fail(bebidas.id).await?;
    assert!(!inactivated.active);

    Ok(())
}

#[laravel::test]
async fn t_be_02_products_units_fractional_validation_margin_and_inactivation(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let estoquista = User::factory().estoquista().create().await?;

    let category = create!(Category {
        name: "Frios & Laticínios",
        slug: "frios-laticinios",
        description: None::<String>,
        active: true,
    })
    .await?;

    // Reject fractional initial_stock_milli on discrete UN (422)
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "category_id": category.id,
            "sku": "UN-FRAC-1",
            "name": "Refrigerante Lata",
            "unit": "UN",
            "cost_price_cents": 250,
            "sale_price_cents": 450,
            "min_stock_milli": 1000,
            "initial_stock_milli": 1500
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["initial_stock_milli"]);

    // Reject fractional initial_stock_milli on discrete CX (422)
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "category_id": category.id,
            "sku": "CX-FRAC-1",
            "name": "Caixa Leite 12x1L",
            "unit": "CX",
            "cost_price_cents": 4800,
            "sale_price_cents": 6200,
            "min_stock_milli": 1000,
            "initial_stock_milli": 500
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["initial_stock_milli"]);

    // Reject fractional min_stock_milli on discrete UN (422)
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "category_id": category.id,
            "sku": "UN-MIN-FRAC",
            "name": "Água 1L",
            "unit": "UN",
            "cost_price_cents": 150,
            "sale_price_cents": 300,
            "min_stock_milli": 250
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["min_stock_milli"]);

    // Accept 1,250 KG (1250 milli) with exact cost/sale cents
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "category_id": category.id,
            "sku": "kg-muss-01",
            "barcode": "7891000123456",
            "name": "Queijo Mussarela Fatiado",
            "unit": "KG",
            "cost_price_cents": 2500,
            "sale_price_cents": 3990,
            "min_stock_milli": 2000,
            "initial_stock_milli": 1250
        }))
        .await
        .assert_redirect_to("/produtos");

    let product = Product::first_where(Product::sku.eq("KG-MUSS-01"))
        .await?
        .expect("product created with uppercased SKU");
    assert_eq!(product.stock_milli, 1250);
    assert_eq!(product.unit, Unit::Kg);
    assert_eq!(margin_bps(product.cost_price_cents, product.sale_price_cents), 3734);
    assert_eq!(line_gross_cents(1250, 3990)?, 4988);
    assert_eq!(line_cost_cents(1250, 2500)?, 3125);

    // Initial stock must be recorded in stock_movements as Entrada
    let initial_mov = StockMovement::first_where(StockMovement::product_id.eq(product.id))
        .await?
        .expect("initial stock movement");
    assert_eq!(initial_mov.movement_type, StockMovementType::Entrada);
    assert_eq!(initial_mov.balance_before_milli, 0);
    assert_eq!(initial_mov.quantity_delta_milli, 1250);
    assert_eq!(initial_mov.balance_after_milli, 1250);
    assert_eq!(initial_mov.unit_cost_cents, 2500);

    // Duplicate SKU and duplicate barcode rejected (422)
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "sku": "KG-MUSS-01",
            "name": "Outro Queijo",
            "unit": "KG",
            "cost_price_cents": 2000,
            "sale_price_cents": 3000
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["sku"]);

    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "sku": "KG-MUSS-02",
            "barcode": "7891000123456",
            "name": "Outro Queijo",
            "unit": "KG",
            "cost_price_cents": 2000,
            "sale_price_cents": 3000
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["barcode"]);

    // Cannot switch KG product with fractional stock (1250) to discrete UN
    app.put(format!("/produtos/{}", product.id))
        .acting_as(&estoquista)
        .json(json!({
            "category_id": category.id,
            "sku": "KG-MUSS-01",
            "barcode": "7891000123456",
            "name": "Queijo Mussarela Fatiado",
            "unit": "UN",
            "cost_price_cents": 2500,
            "sale_price_cents": 3990,
            "min_stock_milli": 2000
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["unit"]);

    // Product listing computes exact margin_bps and filters low stock (1250 <= 2000)
    app.get("/produtos?search=7891000123456&stock_alert=low")
        .acting_as(&estoquista)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Catalog/Products/Index")
        .equals("products.data.0.sku", "KG-MUSS-01")
        .equals("products.data.0.margin_bps", 3734);

    // Delete referenced product -> soft-inactivated (active = false) instead of physical delete
    app.delete(format!("/produtos/{}", product.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect_to("/produtos");

    let inactivated = Product::find_or_fail(product.id).await?;
    assert!(!inactivated.active);
    assert_eq!(inactivated.stock_milli, 1250);

    // Stock movement on inactive product is rejected (422)
    app.post("/estoque/movimentacoes")
        .acting_as(&estoquista)
        .json(json!({
            "product_id": product.id,
            "movement_type": "entrada",
            "quantity_milli": 500,
            "reason": "Tentativa em produto inativo"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["product_id"]);

    // Unreferenced product with zero stock can be physically deleted
    app.post("/produtos")
        .acting_as(&estoquista)
        .json(json!({
            "sku": "TEMP-DEL-01",
            "name": "Produto Temporário",
            "unit": "UN",
            "cost_price_cents": 500,
            "sale_price_cents": 900
        }))
        .await
        .assert_redirect_to("/produtos");

    let temp = Product::first_where(Product::sku.eq("TEMP-DEL-01"))
        .await?
        .expect("temp product");
    app.delete(format!("/produtos/{}", temp.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect_to("/produtos");
    assert!(Product::find(temp.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn t_be_03_atomic_stock_movements_negative_policy_and_adjustments(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let admin = User::factory().admin().create().await?;

    // Create active UN product with 2 UN (2000 milli)
    app.post("/produtos")
        .acting_as(&admin)
        .json(json!({
            "sku": "EST-UN-01",
            "name": "Arroz Tipo 1 5kg",
            "unit": "UN",
            "cost_price_cents": 1800,
            "sale_price_cents": 2690,
            "min_stock_milli": 3000,
            "initial_stock_milli": 2000
        }))
        .await
        .assert_redirect_to("/produtos");

    let product = Product::first_where(Product::sku.eq("EST-UN-01"))
        .await?
        .expect("product");

    // Reject fractional movement on UN product (422)
    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "entrada",
            "quantity_milli": 1500,
            "reason": "Fração inválida"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["quantity_milli"]);

    // With allow_negative_stock = false: Saida > balance rejected (422) atomically without altering stock
    let mov_count_before = StockMovement::query()
        .filter(StockMovement::product_id.eq(product.id))
        .count()
        .await?;

    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "saida",
            "quantity_milli": 3000,
            "reason": "Baixa acima do saldo"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["quantity_milli"]);

    assert_eq!(Product::find_or_fail(product.id).await?.stock_milli, 2000);
    assert_eq!(
        StockMovement::query()
            .filter(StockMovement::product_id.eq(product.id))
            .count()
            .await?,
        mov_count_before
    );
    app.assert_database_missing(
        "audit_logs",
        json!({ "action": "stock.saida", "entity_id": product.id }),
    )
    .await;

    // Ajuste requires non-empty reason (422)
    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "ajuste",
            "new_balance_milli": 5000,
            "reason": "   "
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["reason"]);

    // Entrada manual updates stock and records ledger + audit
    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "entrada",
            "quantity_milli": 3000,
            "unit_cost_cents": 1900,
            "document_number": "NF-4401",
            "reason": "Reposição avulsa"
        }))
        .await
        .assert_redirect_to("/estoque");

    assert_eq!(Product::find_or_fail(product.id).await?.stock_milli, 5000);

    // Ajuste manual by target balance (5000 -> 4000 => delta -1000)
    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "ajuste",
            "new_balance_milli": 4000,
            "document_number": "INV-01",
            "reason": "Inventário mensal"
        }))
        .await
        .assert_redirect_to("/estoque");

    let latest_adj = StockMovement::query()
        .filter(StockMovement::product_id.eq(product.id))
        .filter(StockMovement::movement_type.eq(StockMovementType::Ajuste))
        .order_by(StockMovement::id.desc())
        .first()
        .await?
        .expect("adjustment movement");

    assert_eq!(latest_adj.balance_before_milli, 5000);
    assert_eq!(latest_adj.quantity_delta_milli, -1000);
    assert_eq!(latest_adj.balance_after_milli, 4000);
    assert_eq!(latest_adj.reason, "Inventário mensal");
    assert_eq!(latest_adj.document_number.as_deref(), Some("INV-01"));

    app.assert_database_has(
        "audit_logs",
        json!({
            "user_id": admin.id,
            "action": "stock.ajuste",
            "entity_type": "product",
            "entity_id": product.id,
        }),
    )
    .await;

    // Verify /estoque renders KPIs and filtered movement history
    app.get(format!(
        "/estoque?movement_product_id={}&movement_type=ajuste&movement_search=INV-01",
        product.id
    ))
    .acting_as(&admin)
    .await
    .assert_ok()
    .assert_inertia()
    .component("Inventory/Index")
    .equals("kpis.total_active_products", 1)
    .equals("kpis.total_stock_cost_cents", 7200) // 4 UN * R$ 18,00
    .equals("movements.data.0.balance_before_milli", 5000)
    .equals("movements.data.0.quantity_delta_milli", -1000)
    .equals("movements.data.0.balance_after_milli", 4000);

    // When allow_negative_stock = true, saida > balance succeeds
    let mut settings = CompanySettings::find_or_fail(1).await?;
    update!(settings {
        allow_negative_stock: true
    })
    .await?;

    app.post("/estoque/movimentacoes")
        .acting_as(&admin)
        .json(json!({
            "product_id": product.id,
            "movement_type": "saida",
            "quantity_milli": 6000,
            "reason": "Saída com saldo negativo liberado"
        }))
        .await
        .assert_redirect_to("/estoque");

    assert_eq!(Product::find_or_fail(product.id).await?.stock_milli, -2000);

    Ok(())
}

#[laravel::test]
async fn customers_crud_document_normalization_receivables_and_soft_inactivation(
    app: Application,
) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let gerente = User::factory().gerente().create().await?;

    // Create PF with formatted CPF -> stored digits only
    app.post("/clientes")
        .acting_as(&gerente)
        .json(json!({
            "person_type": "PF",
            "name": "João da Silva",
            "document": "123.456.789-01",
            "phone": "(19) 99999-1111",
            "email": "JOAO@EXEMPLO.COM",
            "credit_limit_cents": 50_000
        }))
        .await
        .assert_redirect_to("/clientes");

    let customer = Customer::first_where(Customer::document.eq("12345678901"))
        .await?
        .expect("customer with normalized CPF");
    assert_eq!(customer.email.as_deref(), Some("joao@exemplo.com"));
    assert_eq!(customer.credit_limit_cents, 50_000);

    // Invalid CPF length -> 422
    app.post("/clientes")
        .acting_as(&gerente)
        .json(json!({
            "person_type": "PF",
            "name": "CPF Inválido",
            "document": "123.456"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["document"]);

    // Duplicate normalized CPF -> 422
    app.post("/clientes")
        .acting_as(&gerente)
        .json(json!({
            "person_type": "PF",
            "name": "Outro João",
            "document": "12345678901"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["document"]);

    // Create PJ with formatted CNPJ -> normalized 14 digits
    app.post("/clientes")
        .acting_as(&gerente)
        .json(json!({
            "person_type": "PJ",
            "name": "Padaria Central Ltda",
            "document": "12.345.678/0001-99",
            "credit_limit_cents": 200_000
        }))
        .await
        .assert_redirect_to("/clientes");

    let pj = Customer::first_where(Customer::document.eq("12345678000199"))
        .await?
        .expect("PJ customer");
    assert_eq!(pj.person_type, PersonType::Pj);

    // Add a pending receivable for João -> open_receivables_cents = 15_000, available = 35_000
    let sys_cat = resolve_system_category(SystemCategory::SalesPdv).await?;
    let today = laravel::time::today();
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Receivable,
        category_id: sys_cat.id,
        description: "Crediário parcela 1/1".to_string(),
        customer_id: Some(customer.id),
        supplier_id: None,
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: gerente.id,
        payment_method: Some(PaymentMethod::Crediario),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 15_000,
        paid_cents: 0,
        status: FinancialEntryStatus::Pending,
        competence_date: today,
        due_date: today.plus(30.days()),
        paid_at: None,
        paid_by: None,
        notes: None,
    })
    .await?;

    app.get("/clientes?search=123.456.789-01")
        .acting_as(&gerente)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Catalog/Customers/Index")
        .equals("can_edit_credit_limit", true)
        .equals("customers.data.0.name", "João da Silva")
        .equals("customers.data.0.credit_limit_cents", 50_000)
        .equals("customers.data.0.open_receivables_cents", 15_000)
        .equals("customers.data.0.available_credit_cents", 35_000);

    // Delete customer with linked receivable -> soft-inactivated
    app.delete(format!("/clientes/{}", customer.id))
        .acting_as(&gerente)
        .await
        .assert_redirect_to("/clientes");
    assert!(!Customer::find_or_fail(customer.id).await?.active);

    // Delete unreferenced PJ customer -> physically deleted
    app.delete(format!("/clientes/{}", pj.id))
        .acting_as(&gerente)
        .await
        .assert_redirect_to("/clientes");
    assert!(Customer::find(pj.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn suppliers_crud_cnpj_normalization_and_soft_inactivation(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;
    let estoquista = User::factory().estoquista().create().await?;

    // Create supplier with formatted CNPJ
    app.post("/fornecedores")
        .acting_as(&estoquista)
        .json(json!({
            "name": "Distribuidora Paulista Ltda",
            "trade_name": "Paulista Bebidas",
            "cnpj": "11.222.333/0001-81",
            "contact_name": "Carlos Compras",
            "phone": "(11) 3333-4444",
            "email": "VENDAS@PAULISTA.COM.BR",
            "payment_terms_days": 45
        }))
        .await
        .assert_redirect_to("/fornecedores");

    let supplier = Supplier::first_where(Supplier::cnpj.eq("11222333000181"))
        .await?
        .expect("supplier created with normalized CNPJ");
    assert_eq!(supplier.payment_terms_days, 45);
    assert_eq!(supplier.email.as_deref(), Some("vendas@paulista.com.br"));

    // Reject invalid CNPJ and duplicate CNPJ
    app.post("/fornecedores")
        .acting_as(&estoquista)
        .json(json!({
            "name": "Fornecedor CNPJ Ruim",
            "cnpj": "123456"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cnpj"]);

    app.post("/fornecedores")
        .acting_as(&estoquista)
        .json(json!({
            "name": "Fornecedor Duplicado",
            "cnpj": "11222333000181"
        }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cnpj"]);

    // Index search by formatted CNPJ
    app.get("/fornecedores?search=11.222.333")
        .acting_as(&estoquista)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Catalog/Suppliers/Index")
        .equals("suppliers.data.0.name", "Distribuidora Paulista Ltda");

    // Update supplier
    app.put(format!("/fornecedores/{}", supplier.id))
        .acting_as(&estoquista)
        .json(json!({
            "name": "Distribuidora Paulista S/A",
            "trade_name": "Paulista Bebidas",
            "cnpj": "11.222.333/0001-81",
            "payment_terms_days": 30,
            "active": true
        }))
        .await
        .assert_redirect_to("/fornecedores");

    let updated = Supplier::find_or_fail(supplier.id).await?;
    assert_eq!(updated.name, "Distribuidora Paulista S/A");
    assert_eq!(updated.payment_terms_days, 30);

    // Link a financial entry so deletion triggers soft-inactivation
    let sys_cat = resolve_system_category(SystemCategory::MerchandisePurchase).await?;
    let today = laravel::time::today();
    create_entry(CreateEntryCmd {
        entry_type: FinancialEntryType::Payable,
        category_id: sys_cat.id,
        description: "NF compra fornecedor".to_string(),
        customer_id: None,
        supplier_id: Some(supplier.id),
        sale_id: None,
        purchase_order_id: None,
        cash_session_id: None,
        user_id: estoquista.id,
        payment_method: Some(PaymentMethod::Boleto),
        installment_number: 1,
        installment_total: 1,
        amount_cents: 80_000,
        paid_cents: 0,
        status: FinancialEntryStatus::Pending,
        competence_date: today,
        due_date: today.plus(30.days()),
        paid_at: None,
        paid_by: None,
        notes: None,
    })
    .await?;

    app.delete(format!("/fornecedores/{}", supplier.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect_to("/fornecedores");
    assert!(!Supplier::find_or_fail(supplier.id).await?.active);

    // Unreferenced supplier is physically deleted
    let temp = create!(Supplier {
        name: "Fornecedor Temporário",
        trade_name: None::<String>,
        cnpj: None::<String>,
        contact_name: None::<String>,
        phone: None::<String>,
        email: None::<String>,
        address: None::<String>,
        payment_terms_days: 15,
        notes: None::<String>,
        active: true,
    })
    .await?;

    app.delete(format!("/fornecedores/{}", temp.id))
        .acting_as(&estoquista)
        .await
        .assert_redirect_to("/fornecedores");
    assert!(Supplier::find(temp.id).await?.is_none());

    Ok(())
}

#[laravel::test]
async fn rbac_matrix_enforces_all_catalog_and_inventory_permissions(app: Application) -> laravel::Result<()> {
    seeders::seed_base().await?;

    let admin = User::factory().admin().create().await?;
    let gerente = User::factory().gerente().create().await?;
    let caixa = User::factory().operador_caixa().create().await?;
    let estoquista = User::factory().estoquista().create().await?;

    let category = create!(Category {
        name: "Mercearia RBAC",
        slug: "mercearia-rbac",
        description: None::<String>,
        active: true,
    })
    .await?;

    let product = create!(Product {
        category_id: Some(category.id),
        sku: "RBAC-001",
        barcode: None::<String>,
        name: "Café Torrado 500g",
        description: None::<String>,
        unit: Unit::Un,
        cost_price_cents: 1200,
        sale_price_cents: 1890,
        stock_milli: 5000,
        min_stock_milli: 1000,
        image_url: None::<String>,
        active: true,
    })
    .await?;

    let customer = create!(Customer {
        person_type: PersonType::Pf,
        name: "Cliente RBAC",
        document: Some("99988877766".to_string()),
        phone: None::<String>,
        email: None::<String>,
        address: None::<String>,
        credit_limit_cents: 30_000,
        notes: None::<String>,
        active: true,
    })
    .await?;

    let supplier = create!(Supplier {
        name: "Fornecedor RBAC",
        trade_name: None::<String>,
        cnpj: None::<String>,
        contact_name: None::<String>,
        phone: None::<String>,
        email: None::<String>,
        address: None::<String>,
        payment_terms_days: 30,
        notes: None::<String>,
        active: true,
    })
    .await?;

    // Guests redirected to login
    app.get("/categorias").await.assert_redirect_to("/login");
    app.get("/produtos").await.assert_redirect_to("/login");
    app.get("/clientes").await.assert_redirect_to("/login");
    app.get("/fornecedores").await.assert_redirect_to("/login");
    app.get("/estoque").await.assert_redirect_to("/login");

    // --- Operador de Caixa ---
    // Allowed reads
    app.get("/categorias").acting_as(&caixa).await.assert_ok();
    app.get("/produtos").acting_as(&caixa).await.assert_ok();
    app.get("/estoque").acting_as(&caixa).await.assert_ok();
    app.get("/clientes")
        .acting_as(&caixa)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("can_edit_credit_limit", false)
        .equals("can_delete", false);

    // Blocked on categories, products, inventory movements, and suppliers
    app.post("/categorias")
        .acting_as(&caixa)
        .json(json!({ "name": "Bloqueada" }))
        .await
        .assert_forbidden();
    app.put(format!("/categorias/{}", category.id))
        .acting_as(&caixa)
        .json(json!({ "name": "Alterada" }))
        .await
        .assert_forbidden();
    app.delete(format!("/categorias/{}", category.id))
        .acting_as(&caixa)
        .await
        .assert_forbidden();

    app.post("/produtos")
        .acting_as(&caixa)
        .json(json!({
            "sku": "BLK-1",
            "name": "Bloqueado",
            "unit": "UN",
            "cost_price_cents": 100,
            "sale_price_cents": 200
        }))
        .await
        .assert_forbidden();
    app.put(format!("/produtos/{}", product.id))
        .acting_as(&caixa)
        .json(json!({
            "sku": "RBAC-001",
            "name": "Alterado",
            "unit": "UN",
            "cost_price_cents": 1200,
            "sale_price_cents": 1890
        }))
        .await
        .assert_forbidden();
    app.delete(format!("/produtos/{}", product.id))
        .acting_as(&caixa)
        .await
        .assert_forbidden();

    app.post("/estoque/movimentacoes")
        .acting_as(&caixa)
        .json(json!({
            "product_id": product.id,
            "movement_type": "entrada",
            "quantity_milli": 1000,
            "reason": "Operador não pode"
        }))
        .await
        .assert_forbidden();

    app.get("/fornecedores").acting_as(&caixa).await.assert_forbidden();
    app.post("/fornecedores")
        .acting_as(&caixa)
        .json(json!({ "name": "Fornecedor Bloqueado" }))
        .await
        .assert_forbidden();
    app.put(format!("/fornecedores/{}", supplier.id))
        .acting_as(&caixa)
        .json(json!({ "name": "Alterado" }))
        .await
        .assert_forbidden();
    app.delete(format!("/fornecedores/{}", supplier.id))
        .acting_as(&caixa)
        .await
        .assert_forbidden();

    // Operador de Caixa on Clientes:
    // 1) Can create customer with credit_limit_cents = 0 (or omitted)
    app.post("/clientes")
        .acting_as(&caixa)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente Balcão",
            "phone": "(19) 98888-0000"
        }))
        .await
        .assert_redirect_to("/clientes");

    let created_by_caixa = Customer::first_where(Customer::name.eq("Cliente Balcão"))
        .await?
        .expect("created by caixa");
    assert_eq!(created_by_caixa.credit_limit_cents, 0);

    // 2) Blocked (403) if creating customer with credit_limit_cents > 0
    app.post("/clientes")
        .acting_as(&caixa)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente Limite Indevido",
            "credit_limit_cents": 10_000
        }))
        .await
        .assert_forbidden();

    // 3) Can edit customer basic info without changing credit_limit_cents
    app.put(format!("/clientes/{}", customer.id))
        .acting_as(&caixa)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente RBAC Atualizado",
            "document": "99988877766",
            "phone": "(19) 97777-1111"
        }))
        .await
        .assert_redirect_to("/clientes");
    assert_eq!(Customer::find_or_fail(customer.id).await?.credit_limit_cents, 30_000);

    // 4) Blocked (403) if attempting to alter credit_limit_cents
    app.put(format!("/clientes/{}", customer.id))
        .acting_as(&caixa)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente RBAC Atualizado",
            "document": "99988877766",
            "credit_limit_cents": 99_900
        }))
        .await
        .assert_forbidden();
    assert_eq!(Customer::find_or_fail(customer.id).await?.credit_limit_cents, 30_000);

    // 5) Blocked (403) if attempting to inactivate or delete customer
    app.put(format!("/clientes/{}", customer.id))
        .acting_as(&caixa)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente RBAC Atualizado",
            "document": "99988877766",
            "active": false
        }))
        .await
        .assert_forbidden();
    app.delete(format!("/clientes/{}", customer.id))
        .acting_as(&caixa)
        .await
        .assert_forbidden();

    // --- Estoquista ---
    // Blocked on all customer routes
    app.get("/clientes").acting_as(&estoquista).await.assert_forbidden();
    app.post("/clientes")
        .acting_as(&estoquista)
        .json(json!({ "person_type": "PF", "name": "Bloqueado" }))
        .await
        .assert_forbidden();
    app.put(format!("/clientes/{}", customer.id))
        .acting_as(&estoquista)
        .json(json!({ "person_type": "PF", "name": "Bloqueado" }))
        .await
        .assert_forbidden();
    app.delete(format!("/clientes/{}", customer.id))
        .acting_as(&estoquista)
        .await
        .assert_forbidden();

    // Allowed on inventory movements & suppliers
    app.post("/estoque/movimentacoes")
        .acting_as(&estoquista)
        .json(json!({
            "product_id": product.id,
            "movement_type": "entrada",
            "quantity_milli": 1000,
            "reason": "Entrada pelo estoquista"
        }))
        .await
        .assert_redirect_to("/estoque");

    // --- Gerente & Admin ---
    // Gerente can update customer credit_limit_cents
    app.put(format!("/clientes/{}", customer.id))
        .acting_as(&gerente)
        .json(json!({
            "person_type": "PF",
            "name": "Cliente RBAC Gerente",
            "document": "99988877766",
            "credit_limit_cents": 75_000,
            "active": true
        }))
        .await
        .assert_redirect_to("/clientes");
    assert_eq!(Customer::find_or_fail(customer.id).await?.credit_limit_cents, 75_000);

    // Admin can delete customer
    app.delete(format!("/clientes/{}", created_by_caixa.id))
        .acting_as(&admin)
        .await
        .assert_redirect_to("/clientes");
    assert!(Customer::find(created_by_caixa.id).await?.is_none());

    Ok(())
}
