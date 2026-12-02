use std::collections::BTreeMap;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};
use serde::Serialize;

use crate::models::FinancialEntryType;

#[laravel::query]
#[derive(Serialize)]
pub struct CashFlowFilters {
    pub from: Option<Date>,
    pub to: Option<Date>,
}

#[derive(db::FromRow)]
struct RealizedEntryRow {
    entry_type: FinancialEntryType,
    paid_cents: i64,
    paid_at: Timestamp,
}

#[derive(db::FromRow)]
struct ProjectedEntryRow {
    entry_type: FinancialEntryType,
    amount_cents: i64,
    due_date: Date,
}

#[derive(Default)]
struct DayAccumulator {
    realized_in_cents: i64,
    realized_out_cents: i64,
    projected_in_cents: i64,
    projected_out_cents: i64,
}

#[derive(Serialize)]
struct CashFlowDay {
    date: Date,
    realized_in_cents: i64,
    realized_out_cents: i64,
    realized_net_cents: i64,
    cumulative_realized_cents: i64,
    projected_in_cents: i64,
    projected_out_cents: i64,
    projected_net_cents: i64,
    cumulative_projected_cents: i64,
    has_activity: bool,
}

#[derive(Serialize)]
struct CashFlowSummary {
    opening_balance_cents: i64,
    realized_in_cents: i64,
    realized_out_cents: i64,
    realized_net_cents: i64,
    closing_realized_balance_cents: i64,
    projected_in_cents: i64,
    projected_out_cents: i64,
    projected_net_cents: i64,
    closing_projected_balance_cents: i64,
}

pub async fn index(Query(filters): Query<CashFlowFilters>) -> laravel::Result<Page> {
    let today = laravel::time::today();
    let from = filters.from.unwrap_or_else(|| today.minus(30.days()));
    let to = filters.to.unwrap_or_else(|| today.plus(15.days()));
    let (from, to) = if from <= to { (from, to) } else { (to, from) };

    let start_ts = from.at(0, 0, 0, 0).in_tz("UTC")?.timestamp();
    let end_ts = to.plus(1.day()).at(0, 0, 0, 0).in_tz("UTC")?.timestamp();

    let opening_balance_cents = db::query!(
        "SELECT COALESCE(SUM(
            CASE
                WHEN entry_type = 'receivable' THEN paid_cents
                ELSE -paid_cents
            END
         ), 0)
         FROM financial_entries
         WHERE status = 'paid'
           AND paid_at IS NOT NULL
           AND paid_at < {start_ts}"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    let realized_rows = db::query!(
        "SELECT entry_type, paid_cents, paid_at
         FROM financial_entries
         WHERE status = 'paid'
           AND paid_at IS NOT NULL
           AND paid_at >= {start_ts}
           AND paid_at < {end_ts}
         ORDER BY paid_at ASC"
    )
    .select_as::<RealizedEntryRow>()
    .await?;

    let projected_rows = db::query!(
        "SELECT entry_type, amount_cents, due_date
         FROM financial_entries
         WHERE status = 'pending'
           AND due_date >= {from}
           AND due_date <= {to}
         ORDER BY due_date ASC"
    )
    .select_as::<ProjectedEntryRow>()
    .await?;

    let mut by_day: BTreeMap<Date, DayAccumulator> = BTreeMap::new();

    let span_days = from.diff_in_days(&to);
    if (0..=93).contains(&span_days) {
        let mut cursor = from;
        while cursor <= to {
            by_day.entry(cursor).or_default();
            cursor = cursor.plus(1.day());
        }
    }

    for row in realized_rows {
        let day = row.paid_at.in_tz("UTC")?.date();
        let entry = by_day.entry(day).or_default();
        match row.entry_type {
            FinancialEntryType::Receivable => entry.realized_in_cents += row.paid_cents,
            FinancialEntryType::Payable => entry.realized_out_cents += row.paid_cents,
        }
    }

    for row in projected_rows {
        let entry = by_day.entry(row.due_date).or_default();
        match row.entry_type {
            FinancialEntryType::Receivable => entry.projected_in_cents += row.amount_cents,
            FinancialEntryType::Payable => entry.projected_out_cents += row.amount_cents,
        }
    }

    let mut cumulative_realized = opening_balance_cents;
    let mut cumulative_projected = opening_balance_cents;

    let mut total_realized_in = 0_i64;
    let mut total_realized_out = 0_i64;
    let mut total_projected_in = 0_i64;
    let mut total_projected_out = 0_i64;

    let mut days = Vec::with_capacity(by_day.len());

    for (date, acc) in by_day {
        let realized_net = acc.realized_in_cents - acc.realized_out_cents;
        let projected_net = acc.projected_in_cents - acc.projected_out_cents;

        cumulative_realized += realized_net;
        cumulative_projected += realized_net + projected_net;

        total_realized_in += acc.realized_in_cents;
        total_realized_out += acc.realized_out_cents;
        total_projected_in += acc.projected_in_cents;
        total_projected_out += acc.projected_out_cents;

        let has_activity = acc.realized_in_cents > 0
            || acc.realized_out_cents > 0
            || acc.projected_in_cents > 0
            || acc.projected_out_cents > 0;

        days.push(CashFlowDay {
            date,
            realized_in_cents: acc.realized_in_cents,
            realized_out_cents: acc.realized_out_cents,
            realized_net_cents: realized_net,
            cumulative_realized_cents: cumulative_realized,
            projected_in_cents: acc.projected_in_cents,
            projected_out_cents: acc.projected_out_cents,
            projected_net_cents: projected_net,
            cumulative_projected_cents: cumulative_projected,
            has_activity,
        });
    }

    let realized_net_cents = total_realized_in - total_realized_out;
    let projected_net_cents = total_projected_in - total_projected_out;

    let summary = CashFlowSummary {
        opening_balance_cents,
        realized_in_cents: total_realized_in,
        realized_out_cents: total_realized_out,
        realized_net_cents,
        closing_realized_balance_cents: opening_balance_cents + realized_net_cents,
        projected_in_cents: total_projected_in,
        projected_out_cents: total_projected_out,
        projected_net_cents,
        closing_projected_balance_cents: opening_balance_cents + realized_net_cents + projected_net_cents,
    };

    Ok(inertia::render(
        "Finance/CashFlow/Index",
        props! {
            summary,
            days,
            from,
            to,
            today,
        },
    ))
}
