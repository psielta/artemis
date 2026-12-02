use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::civil::Date;
use serde::Serialize;

use crate::domain::money::{BPS_SCALE, margin_bps};

#[laravel::query]
#[derive(Serialize)]
pub struct DreFilters {
    pub from: Option<Date>,
    pub to: Option<Date>,
}

#[derive(db::FromRow, Serialize)]
struct DreCategoryBreakdown {
    category_id: i64,
    code: String,
    name: String,
    entries_count: i64,
    total_cents: i64,
}

#[derive(Serialize)]
struct DreStatement {
    gross_revenue_cents: i64,
    discounts_cents: i64,
    cancellations_cents: i64,
    net_revenue_cents: i64,
    cmv_cents: i64,
    gross_profit_cents: i64,
    gross_margin_bps: i64,
    other_revenues_cents: i64,
    operating_expenses_cents: i64,
    net_result_cents: i64,
    net_margin_bps: i64,
    excluded_cmv_purchases_cents: i64,
    completed_sales_count: i64,
    cancelled_sales_count: i64,
    other_revenues_by_category: Vec<DreCategoryBreakdown>,
    operating_expenses_by_category: Vec<DreCategoryBreakdown>,
}

pub async fn index(Query(filters): Query<DreFilters>) -> laravel::Result<Page> {
    let now = laravel::now();
    let today = now.date();
    let default_from = now.first_of_month()?.date();
    let default_to = now.last_of_month()?.date();

    let from = filters.from.unwrap_or(default_from);
    let to = filters.to.unwrap_or(default_to);
    let (from, to) = if from <= to { (from, to) } else { (to, from) };

    let start_ts = from.at(0, 0, 0, 0).in_tz("UTC")?.timestamp();
    let end_ts = to.plus(1.day()).at(0, 0, 0, 0).in_tz("UTC")?.timestamp();

    let sales_totals = db::query!(
        "SELECT
            COALESCE(SUM(subtotal_cents), 0) AS gross_revenue_cents,
            COALESCE(SUM(discount_cents), 0) AS discounts_cents,
            COALESCE(SUM(CASE WHEN status = 'cancelled' THEN total_cents ELSE 0 END), 0) AS cancellations_cents,
            COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_sales_count,
            COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled_sales_count
         FROM sales
         WHERE sold_at >= {start_ts}
           AND sold_at < {end_ts}"
    )
    .select_one()
    .await?;

    let gross_revenue_cents = sales_totals
        .as_ref()
        .map(|r| r.try_get::<i64>("gross_revenue_cents"))
        .transpose()?
        .unwrap_or(0);
    let discounts_cents = sales_totals
        .as_ref()
        .map(|r| r.try_get::<i64>("discounts_cents"))
        .transpose()?
        .unwrap_or(0);
    let cancellations_cents = sales_totals
        .as_ref()
        .map(|r| r.try_get::<i64>("cancellations_cents"))
        .transpose()?
        .unwrap_or(0);
    let completed_sales_count = sales_totals
        .as_ref()
        .map(|r| r.try_get::<i64>("completed_sales_count"))
        .transpose()?
        .unwrap_or(0);
    let cancelled_sales_count = sales_totals
        .as_ref()
        .map(|r| r.try_get::<i64>("cancelled_sales_count"))
        .transpose()?
        .unwrap_or(0);

    let net_revenue_cents = gross_revenue_cents - discounts_cents - cancellations_cents;

    let cmv_cents = db::query!(
        "SELECT COALESCE(SUM(si.line_cost_cents), 0)
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.sold_at >= {start_ts}
           AND s.sold_at < {end_ts}
           AND s.status = 'completed'"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    let gross_profit_cents = net_revenue_cents - cmv_cents;
    let gross_margin_bps = margin_bps(cmv_cents, net_revenue_cents);

    let other_revenues_by_category = db::query!(
        "SELECT
            fc.id AS category_id,
            fc.code AS code,
            fc.name AS name,
            COUNT(fe.id) AS entries_count,
            COALESCE(SUM(fe.amount_cents), 0) AS total_cents
         FROM financial_entries fe
         INNER JOIN financial_categories fc ON fc.id = fe.category_id
         WHERE fe.status != 'cancelled'
           AND fc.dre_group = 'outras_receitas'
           AND fe.competence_date >= {from}
           AND fe.competence_date <= {to}
         GROUP BY fc.id, fc.code, fc.name
         ORDER BY total_cents DESC, fc.name ASC"
    )
    .select_as::<DreCategoryBreakdown>()
    .await?;

    let other_revenues_cents: i64 = other_revenues_by_category.iter().map(|row| row.total_cents).sum();

    let operating_expenses_by_category = db::query!(
        "SELECT
            fc.id AS category_id,
            fc.code AS code,
            fc.name AS name,
            COUNT(fe.id) AS entries_count,
            COALESCE(SUM(fe.amount_cents), 0) AS total_cents
         FROM financial_entries fe
         INNER JOIN financial_categories fc ON fc.id = fe.category_id
         WHERE fe.entry_type = 'payable'
           AND fe.status != 'cancelled'
           AND fc.dre_group = 'despesa_operacional'
           AND fe.competence_date >= {from}
           AND fe.competence_date <= {to}
         GROUP BY fc.id, fc.code, fc.name
         ORDER BY total_cents DESC, fc.name ASC"
    )
    .select_as::<DreCategoryBreakdown>()
    .await?;

    let operating_expenses_cents: i64 = operating_expenses_by_category.iter().map(|row| row.total_cents).sum();

    let excluded_cmv_purchases_cents = db::query!(
        "SELECT COALESCE(SUM(fe.amount_cents), 0)
         FROM financial_entries fe
         INNER JOIN financial_categories fc ON fc.id = fe.category_id
         WHERE fe.entry_type = 'payable'
           AND fe.status != 'cancelled'
           AND fc.dre_group = 'cmv_estoque'
           AND fe.competence_date >= {from}
           AND fe.competence_date <= {to}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    let net_result_cents = gross_profit_cents + other_revenues_cents - operating_expenses_cents;
    let net_margin_bps = if net_revenue_cents > 0 {
        ((net_result_cents as i128 * BPS_SCALE as i128) / net_revenue_cents as i128) as i64
    } else {
        0
    };

    let dre = DreStatement {
        gross_revenue_cents,
        discounts_cents,
        cancellations_cents,
        net_revenue_cents,
        cmv_cents,
        gross_profit_cents,
        gross_margin_bps,
        other_revenues_cents,
        operating_expenses_cents,
        net_result_cents,
        net_margin_bps,
        excluded_cmv_purchases_cents,
        completed_sales_count,
        cancelled_sales_count,
        other_revenues_by_category,
        operating_expenses_by_category,
    };

    Ok(inertia::render(
        "Finance/Dre/Index",
        props! {
            dre,
            from,
            to,
            today,
        },
    ))
}
