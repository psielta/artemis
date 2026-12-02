use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::http::handlers::pos::errors::{ReceiptCompanyInfo, load_receipt_company};
use crate::models::{CashRegister, CashSession, Customer, Sale, SaleItem, SalePayment, SalePolicy, User};

#[derive(Clone, Debug, Serialize)]
pub struct ReceiptCustomerInfo {
    pub id: i64,
    pub name: String,
    pub document: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ReceiptPayload {
    pub sale: Sale,
    pub items: Vec<SaleItem>,
    pub payments: Vec<SalePayment>,
    pub operator_name: String,
    pub register_code: String,
    pub register_name: String,
    pub customer: Option<ReceiptCustomerInfo>,
    pub company: ReceiptCompanyInfo,
}

pub async fn build_receipt_payload(sale_id: i64) -> laravel::Result<ReceiptPayload> {
    let sale = Sale::find_or_fail(sale_id).await?;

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

    let operator = User::find(sale.user_id).await?;
    let operator_name = operator
        .map(|u| u.name)
        .unwrap_or_else(|| format!("Operador #{}", sale.user_id));

    let session = CashSession::find(sale.cash_session_id).await?;
    let register = match session {
        Some(ref s) => CashRegister::find(s.cash_register_id).await?,
        None => None,
    };
    let (register_code, register_name) = match register {
        Some(r) => (r.code, r.name),
        None => ("CX".to_string(), "Caixa".to_string()),
    };

    let customer = match sale.customer_id {
        Some(cid) => Customer::find(cid).await?.map(|c| ReceiptCustomerInfo {
            id: c.id,
            name: c.name,
            document: c.document,
        }),
        None => None,
    };

    let company = load_receipt_company().await?;

    Ok(ReceiptPayload {
        sale,
        items,
        payments,
        operator_name,
        register_code,
        register_name,
        customer,
        company,
    })
}

pub async fn show(Authenticated(user): Authenticated<User>, sale: Sale) -> laravel::Result<Page> {
    user.authorize(SalePolicy::view, &sale).await?;

    let receipt = build_receipt_payload(sale.id).await?;

    Ok(inertia::render("Sales/Receipt", props! { receipt }))
}
