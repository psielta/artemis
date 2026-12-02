use std::collections::BTreeMap;

use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::{ValidRequest, invalid};
use serde::Serialize;
use serde_json::json;

use crate::domain::codes;
use crate::domain::ledger::audit::{AuditCmd, record_audit};
use crate::domain::ledger::finance::{
    self, CreateEntryCmd, CreateInstallmentsCmd, SystemCategory, open_customer_receivables_cents,
    resolve_system_category,
};
use crate::domain::ledger::stock::{self, MoveStockCmd};
use crate::domain::money;
use crate::domain::settings::current_company_settings;
use crate::http::handlers::pos::errors::{PosError, payment_method_label_pt, wants_pure_json};
use crate::http::handlers::pos::receipt::{ReceiptPayload, build_receipt_payload};
use crate::models::{
    CashRegister, CashSession, CashSessionStatus, Customer, FinancialEntry, FinancialEntryStatus, FinancialEntryType,
    PaymentMethod, Product, Role, Sale, SaleItem, SalePayment, SalePolicy, SaleStatus, StockMovementType, User,
};

#[laravel::input]
#[validate(authenticated)]
pub struct StoreSaleInput {
    pub cash_session_id: Option<i64>,
    pub customer_id: Option<i64>,
    #[validate(min_value(0).message("O desconto geral não pode ser negativo."))]
    pub order_discount_cents: Option<i64>,
    #[validate(max_length(500))]
    pub notes: Option<String>,
    #[validate(
        required.message("Adicione ao menos um item ao carrinho."),
        min_items(1).message("Adicione ao menos um item ao carrinho."),
    )]
    pub items: Vec<SaleItemInput>,
    #[validate(
        required.message("Informe ao menos uma forma de pagamento."),
        min_items(1).message("Informe ao menos uma forma de pagamento."),
    )]
    pub payments: Vec<SalePaymentInput>,
}

#[laravel::input]
pub struct SaleItemInput {
    #[validate(min_value(1))]
    pub product_id: i64,
    #[validate(min_value(1).message("A quantidade deve ser maior que zero."))]
    pub quantity_milli: i64,
    #[validate(min_value(0).message("O desconto do item não pode ser negativo."))]
    pub discount_cents: Option<i64>,
}

#[laravel::input]
pub struct SalePaymentInput {
    pub method: PaymentMethod,
    #[validate(min_value(1).message("O valor do pagamento deve ser maior que zero."))]
    pub amount_cents: i64,
    #[validate(min_value(1), max_value(24))]
    pub installments: Option<i32>,
}

#[laravel::input]
#[validate(authorize(SalePolicy::cancel, route("sale")))]
pub struct CancelSaleInput {
    #[validate(
        required.message("Informe o motivo do cancelamento."),
        max_length(500).message("O motivo deve ter no máximo 500 caracteres."),
    )]
    pub cancel_reason: String,
}

#[laravel::query]
#[derive(Serialize)]
pub struct SalesFilters {
    #[validate(max_length(120))]
    pub q: Option<String>,
    #[validate(one_of("completed", "cancelled"))]
    pub status: Option<String>,
    pub from: Option<Date>,
    pub to: Option<Date>,
}

#[derive(Serialize)]
pub struct UpdatedProductStock {
    pub product_id: i64,
    pub stock_milli: i64,
}

#[derive(Serialize)]
pub struct FinalizeSaleResponse {
    pub sale: Sale,
    pub items: Vec<SaleItem>,
    pub payments: Vec<SalePayment>,
    pub receipt: ReceiptPayload,
    pub updated_stocks: Vec<UpdatedProductStock>,
}

#[derive(Serialize)]
pub struct SalesListSummary {
    pub total_count: i64,
    pub completed_count: i64,
    pub cancelled_count: i64,
    pub completed_total_cents: i64,
}

#[derive(Serialize)]
pub struct SaleCostSummary {
    pub total_cost_cents: i64,
    pub gross_profit_cents: i64,
    pub gross_margin_bps: i64,
}

struct PreparedItem {
    product_id: i64,
    product_sku: String,
    product_name: String,
    unit: String,
    quantity_milli: i64,
    unit_price_cents: i64,
    unit_cost_cents: i64,
    line_gross_cents: i64,
    discount_cents: i64,
    line_total_cents: i64,
    line_cost_cents: i64,
}

struct PreparedPayment {
    method: PaymentMethod,
    amount_cents: i64,
    change_cents: i64,
    net_amount_cents: i64,
    installments: i32,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<SalesFilters>,
) -> laravel::Result<Page> {
    let settings = current_company_settings().await?;
    let mut query = Sale::query().with((Sale::user, Sale::customer, Sale::payments));

    if !user.is_manager_or_above() {
        query = query.filter(Sale::user_id.eq(user.id));
    }

    if let Some(status_str) = filters.status.as_deref() {
        match status_str {
            "completed" => query = query.filter(Sale::status.eq(SaleStatus::Completed)),
            "cancelled" => query = query.filter(Sale::status.eq(SaleStatus::Cancelled)),
            _ => {}
        }
    }

    if let Some(term) = filters.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{term}%");
        query = query.filter(db::raw!(
            "(LOWER(sales.code) LIKE LOWER({pattern}) OR EXISTS (SELECT 1 FROM customers c WHERE c.id = sales.customer_id AND (LOWER(c.name) LIKE LOWER({pattern}) OR LOWER(COALESCE(c.document, '')) LIKE LOWER({pattern}))))"
        ));
    }

    if let Some(from_date) = filters.from
        && let Ok(zdt) = from_date.at(0, 0, 0, 0).in_tz(&settings.timezone)
    {
        query = query.filter(Sale::sold_at.ge(zdt.timestamp()));
    }

    if let Some(to_date) = filters.to
        && let Ok(zdt) = to_date.plus(1.day()).at(0, 0, 0, 0).in_tz(&settings.timezone)
    {
        query = query.filter(Sale::sold_at.lt(zdt.timestamp()));
    }

    let total_count = query.clone().count().await? as i64;
    let completed_query = query.clone().filter(Sale::status.eq(SaleStatus::Completed));
    let completed_count = completed_query.clone().count().await? as i64;
    let completed_total_cents = completed_query.sum::<i64>(Sale::total_cents).await?.unwrap_or(0);
    let cancelled_count = query
        .clone()
        .filter(Sale::status.eq(SaleStatus::Cancelled))
        .count()
        .await? as i64;

    let sales = query
        .order_by(Sale::sold_at.desc())
        .order_by(Sale::id.desc())
        .paginate(15)
        .await?
        .appends(&filters);

    let summary = SalesListSummary {
        total_count,
        completed_count,
        cancelled_count,
        completed_total_cents,
    };

    let can_see_all = user.is_manager_or_above();

    Ok(inertia::render(
        "Sales/Index",
        props! {
            sales,
            filters,
            summary,
            can_see_all,
        },
    ))
}

pub async fn show(Authenticated(user): Authenticated<User>, sale: Sale) -> laravel::Result<Page> {
    user.authorize(SalePolicy::view, &sale).await?;

    let sale = Sale::query()
        .with((Sale::user, Sale::customer, Sale::canceller))
        .find_or_fail(sale.id)
        .await?;

    let items = SaleItem::query()
        .filter(SaleItem::sale_id.eq(sale.id))
        .order_by(SaleItem::id.asc())
        .get()
        .await?;

    let payments = SalePayment::query()
        .filter(SalePayment::sale_id.eq(sale.id))
        .order_by(SalePayment::id.asc())
        .get()
        .await?;

    let session = CashSession::find(sale.cash_session_id).await?;
    let register = match session {
        Some(ref s) => CashRegister::find(s.cash_register_id).await?,
        None => None,
    };

    let can_cancel = sale.status == SaleStatus::Completed && user.can_cancel_sales();
    let can_view_margin = user.is_manager_or_above();

    let cost_summary = if can_view_margin {
        let gross_profit_cents = sale.total_cents - sale.total_cost_cents;
        let gross_margin_bps = money::margin_bps(sale.total_cost_cents, sale.total_cents);
        Some(SaleCostSummary {
            total_cost_cents: sale.total_cost_cents,
            gross_profit_cents,
            gross_margin_bps,
        })
    } else {
        None
    };

    let financial_entries: Vec<FinancialEntry> = if can_view_margin {
        FinancialEntry::query()
            .filter(FinancialEntry::sale_id.eq(sale.id))
            .with(FinancialEntry::category)
            .order_by(FinancialEntry::id.asc())
            .get()
            .await?
    } else {
        Vec::new()
    };

    Ok(inertia::render(
        "Sales/Show",
        props! {
            sale,
            items,
            payments,
            register,
            can_cancel,
            can_view_margin,
            cost_summary,
            financial_entries,
        },
    ))
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    input: ValidRequest<StoreSaleInput>,
) -> laravel::Result<Response> {
    user.authorize(SalePolicy::create, ()).await?;

    let ip = Some(input.request().ip().to_string());
    let (form, _) = input.into_parts();

    let (sale_id, updated_stocks) = db::transaction_with_attempts(3, async |_| {
        let session = resolve_open_session(&user, form.cash_session_id).await?;
        let settings = current_company_settings().await?;

        let mut prepared_items = Vec::with_capacity(form.items.len());
        let mut subtotal_128 = 0_i128;
        let mut item_discounts_128 = 0_i128;
        let mut total_cost_128 = 0_i128;

        for item_in in &form.items {
            let product = Product::find(item_in.product_id)
                .await?
                .ok_or(PosError::ProductNotFound(item_in.product_id))?;

            if !product.active {
                return Err(PosError::InactiveProduct(product.name).into());
            }

            money::validate_quantity_for_unit(product.unit, item_in.quantity_milli)?;

            let line_gross = money::line_gross_cents(item_in.quantity_milli, product.sale_price_cents)?;
            let line_cost = money::line_cost_cents(item_in.quantity_milli, product.cost_price_cents)?;
            let item_discount = item_in.discount_cents.unwrap_or(0);

            if item_discount < 0 || item_discount > line_gross {
                return Err(PosError::InvalidDiscount.into());
            }

            let line_total = line_gross - item_discount;

            subtotal_128 += i128::from(line_gross);
            item_discounts_128 += i128::from(item_discount);
            total_cost_128 += i128::from(line_cost);

            prepared_items.push(PreparedItem {
                product_id: product.id,
                product_sku: product.sku,
                product_name: product.name,
                unit: product.unit.as_str().to_string(),
                quantity_milli: item_in.quantity_milli,
                unit_price_cents: product.sale_price_cents,
                unit_cost_cents: product.cost_price_cents,
                line_gross_cents: line_gross,
                discount_cents: item_discount,
                line_total_cents: line_total,
                line_cost_cents: line_cost,
            });
        }

        let order_discount_cents = form.order_discount_cents.unwrap_or(0);
        if order_discount_cents < 0 {
            return Err(PosError::InvalidDiscount.into());
        }

        let total_discount_128 = item_discounts_128 + i128::from(order_discount_cents);
        if total_discount_128 > subtotal_128 {
            return Err(PosError::InvalidDiscount.into());
        }

        let total_128 = subtotal_128 - total_discount_128;
        if total_128 <= 0 {
            return Err(PosError::InvalidTotal.into());
        }

        let subtotal_cents = i64::try_from(subtotal_128).map_err(|_| PosError::Overflow)?;
        let discount_cents = i64::try_from(total_discount_128).map_err(|_| PosError::Overflow)?;
        let total_cents = i64::try_from(total_128).map_err(|_| PosError::Overflow)?;
        let total_cost_cents = i64::try_from(total_cost_128).map_err(|_| PosError::Overflow)?;

        if user.role == Role::OperadorCaixa
            && money::exceeds_discount_bps(discount_cents, subtotal_cents, settings.max_operator_discount_bps)
        {
            return Err(PosError::DiscountExceedsOperatorLimit.into());
        }

        let (prepared_payments, paid_cents, change_cents, crediario_net_cents) =
            prepare_payments(&form.payments, total_cents)?;

        let customer = match form.customer_id {
            Some(cid) => {
                let c = Customer::find(cid).await?.ok_or(PosError::CustomerNotFound)?;
                if !c.active {
                    return Err(PosError::InactiveCustomer.into());
                }
                Some(c)
            }
            None => None,
        };

        if crediario_net_cents > 0 {
            let Some(ref cust) = customer else {
                return Err(PosError::CrediarioRequiresCustomer.into());
            };
            let open_receivables = open_customer_receivables_cents(cust.id).await?;
            if i128::from(open_receivables) + i128::from(crediario_net_cents) > i128::from(cust.credit_limit_cents) {
                return Err(PosError::CreditLimitExceeded.into());
            }
        }

        let now_zdt = laravel::now();
        let sold_at = now_zdt.timestamp();
        let sale_date = now_zdt
            .in_tz(&settings.timezone)
            .map(|z| z.date())
            .unwrap_or_else(|_| laravel::time::today());

        let notes = form
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let sale = create!(Sale {
            code: codes::temp_code("VND"),
            cash_session_id: session.id,
            user_id: user.id,
            customer_id: customer.as_ref().map(|c| c.id),
            status: SaleStatus::Completed,
            subtotal_cents,
            order_discount_cents,
            discount_cents,
            total_cents,
            total_cost_cents,
            paid_cents,
            change_cents,
            notes,
            sold_at,
            cancelled_at: None::<laravel::time::Timestamp>,
            cancelled_by: None::<i64>,
            cancel_reason: None::<String>,
        })
        .await?;

        let code = codes::assign_sale_code(sale.id).await?;

        let mut stock_by_product: BTreeMap<i64, (i64, i64)> = BTreeMap::new();
        for item in &prepared_items {
            create!(SaleItem {
                sale_id: sale.id,
                product_id: item.product_id,
                product_sku: item.product_sku.clone(),
                product_name: item.product_name.clone(),
                unit: item.unit.clone(),
                quantity_milli: item.quantity_milli,
                unit_price_cents: item.unit_price_cents,
                unit_cost_cents: item.unit_cost_cents,
                line_gross_cents: item.line_gross_cents,
                discount_cents: item.discount_cents,
                line_total_cents: item.line_total_cents,
                line_cost_cents: item.line_cost_cents,
                created_at: sold_at,
            })
            .await?;

            stock_by_product
                .entry(item.product_id)
                .and_modify(|entry| entry.0 += item.quantity_milli)
                .or_insert((item.quantity_milli, item.unit_cost_cents));
        }

        let mut stock_updates = Vec::with_capacity(stock_by_product.len());
        for (product_id, (total_qty_milli, unit_cost_cents)) in stock_by_product {
            let movement = stock::record_movement(MoveStockCmd {
                product_id,
                user_id: user.id,
                movement_type: StockMovementType::Venda,
                quantity_delta_milli: -total_qty_milli,
                unit_cost_cents: Some(unit_cost_cents),
                reference_type: Some("sale".to_string()),
                reference_id: Some(sale.id),
                document_number: Some(code.clone()),
                reason: format!("Venda PDV {code}"),
                allow_inactive: false,
            })
            .await?;

            stock_updates.push(UpdatedProductStock {
                product_id,
                stock_milli: movement.balance_after_milli,
            });
        }

        let sales_category = resolve_system_category(SystemCategory::SalesPdv).await?;
        let credit_interval_days = i64::from(settings.default_credit_due_days.max(1));

        for pm in &prepared_payments {
            create!(SalePayment {
                sale_id: sale.id,
                method: pm.method,
                amount_cents: pm.amount_cents,
                change_cents: pm.change_cents,
                net_amount_cents: pm.net_amount_cents,
                installments: pm.installments,
                created_at: sold_at,
            })
            .await?;

            let method_label = payment_method_label_pt(pm.method);
            match pm.method {
                PaymentMethod::Dinheiro | PaymentMethod::Pix | PaymentMethod::CartaoDebito => {
                    finance::create_entry(CreateEntryCmd {
                        entry_type: FinancialEntryType::Receivable,
                        category_id: sales_category.id,
                        description: format!("Venda {code} ({method_label})"),
                        customer_id: customer.as_ref().map(|c| c.id),
                        supplier_id: None,
                        sale_id: Some(sale.id),
                        purchase_order_id: None,
                        cash_session_id: Some(session.id),
                        user_id: user.id,
                        payment_method: Some(pm.method),
                        installment_number: 1,
                        installment_total: 1,
                        amount_cents: pm.net_amount_cents,
                        paid_cents: pm.net_amount_cents,
                        status: FinancialEntryStatus::Paid,
                        competence_date: sale_date,
                        due_date: sale_date,
                        paid_at: Some(sold_at),
                        paid_by: Some(user.id),
                        notes: None,
                    })
                    .await?;
                }
                PaymentMethod::CartaoCredito => {
                    finance::create_installments(CreateInstallmentsCmd {
                        entry_type: FinancialEntryType::Receivable,
                        category_id: sales_category.id,
                        description_prefix: format!("Venda {code} ({method_label})"),
                        customer_id: customer.as_ref().map(|c| c.id),
                        supplier_id: None,
                        sale_id: Some(sale.id),
                        purchase_order_id: None,
                        cash_session_id: Some(session.id),
                        user_id: user.id,
                        payment_method: Some(PaymentMethod::CartaoCredito),
                        total_cents: pm.net_amount_cents,
                        installments: pm.installments,
                        competence_date: sale_date,
                        first_due_date: sale_date.plus(30.days()),
                        interval_days: 30,
                        notes: None,
                    })
                    .await?;
                }
                PaymentMethod::Crediario => {
                    finance::create_installments(CreateInstallmentsCmd {
                        entry_type: FinancialEntryType::Receivable,
                        category_id: sales_category.id,
                        description_prefix: format!("Venda {code} ({method_label})"),
                        customer_id: customer.as_ref().map(|c| c.id),
                        supplier_id: None,
                        sale_id: Some(sale.id),
                        purchase_order_id: None,
                        cash_session_id: Some(session.id),
                        user_id: user.id,
                        payment_method: Some(PaymentMethod::Crediario),
                        total_cents: pm.net_amount_cents,
                        installments: pm.installments,
                        competence_date: sale_date,
                        first_due_date: sale_date.plus(credit_interval_days.days()),
                        interval_days: credit_interval_days,
                        notes: None,
                    })
                    .await?;
                }
                _ => return Err(PosError::UnsupportedPaymentMethod.into()),
            }
        }

        record_audit(AuditCmd {
            user_id: Some(user.id),
            action: "sale.completed".to_string(),
            entity_type: "sale".to_string(),
            entity_id: Some(sale.id),
            summary: format!(
                "Venda {code} concluída ({} item(ns), total {total_cents} centavos)",
                prepared_items.len()
            ),
            metadata: Some(json!({
                "code": code,
                "cash_session_id": session.id,
                "customer_id": customer.as_ref().map(|c| c.id),
                "subtotal_cents": subtotal_cents,
                "discount_cents": discount_cents,
                "total_cents": total_cents,
                "paid_cents": paid_cents,
                "change_cents": change_cents,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Ok((sale.id, stock_updates))
    })
    .await?;

    let receipt = build_receipt_payload(sale_id).await?;
    let payload = FinalizeSaleResponse {
        sale: receipt.sale.clone(),
        items: receipt.items.clone(),
        payments: receipt.payments.clone(),
        receipt,
        updated_stocks,
    };

    Ok((StatusCode::CREATED, Json(payload)).into_response())
}

pub async fn cancel(
    Authenticated(user): Authenticated<User>,
    sale: Sale,
    input: ValidRequest<CancelSaleInput>,
) -> laravel::Result<Response> {
    let ip = Some(input.request().ip().to_string());
    let pure_json = wants_pure_json(input.request());
    let (form, _) = input.into_parts();

    let reason = form.cancel_reason.trim().to_string();
    if reason.is_empty() {
        invalid!(cancel_reason => "Informe o motivo do cancelamento.");
    }

    let sale_id = sale.id;
    let sale_code = sale.code.clone();

    let updated = db::transaction_with_attempts(3, async |_| {
        let settings = current_company_settings().await?;
        let now_zdt = laravel::now();
        let now = now_zdt.timestamp();
        let today_date = now_zdt
            .in_tz(&settings.timezone)
            .map(|z| z.date())
            .unwrap_or_else(|_| laravel::time::today());
        let user_id = user.id;

        let affected = db::query!(
            "UPDATE sales
             SET status = 'cancelled',
                 cancelled_at = {now},
                 cancelled_by = {user_id},
                 cancel_reason = {reason},
                 updated_at = {now}
             WHERE id = {sale_id} AND status = 'completed'"
        )
        .update()
        .await?;

        if affected != 1 {
            return Err(PosError::SaleAlreadyCancelled.into());
        }

        let items = SaleItem::query()
            .filter(SaleItem::sale_id.eq(sale_id))
            .order_by(SaleItem::id.asc())
            .get()
            .await?;

        let mut stock_restore: BTreeMap<i64, (i64, i64)> = BTreeMap::new();
        for item in &items {
            stock_restore
                .entry(item.product_id)
                .and_modify(|entry| entry.0 += item.quantity_milli)
                .or_insert((item.quantity_milli, item.unit_cost_cents));
        }

        for (product_id, (qty_milli, unit_cost_cents)) in stock_restore {
            stock::record_movement(MoveStockCmd {
                product_id,
                user_id,
                movement_type: StockMovementType::EstornoVenda,
                quantity_delta_milli: qty_milli,
                unit_cost_cents: Some(unit_cost_cents),
                reference_type: Some("sale".to_string()),
                reference_id: Some(sale_id),
                document_number: Some(sale_code.clone()),
                reason: format!("Estorno da venda {sale_code}: {reason}"),
                allow_inactive: true,
            })
            .await?;
        }

        let linked_entries = FinancialEntry::query()
            .filter(FinancialEntry::sale_id.eq(sale_id) & FinancialEntry::entry_type.eq(FinancialEntryType::Receivable))
            .order_by(FinancialEntry::id.asc())
            .get()
            .await?;

        db::query!(
            "UPDATE financial_entries
             SET status = 'cancelled', updated_at = {now}
             WHERE sale_id = {sale_id}
               AND entry_type = 'receivable'
               AND status = 'pending'"
        )
        .update()
        .await?;

        let paid_entries: Vec<&FinancialEntry> = linked_entries
            .iter()
            .filter(|e| e.status == FinancialEntryStatus::Paid)
            .collect();

        if !paid_entries.is_empty() {
            let refund_category = resolve_system_category(SystemCategory::SalesRefund).await?;
            for entry in paid_entries {
                let refund_amount = if entry.paid_cents > 0 {
                    entry.paid_cents
                } else {
                    entry.amount_cents
                };
                if refund_amount <= 0 {
                    continue;
                }

                let method_suffix = entry
                    .payment_method
                    .map(|m| format!(" ({})", payment_method_label_pt(m)))
                    .unwrap_or_default();

                finance::create_entry(CreateEntryCmd {
                    entry_type: FinancialEntryType::Payable,
                    category_id: refund_category.id,
                    description: format!("Estorno da venda {sale_code}{method_suffix}"),
                    customer_id: entry.customer_id,
                    supplier_id: None,
                    sale_id: Some(sale_id),
                    purchase_order_id: None,
                    cash_session_id: entry.cash_session_id,
                    user_id,
                    payment_method: entry.payment_method,
                    installment_number: 1,
                    installment_total: 1,
                    amount_cents: refund_amount,
                    paid_cents: refund_amount,
                    status: FinancialEntryStatus::Paid,
                    competence_date: today_date,
                    due_date: today_date,
                    paid_at: Some(now),
                    paid_by: Some(user_id),
                    notes: Some(format!("Motivo: {reason}")),
                })
                .await?;
            }
        }

        record_audit(AuditCmd {
            user_id: Some(user_id),
            action: "sale.cancelled".to_string(),
            entity_type: "sale".to_string(),
            entity_id: Some(sale_id),
            summary: format!("Venda {sale_code} cancelada e estornada: {reason}"),
            metadata: Some(json!({
                "code": sale_code,
                "cancel_reason": reason,
            })),
            ip_address: ip.clone(),
        })
        .await?;

        Sale::find_or_fail(sale_id).await
    })
    .await?;

    if pure_json {
        return Ok(Json(updated).into_response());
    }

    inertia::flash(
        "toast",
        format!("Venda {} cancelada e estornada com sucesso.", updated.code),
    )?;
    Ok(Redirect::to(format!("/vendas/{}", updated.id)).into_response())
}

async fn resolve_open_session(user: &User, requested_id: Option<i64>) -> laravel::Result<CashSession> {
    if let Some(session_id) = requested_id {
        let Some(session) = CashSession::find(session_id).await? else {
            return Err(PosError::NoOpenCashSession.into());
        };
        if session.status != CashSessionStatus::Open {
            return Err(PosError::NoOpenCashSession.into());
        }
        if session.user_id != user.id && !user.is_manager_or_above() {
            return Err(PosError::ForbiddenCashSession.into());
        }
        return Ok(session);
    }

    CashSession::query()
        .filter(CashSession::user_id.eq(user.id) & CashSession::status.eq(CashSessionStatus::Open))
        .first()
        .await?
        .ok_or_else(|| PosError::NoOpenCashSession.into())
}

fn prepare_payments(
    inputs: &[SalePaymentInput],
    total_cents: i64,
) -> laravel::Result<(Vec<PreparedPayment>, i64, i64, i64)> {
    let mut non_cash_sum = 0_i128;
    let mut cash_sum = 0_i128;
    let mut non_cash_lines: Vec<PreparedPayment> = Vec::new();
    let mut crediario_net_128 = 0_i128;

    for p in inputs {
        if !p.method.is_pos_method() {
            return Err(PosError::UnsupportedPaymentMethod.into());
        }
        if p.amount_cents <= 0 {
            return Err(PosError::InsufficientPayment.into());
        }

        let installments = p.installments.unwrap_or(1);
        if !(1..=24).contains(&installments) {
            return Err(money::MoneyError::InvalidInstallments.into());
        }
        if installments > 1 && !p.method.allows_installments() {
            return Err(PosError::InstallmentsNotAllowed.into());
        }

        if p.method == PaymentMethod::Dinheiro {
            cash_sum += i128::from(p.amount_cents);
        } else {
            non_cash_sum += i128::from(p.amount_cents);
            if p.method == PaymentMethod::Crediario {
                crediario_net_128 += i128::from(p.amount_cents);
            }
            non_cash_lines.push(PreparedPayment {
                method: p.method,
                amount_cents: p.amount_cents,
                change_cents: 0,
                net_amount_cents: p.amount_cents,
                installments,
            });
        }
    }

    let total_128 = i128::from(total_cents);

    if non_cash_sum > total_128 {
        return Err(PosError::NonCashOverpayment.into());
    }
    if cash_sum > 0 && non_cash_sum >= total_128 {
        return Err(PosError::UnnecessaryCashPayment.into());
    }

    let paid_128 = non_cash_sum + cash_sum;
    if paid_128 < total_128 {
        return Err(PosError::InsufficientPayment.into());
    }

    let change_128 = paid_128 - total_128;
    let mut prepared = non_cash_lines;

    if cash_sum > 0 {
        let cash_amount = i64::try_from(cash_sum).map_err(|_| PosError::Overflow)?;
        let cash_change = i64::try_from(change_128).map_err(|_| PosError::Overflow)?;
        let cash_net = cash_amount - cash_change;
        if cash_net <= 0 {
            return Err(PosError::UnnecessaryCashPayment.into());
        }
        prepared.push(PreparedPayment {
            method: PaymentMethod::Dinheiro,
            amount_cents: cash_amount,
            change_cents: cash_change,
            net_amount_cents: cash_net,
            installments: 1,
        });
    }

    let paid_cents = i64::try_from(paid_128).map_err(|_| PosError::Overflow)?;
    let change_cents = i64::try_from(change_128).map_err(|_| PosError::Overflow)?;
    let crediario_net_cents = i64::try_from(crediario_net_128).map_err(|_| PosError::Overflow)?;

    Ok((prepared, paid_cents, change_cents, crediario_net_cents))
}
