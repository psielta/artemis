use std::collections::HashMap;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};
use serde::Serialize;

use crate::domain::money::{BPS_SCALE, margin_bps};
use crate::domain::settings::current_company_settings;
use crate::models::{PaymentMethod, PurchaseStatus, Role, SaleStatus, StockMovementType, User};

const POS_METHODS: [PaymentMethod; 5] = [
    PaymentMethod::Dinheiro,
    PaymentMethod::Pix,
    PaymentMethod::CartaoDebito,
    PaymentMethod::CartaoCredito,
    PaymentMethod::Crediario,
];

#[derive(Serialize)]
struct StockAlertsSummary {
    total_active_products: i64,
    low_stock_count: i64,
    out_of_stock_count: i64,
    items: Vec<LowStockProduct>,
}

#[derive(Serialize, db::FromRow)]
struct LowStockProduct {
    id: i64,
    sku: String,
    name: String,
    unit: String,
    category_name: Option<String>,
    stock_milli: i64,
    min_stock_milli: i64,
    sale_price_cents: i64,
}

#[derive(Serialize)]
struct ExecutiveDashboard {
    kpis: ExecutiveKpis,
    revenue_last_14_days: Vec<DailyRevenuePoint>,
    payment_distribution: Vec<PaymentDistributionRow>,
    top_products: Vec<TopProductRow>,
    upcoming_payables: Vec<DashboardFinancialItem>,
    upcoming_receivables: Vec<DashboardFinancialItem>,
    open_sessions: Vec<OpenSessionSummary>,
}

#[derive(Serialize)]
struct ExecutiveKpis {
    sales_today_cents: i64,
    sales_today_count: i64,
    revenue_month_cents: i64,
    sales_month_count: i64,
    average_ticket_month_cents: i64,
    cmv_month_cents: i64,
    gross_profit_month_cents: i64,
    gross_margin_bps: i64,
    payable_due_7d_cents: i64,
    payable_due_7d_count: i64,
    payable_overdue_cents: i64,
    payable_overdue_count: i64,
    receivable_due_7d_cents: i64,
    receivable_due_7d_count: i64,
    receivable_overdue_cents: i64,
    receivable_overdue_count: i64,
    open_sessions_count: i64,
    pending_purchases_count: i64,
}

#[derive(Serialize)]
struct DailyRevenuePoint {
    date: String,
    label: String,
    revenue_cents: i64,
    sales_count: i64,
}

#[derive(Serialize)]
struct PaymentDistributionRow {
    method: PaymentMethod,
    total_cents: i64,
    sales_count: i64,
    share_bps: i64,
}

#[derive(Serialize)]
struct TopProductRow {
    product_id: i64,
    sku: String,
    name: String,
    unit: String,
    quantity_milli: i64,
    revenue_cents: i64,
    cost_cents: i64,
    profit_cents: i64,
    margin_bps: i64,
}

#[derive(Serialize)]
struct DashboardFinancialItem {
    id: i64,
    description: String,
    category_name: String,
    counterparty: Option<String>,
    amount_cents: i64,
    due_date: Date,
    is_overdue: bool,
}

#[derive(Serialize, db::FromRow)]
struct OpenSessionSummary {
    id: i64,
    register_code: String,
    register_name: String,
    operator_name: String,
    opened_at: Timestamp,
    opening_balance_cents: i64,
    sales_count: i64,
    sales_total_cents: i64,
}

#[derive(Serialize)]
struct PosDashboard {
    my_sales_today_cents: i64,
    my_sales_today_count: i64,
    my_average_ticket_today_cents: i64,
    open_sessions_count: i64,
    active_session: Option<OperatorActiveSession>,
    my_payment_distribution: Vec<PaymentDistributionRow>,
    recent_sales: Vec<OperatorRecentSale>,
}

#[derive(Serialize)]
struct OperatorActiveSession {
    id: i64,
    register_code: String,
    register_name: String,
    opened_at: Timestamp,
    opening_balance_cents: i64,
    sales_count: i64,
    sales_total_cents: i64,
    suprimento_cents: i64,
    sangria_cents: i64,
    expected_cash_cents: i64,
}

#[derive(Serialize, db::FromRow)]
struct OperatorRecentSale {
    id: i64,
    code: String,
    total_cents: i64,
    status: SaleStatus,
    sold_at: Timestamp,
    customer_name: Option<String>,
}

#[derive(Serialize)]
struct StockDashboard {
    pending_purchases_count: i64,
    pending_purchases_total_cents: i64,
    movements_last_7_days_count: i64,
    pending_purchases: Vec<PendingPurchaseRow>,
    recent_movements: Vec<RecentMovementRow>,
}

#[derive(Serialize, db::FromRow)]
struct PendingPurchaseRow {
    id: i64,
    code: String,
    supplier_name: String,
    status: PurchaseStatus,
    issue_date: Date,
    due_date: Date,
    total_cents: i64,
}

#[derive(Serialize, db::FromRow)]
struct RecentMovementRow {
    id: i64,
    product_name: String,
    product_sku: String,
    unit: String,
    movement_type: StockMovementType,
    quantity_delta_milli: i64,
    balance_after_milli: i64,
    user_name: String,
    reason: String,
    created_at: Timestamp,
}

#[derive(db::FromRow)]
struct AggregateTotalsRow {
    total_cents: i64,
    cost_cents: i64,
    count: i64,
}

#[derive(db::FromRow)]
struct FinancialBucketRow {
    total_cents: i64,
    count: i64,
}

#[derive(db::FromRow)]
struct SaleTimestampAmountRow {
    sold_at: Timestamp,
    total_cents: i64,
}

#[derive(db::FromRow)]
struct PaymentRawRow {
    method: PaymentMethod,
    total_cents: i64,
    sales_count: i64,
}

#[derive(db::FromRow)]
struct TopProductRawRow {
    product_id: i64,
    sku: String,
    name: String,
    unit: String,
    quantity_milli: i64,
    revenue_cents: i64,
    cost_cents: i64,
}

#[derive(db::FromRow)]
struct FinancialItemRawRow {
    id: i64,
    description: String,
    category_name: String,
    counterparty: Option<String>,
    amount_cents: i64,
    due_date: Date,
}

#[derive(db::FromRow)]
struct ActiveSessionRawRow {
    id: i64,
    register_code: String,
    register_name: String,
    opened_at: Timestamp,
    opening_balance_cents: i64,
}

#[laravel::auth::page(home)]
pub async fn index(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    let settings = current_company_settings().await?;
    let tz = settings.timezone;
    let now = laravel::now();
    let local_now = now.in_tz(&tz).unwrap_or_else(|_| now.clone());
    let today = local_now.date();
    let today_start = local_now.start_of_day()?.timestamp();
    let today_end = local_now.end_of_day()?.timestamp();
    let month_start = local_now.first_of_month()?.start_of_day()?.timestamp();
    let fourteen_days_start = local_now.minus(13.days()).start_of_day()?.timestamp();
    let thirty_days_start = local_now.minus(29.days()).start_of_day()?.timestamp();
    let seven_days_ago = local_now.minus(6.days()).start_of_day()?.timestamp();

    let stock_alerts = load_stock_alerts().await?;

    let (view_mode, executive, pos, stock) = match user.role {
        Role::Admin | Role::Gerente => {
            let data = load_executive_dashboard(
                &tz,
                today,
                today_start,
                today_end,
                month_start,
                fourteen_days_start,
                thirty_days_start,
            )
            .await?;
            ("executive", Some(data), None, None)
        }
        Role::OperadorCaixa => {
            let data = load_pos_dashboard(user.id, today_start, today_end).await?;
            ("pos", None, Some(data), None)
        }
        Role::Estoquista => {
            let data = load_stock_dashboard(seven_days_ago).await?;
            ("stock", None, None, Some(data))
        }
    };

    let generated_at = now.timestamp();

    Ok(inertia::render(
        "Dashboard/Index",
        props! {
            view_mode,
            generated_at,
            stock_alerts,
            executive,
            pos,
            stock,
        },
    ))
}

async fn load_stock_alerts() -> laravel::Result<StockAlertsSummary> {
    let total_active_products = db::query!("SELECT COUNT(*) FROM products WHERE active = true")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

    let out_of_stock_count = db::query!("SELECT COUNT(*) FROM products WHERE active = true AND stock_milli <= 0")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

    let low_stock_count = db::query!(
        "SELECT COUNT(*) FROM products
         WHERE active = true AND stock_milli > 0 AND stock_milli <= min_stock_milli"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    let items = db::query!(
        "SELECT p.id, p.sku, p.name, p.unit, c.name AS category_name,
                p.stock_milli, p.min_stock_milli, p.sale_price_cents
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.active = true AND p.stock_milli <= p.min_stock_milli
         ORDER BY p.stock_milli ASC, p.name ASC
         LIMIT 12"
    )
    .select_as::<LowStockProduct>()
    .await?;

    Ok(StockAlertsSummary {
        total_active_products,
        low_stock_count,
        out_of_stock_count,
        items,
    })
}

async fn load_executive_dashboard(
    tz: &str,
    today: Date,
    today_start: Timestamp,
    today_end: Timestamp,
    month_start: Timestamp,
    fourteen_days_start: Timestamp,
    thirty_days_start: Timestamp,
) -> laravel::Result<ExecutiveDashboard> {
    let today_sales = db::query!(
        "SELECT COALESCE(SUM(total_cents), 0) AS total_cents,
                COALESCE(SUM(total_cost_cents), 0) AS cost_cents,
                COUNT(*) AS count
         FROM sales
         WHERE status = 'completed' AND sold_at >= {today_start} AND sold_at <= {today_end}"
    )
    .select_one_as::<AggregateTotalsRow>()
    .await?
    .unwrap_or(AggregateTotalsRow {
        total_cents: 0,
        cost_cents: 0,
        count: 0,
    });

    let month_sales = db::query!(
        "SELECT COALESCE(SUM(total_cents), 0) AS total_cents,
                COALESCE(SUM(total_cost_cents), 0) AS cost_cents,
                COUNT(*) AS count
         FROM sales
         WHERE status = 'completed' AND sold_at >= {month_start} AND sold_at <= {today_end}"
    )
    .select_one_as::<AggregateTotalsRow>()
    .await?
    .unwrap_or(AggregateTotalsRow {
        total_cents: 0,
        cost_cents: 0,
        count: 0,
    });

    let average_ticket_month_cents = if month_sales.count > 0 {
        ((month_sales.total_cents as i128 + (month_sales.count as i128 / 2)) / month_sales.count as i128) as i64
    } else {
        0
    };

    let gross_profit_month_cents = month_sales.total_cents - month_sales.cost_cents;
    let gross_margin_bps = margin_bps(month_sales.cost_cents, month_sales.total_cents);

    let in_7_days = today.plus(7.days());

    let payable_overdue = query_financial_bucket("payable", true, today, in_7_days).await?;
    let payable_due_7d = query_financial_bucket("payable", false, today, in_7_days).await?;
    let receivable_overdue = query_financial_bucket("receivable", true, today, in_7_days).await?;
    let receivable_due_7d = query_financial_bucket("receivable", false, today, in_7_days).await?;

    let open_sessions = db::query!(
        "SELECT cs.id, cr.code AS register_code, cr.name AS register_name,
                u.name AS operator_name, cs.opened_at, cs.opening_balance_cents,
                COALESCE((SELECT COUNT(*) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'completed'), 0) AS sales_count,
                COALESCE((SELECT SUM(s.total_cents) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'completed'), 0) AS sales_total_cents
         FROM cash_sessions cs
         INNER JOIN cash_registers cr ON cr.id = cs.cash_register_id
         INNER JOIN users u ON u.id = cs.user_id
         WHERE cs.status = 'open'
         ORDER BY cs.opened_at ASC"
    )
    .select_as::<OpenSessionSummary>()
    .await?;

    let pending_purchases_count =
        db::query!("SELECT COUNT(*) FROM purchase_orders WHERE status IN ('draft', 'ordered')")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);

    let revenue_last_14_days = load_revenue_last_14_days(tz, today, fourteen_days_start, today_end).await?;

    let raw_payments = db::query!(
        "SELECT sp.method,
                COALESCE(SUM(sp.net_amount_cents), 0) AS total_cents,
                COUNT(DISTINCT sp.sale_id) AS sales_count
         FROM sale_payments sp
         INNER JOIN sales s ON s.id = sp.sale_id
         WHERE s.status = 'completed' AND s.sold_at >= {fourteen_days_start} AND s.sold_at <= {today_end}
         GROUP BY sp.method"
    )
    .select_as::<PaymentRawRow>()
    .await?;

    let payment_distribution = build_payment_distribution(&raw_payments);

    let top_raw = db::query!(
        "SELECT si.product_id, si.product_sku AS sku, si.product_name AS name, si.unit,
                COALESCE(SUM(si.quantity_milli), 0) AS quantity_milli,
                COALESCE(SUM(si.line_total_cents), 0) AS revenue_cents,
                COALESCE(SUM(si.line_cost_cents), 0) AS cost_cents
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed' AND s.sold_at >= {thirty_days_start} AND s.sold_at <= {today_end}
         GROUP BY si.product_id, si.product_sku, si.product_name, si.unit
         ORDER BY revenue_cents DESC, quantity_milli DESC
         LIMIT 10"
    )
    .select_as::<TopProductRawRow>()
    .await?;

    let top_products = top_raw
        .into_iter()
        .map(|row| {
            let profit_cents = row.revenue_cents - row.cost_cents;
            let margin = margin_bps(row.cost_cents, row.revenue_cents);
            TopProductRow {
                product_id: row.product_id,
                sku: row.sku,
                name: row.name,
                unit: row.unit,
                quantity_milli: row.quantity_milli,
                revenue_cents: row.revenue_cents,
                cost_cents: row.cost_cents,
                profit_cents,
                margin_bps: margin,
            }
        })
        .collect();

    let upcoming_payables = load_upcoming_financial_items("payable", today, in_7_days).await?;
    let upcoming_receivables = load_upcoming_financial_items("receivable", today, in_7_days).await?;

    let kpis = ExecutiveKpis {
        sales_today_cents: today_sales.total_cents,
        sales_today_count: today_sales.count,
        revenue_month_cents: month_sales.total_cents,
        sales_month_count: month_sales.count,
        average_ticket_month_cents,
        cmv_month_cents: month_sales.cost_cents,
        gross_profit_month_cents,
        gross_margin_bps,
        payable_due_7d_cents: payable_due_7d.total_cents,
        payable_due_7d_count: payable_due_7d.count,
        payable_overdue_cents: payable_overdue.total_cents,
        payable_overdue_count: payable_overdue.count,
        receivable_due_7d_cents: receivable_due_7d.total_cents,
        receivable_due_7d_count: receivable_due_7d.count,
        receivable_overdue_cents: receivable_overdue.total_cents,
        receivable_overdue_count: receivable_overdue.count,
        open_sessions_count: open_sessions.len() as i64,
        pending_purchases_count,
    };

    Ok(ExecutiveDashboard {
        kpis,
        revenue_last_14_days,
        payment_distribution,
        top_products,
        upcoming_payables,
        upcoming_receivables,
        open_sessions,
    })
}

async fn load_pos_dashboard(
    user_id: i64,
    today_start: Timestamp,
    today_end: Timestamp,
) -> laravel::Result<PosDashboard> {
    let my_today = db::query!(
        "SELECT COALESCE(SUM(total_cents), 0) AS total_cents,
                COALESCE(SUM(total_cost_cents), 0) AS cost_cents,
                COUNT(*) AS count
         FROM sales
         WHERE status = 'completed'
           AND user_id = {user_id}
           AND sold_at >= {today_start}
           AND sold_at <= {today_end}"
    )
    .select_one_as::<AggregateTotalsRow>()
    .await?
    .unwrap_or(AggregateTotalsRow {
        total_cents: 0,
        cost_cents: 0,
        count: 0,
    });

    let my_average_ticket_today_cents = if my_today.count > 0 {
        ((my_today.total_cents as i128 + (my_today.count as i128 / 2)) / my_today.count as i128) as i64
    } else {
        0
    };

    let open_sessions_count = db::query!("SELECT COUNT(*) FROM cash_sessions WHERE status = 'open'")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

    let active_raw = db::query!(
        "SELECT cs.id, cr.code AS register_code, cr.name AS register_name,
                cs.opened_at, cs.opening_balance_cents
         FROM cash_sessions cs
         INNER JOIN cash_registers cr ON cr.id = cs.cash_register_id
         WHERE cs.user_id = {user_id} AND cs.status = 'open'
         ORDER BY cs.opened_at DESC
         LIMIT 1"
    )
    .select_one_as::<ActiveSessionRawRow>()
    .await?;

    let active_session = if let Some(s) = active_raw {
        let session_id = s.id;
        let session_sales = db::query!(
            "SELECT COALESCE(SUM(total_cents), 0) AS total_cents,
                    COALESCE(SUM(total_cost_cents), 0) AS cost_cents,
                    COUNT(*) AS count
             FROM sales
             WHERE cash_session_id = {session_id} AND status = 'completed'"
        )
        .select_one_as::<AggregateTotalsRow>()
        .await?
        .unwrap_or(AggregateTotalsRow {
            total_cents: 0,
            cost_cents: 0,
            count: 0,
        });

        let cash_sales_net = db::query!(
            "SELECT COALESCE(SUM(sp.net_amount_cents), 0)
             FROM sale_payments sp
             INNER JOIN sales s ON s.id = sp.sale_id
             WHERE s.cash_session_id = {session_id}
               AND s.status = 'completed'
               AND sp.method = 'dinheiro'"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

        let suprimento_cents = db::query!(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE cash_session_id = {session_id} AND movement_type = 'suprimento'"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

        let sangria_cents = db::query!(
            "SELECT COALESCE(SUM(amount_cents), 0)
             FROM cash_movements
             WHERE cash_session_id = {session_id} AND movement_type = 'sangria'"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

        let expected_cash_cents = s.opening_balance_cents + cash_sales_net + suprimento_cents - sangria_cents;

        Some(OperatorActiveSession {
            id: s.id,
            register_code: s.register_code,
            register_name: s.register_name,
            opened_at: s.opened_at,
            opening_balance_cents: s.opening_balance_cents,
            sales_count: session_sales.count,
            sales_total_cents: session_sales.total_cents,
            suprimento_cents,
            sangria_cents,
            expected_cash_cents,
        })
    } else {
        None
    };

    let raw_payments = db::query!(
        "SELECT sp.method,
                COALESCE(SUM(sp.net_amount_cents), 0) AS total_cents,
                COUNT(DISTINCT sp.sale_id) AS sales_count
         FROM sale_payments sp
         INNER JOIN sales s ON s.id = sp.sale_id
         WHERE s.status = 'completed'
           AND s.user_id = {user_id}
           AND s.sold_at >= {today_start}
           AND s.sold_at <= {today_end}
         GROUP BY sp.method"
    )
    .select_as::<PaymentRawRow>()
    .await?;

    let my_payment_distribution = build_payment_distribution(&raw_payments);

    let recent_sales = db::query!(
        "SELECT s.id, s.code, s.total_cents, s.status, s.sold_at, c.name AS customer_name
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.user_id = {user_id}
         ORDER BY s.sold_at DESC, s.id DESC
         LIMIT 8"
    )
    .select_as::<OperatorRecentSale>()
    .await?;

    Ok(PosDashboard {
        my_sales_today_cents: my_today.total_cents,
        my_sales_today_count: my_today.count,
        my_average_ticket_today_cents,
        open_sessions_count,
        active_session,
        my_payment_distribution,
        recent_sales,
    })
}

async fn load_stock_dashboard(seven_days_ago: Timestamp) -> laravel::Result<StockDashboard> {
    let pending = db::query!(
        "SELECT COALESCE(SUM(total_cents), 0) AS total_cents, COUNT(*) AS count
         FROM purchase_orders
         WHERE status IN ('draft', 'ordered')"
    )
    .select_one_as::<FinancialBucketRow>()
    .await?
    .unwrap_or(FinancialBucketRow {
        total_cents: 0,
        count: 0,
    });

    let movements_last_7_days_count =
        db::query!("SELECT COUNT(*) FROM stock_movements WHERE created_at >= {seven_days_ago}")
            .scalar::<i64>()
            .await?
            .unwrap_or(0);

    let pending_purchases = db::query!(
        "SELECT po.id, po.code, s.name AS supplier_name, po.status,
                po.issue_date, po.due_date, po.total_cents
         FROM purchase_orders po
         INNER JOIN suppliers s ON s.id = po.supplier_id
         WHERE po.status IN ('draft', 'ordered')
         ORDER BY po.due_date ASC, po.id DESC
         LIMIT 8"
    )
    .select_as::<PendingPurchaseRow>()
    .await?;

    let recent_movements = db::query!(
        "SELECT sm.id, p.name AS product_name, p.sku AS product_sku, p.unit,
                sm.movement_type, sm.quantity_delta_milli, sm.balance_after_milli,
                u.name AS user_name, sm.reason, sm.created_at
         FROM stock_movements sm
         INNER JOIN products p ON p.id = sm.product_id
         INNER JOIN users u ON u.id = sm.user_id
         ORDER BY sm.created_at DESC, sm.id DESC
         LIMIT 10"
    )
    .select_as::<RecentMovementRow>()
    .await?;

    Ok(StockDashboard {
        pending_purchases_count: pending.count,
        pending_purchases_total_cents: pending.total_cents,
        movements_last_7_days_count,
        pending_purchases,
        recent_movements,
    })
}

async fn query_financial_bucket(
    entry_type: &str,
    overdue: bool,
    today: Date,
    in_7_days: Date,
) -> laravel::Result<FinancialBucketRow> {
    let row = if overdue {
        db::query!(
            "SELECT COALESCE(SUM(amount_cents), 0) AS total_cents, COUNT(*) AS count
             FROM financial_entries
             WHERE entry_type = {entry_type}
               AND status = 'pending'
               AND due_date < {today}"
        )
        .select_one_as::<FinancialBucketRow>()
        .await?
    } else {
        db::query!(
            "SELECT COALESCE(SUM(amount_cents), 0) AS total_cents, COUNT(*) AS count
             FROM financial_entries
             WHERE entry_type = {entry_type}
               AND status = 'pending'
               AND due_date >= {today}
               AND due_date <= {in_7_days}"
        )
        .select_one_as::<FinancialBucketRow>()
        .await?
    };

    Ok(row.unwrap_or(FinancialBucketRow {
        total_cents: 0,
        count: 0,
    }))
}

async fn load_upcoming_financial_items(
    entry_type: &str,
    today: Date,
    in_7_days: Date,
) -> laravel::Result<Vec<DashboardFinancialItem>> {
    let rows = db::query!(
        "SELECT fe.id, fe.description, fc.name AS category_name,
                COALESCE(c.name, s.name) AS counterparty,
                fe.amount_cents, fe.due_date
         FROM financial_entries fe
         INNER JOIN financial_categories fc ON fc.id = fe.category_id
         LEFT JOIN customers c ON c.id = fe.customer_id
         LEFT JOIN suppliers s ON s.id = fe.supplier_id
         WHERE fe.entry_type = {entry_type}
           AND fe.status = 'pending'
           AND fe.due_date <= {in_7_days}
         ORDER BY fe.due_date ASC, fe.id ASC
         LIMIT 8"
    )
    .select_as::<FinancialItemRawRow>()
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| DashboardFinancialItem {
            id: r.id,
            description: r.description,
            category_name: r.category_name,
            counterparty: r.counterparty,
            amount_cents: r.amount_cents,
            is_overdue: r.due_date < today,
            due_date: r.due_date,
        })
        .collect())
}

async fn load_revenue_last_14_days(
    tz: &str,
    today: Date,
    from_ts: Timestamp,
    to_ts: Timestamp,
) -> laravel::Result<Vec<DailyRevenuePoint>> {
    let rows = db::query!(
        "SELECT sold_at, total_cents
         FROM sales
         WHERE status = 'completed' AND sold_at >= {from_ts} AND sold_at <= {to_ts}
         ORDER BY sold_at ASC"
    )
    .select_as::<SaleTimestampAmountRow>()
    .await?;

    let mut buckets: HashMap<Date, (i64, i64)> = HashMap::new();
    for row in rows {
        let local_date = row.sold_at.in_tz(tz).map(|z| z.date()).unwrap_or_else(|_| today);
        let entry = buckets.entry(local_date).or_insert((0, 0));
        entry.0 += row.total_cents;
        entry.1 += 1;
    }

    let mut series = Vec::with_capacity(14);
    for offset in (0..14).rev() {
        let day = if offset == 0 { today } else { today.minus(offset.days()) };
        let (revenue_cents, sales_count) = buckets.get(&day).copied().unwrap_or((0, 0));
        series.push(DailyRevenuePoint {
            date: day.format("%Y-%m-%d").to_string(),
            label: day.format("%d/%m").to_string(),
            revenue_cents,
            sales_count,
        });
    }

    Ok(series)
}

fn build_payment_distribution(raw: &[PaymentRawRow]) -> Vec<PaymentDistributionRow> {
    let grand_total: i64 = raw.iter().map(|r| r.total_cents).sum();
    let by_method: HashMap<PaymentMethod, (i64, i64)> =
        raw.iter().map(|r| (r.method, (r.total_cents, r.sales_count))).collect();

    POS_METHODS
        .iter()
        .map(|&method| {
            let (total_cents, sales_count) = by_method.get(&method).copied().unwrap_or((0, 0));
            let share_bps = if grand_total > 0 {
                (((total_cents as i128) * (BPS_SCALE as i128) + (grand_total as i128 / 2)) / (grand_total as i128))
                    as i64
            } else {
                0
            };
            PaymentDistributionRow {
                method,
                total_cents,
                sales_count,
                share_bps,
            }
        })
        .collect()
}
