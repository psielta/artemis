use laravel::db;
use laravel::errors::Status;
use laravel::prelude::*;
use serde::Serialize;

use crate::domain::settings::current_company_settings;
use crate::models::{CompanySettings, PaymentMethod};

#[derive(Debug, thiserror::Error, Status)]
pub enum PosError {
    #[error("Este terminal de caixa está inativo e não pode ser aberto.")]
    #[status(422)]
    InactiveRegister,

    #[error("Este terminal de caixa já possui uma sessão aberta.")]
    #[status(409)]
    RegisterAlreadyOpen,

    #[error("Não é possível desativar um terminal com sessão de caixa aberta.")]
    #[status(409)]
    RegisterHasOpenSession,

    #[error("Você já possui uma sessão de caixa aberta em outro terminal.")]
    #[status(409)]
    OperatorAlreadyHasOpenSession,

    #[error("Esta sessão de caixa já está fechada e não pode ser alterada.")]
    #[status(409)]
    SessionAlreadyClosed,

    #[error("Você não possui uma sessão de caixa aberta. Abra o caixa antes de finalizar vendas.")]
    #[status(422)]
    NoOpenCashSession,

    #[error("Você não tem permissão para operar esta sessão de caixa.")]
    #[status(403)]
    ForbiddenCashSession,

    #[error("Produto não encontrado (ID {0}).")]
    #[status(422)]
    ProductNotFound(i64),

    #[error("O produto '{0}' está inativo e não pode ser vendido.")]
    #[status(422)]
    InactiveProduct(String),

    #[error("Desconto inválido: não pode ser negativo nem exceder o valor do item ou da venda.")]
    #[status(422)]
    InvalidDiscount,

    #[error("O valor total líquido da venda deve ser maior que zero.")]
    #[status(422)]
    InvalidTotal,

    #[error("Desconto excede o limite máximo permitido para operador de caixa.")]
    #[status(403)]
    DiscountExceedsOperatorLimit,

    #[error("Forma de pagamento não permitida no PDV.")]
    #[status(422)]
    UnsupportedPaymentMethod,

    #[error("Parcelamento é permitido apenas para Cartão de Crédito ou Crediário.")]
    #[status(422)]
    InstallmentsNotAllowed,

    #[error(
        "Pagamentos que não são em dinheiro não podem exceder o total da venda (não há troco em PIX/Cartão/Crediário)."
    )]
    #[status(422)]
    NonCashOverpayment,

    #[error("O pagamento em dinheiro só é permitido quando o restante não-dinheiro for menor que o total da venda.")]
    #[status(422)]
    UnnecessaryCashPayment,

    #[error("O valor pago é inferior ao total da venda.")]
    #[status(422)]
    InsufficientPayment,

    #[error("Cliente não encontrado.")]
    #[status(422)]
    CustomerNotFound,

    #[error("O cliente selecionado está inativo.")]
    #[status(422)]
    InactiveCustomer,

    #[error("Vendas no crediário exigem a seleção de um cliente ativo.")]
    #[status(422)]
    CrediarioRequiresCustomer,

    #[error("Limite de crédito insuficiente para esta venda no crediário.")]
    #[status(422)]
    CreditLimitExceeded,

    #[error("Esta venda já foi cancelada.")]
    #[status(409)]
    SaleAlreadyCancelled,

    #[error("Estouro numérico ao calcular valores da venda.")]
    #[status(422)]
    Overflow,
}

pub fn wants_pure_json(request: &Request) -> bool {
    request.wants_json() && request.header("x-inertia").is_none()
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct SessionTotals {
    pub opening_balance_cents: i64,
    pub sales_cash_net_cents: i64,
    pub suprimento_cents: i64,
    pub sangria_cents: i64,
    pub expected_cash_cents: i64,
    pub expected_pix_cents: i64,
    pub expected_debit_cents: i64,
    pub expected_credit_cents: i64,
    pub expected_crediario_cents: i64,
    pub expected_total_cents: i64,
    pub completed_sales_count: i64,
    pub cancelled_sales_count: i64,
    pub completed_sales_total_cents: i64,
}

pub async fn compute_session_totals(
    cash_session_id: i64,
    opening_balance_cents: i64,
) -> laravel::Result<SessionTotals> {
    let payment_rows = db::query!(
        "SELECT sp.method, COALESCE(SUM(sp.net_amount_cents), 0) AS total_net
         FROM sale_payments sp
         INNER JOIN sales s ON s.id = sp.sale_id
         WHERE s.cash_session_id = {cash_session_id}
           AND s.status = 'completed'
         GROUP BY sp.method"
    )
    .select()
    .await?;

    let mut sales_cash_net_cents = 0_i64;
    let mut expected_pix_cents = 0_i64;
    let mut expected_debit_cents = 0_i64;
    let mut expected_credit_cents = 0_i64;
    let mut expected_crediario_cents = 0_i64;

    for row in payment_rows {
        let method: String = row.try_get("method")?;
        let amount: i64 = row.try_get("total_net")?;
        match method.as_str() {
            "dinheiro" => sales_cash_net_cents = amount,
            "pix" => expected_pix_cents = amount,
            "cartao_debito" => expected_debit_cents = amount,
            "cartao_credito" => expected_credit_cents = amount,
            "crediario" => expected_crediario_cents = amount,
            _ => {}
        }
    }

    let movement_rows = db::query!(
        "SELECT movement_type, COALESCE(SUM(amount_cents), 0) AS total_amount
         FROM cash_movements
         WHERE cash_session_id = {cash_session_id}
         GROUP BY movement_type"
    )
    .select()
    .await?;

    let mut suprimento_cents = 0_i64;
    let mut sangria_cents = 0_i64;

    for row in movement_rows {
        let kind: String = row.try_get("movement_type")?;
        let amount: i64 = row.try_get("total_amount")?;
        match kind.as_str() {
            "suprimento" => suprimento_cents = amount,
            "sangria" => sangria_cents = amount,
            _ => {}
        }
    }

    let sales_summary = db::query!(
        "SELECT status, COUNT(*) AS cnt, COALESCE(SUM(total_cents), 0) AS total_cents
         FROM sales
         WHERE cash_session_id = {cash_session_id}
         GROUP BY status"
    )
    .select()
    .await?;

    let mut completed_sales_count = 0_i64;
    let mut cancelled_sales_count = 0_i64;
    let mut completed_sales_total_cents = 0_i64;

    for row in sales_summary {
        let status: String = row.try_get("status")?;
        let cnt: i64 = row.try_get("cnt")?;
        let total: i64 = row.try_get("total_cents")?;
        match status.as_str() {
            "completed" => {
                completed_sales_count = cnt;
                completed_sales_total_cents = total;
            }
            "cancelled" => cancelled_sales_count = cnt,
            _ => {}
        }
    }

    let expected_cash_cents = opening_balance_cents + sales_cash_net_cents + suprimento_cents - sangria_cents;
    let expected_total_cents = expected_cash_cents
        + expected_pix_cents
        + expected_debit_cents
        + expected_credit_cents
        + expected_crediario_cents;

    Ok(SessionTotals {
        opening_balance_cents,
        sales_cash_net_cents,
        suprimento_cents,
        sangria_cents,
        expected_cash_cents,
        expected_pix_cents,
        expected_debit_cents,
        expected_credit_cents,
        expected_crediario_cents,
        expected_total_cents,
        completed_sales_count,
        cancelled_sales_count,
        completed_sales_total_cents,
    })
}

#[derive(Clone, Debug, Serialize)]
pub struct ReceiptCompanyInfo {
    pub trade_name: String,
    pub legal_name: String,
    pub cnpj: String,
    pub state_registration: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub zip_code: Option<String>,
    pub receipt_footer: String,
    pub timezone: String,
}

pub async fn load_receipt_company() -> laravel::Result<ReceiptCompanyInfo> {
    if let Some(s) = CompanySettings::find(1).await? {
        return Ok(ReceiptCompanyInfo {
            trade_name: s.trade_name,
            legal_name: s.legal_name,
            cnpj: s.cnpj,
            state_registration: s.state_registration,
            phone: s.phone,
            address: s.address,
            city: s.city,
            state: s.state,
            zip_code: s.zip_code,
            receipt_footer: s.receipt_footer,
            timezone: s.timezone,
        });
    }

    let fallback = current_company_settings().await?;
    Ok(ReceiptCompanyInfo {
        trade_name: fallback.trade_name,
        legal_name: fallback.legal_name,
        cnpj: fallback.cnpj,
        state_registration: None,
        phone: None,
        address: None,
        city: None,
        state: None,
        zip_code: None,
        receipt_footer: fallback.receipt_footer,
        timezone: fallback.timezone,
    })
}

pub fn payment_method_label_pt(method: PaymentMethod) -> &'static str {
    match method {
        PaymentMethod::Dinheiro => "Dinheiro",
        PaymentMethod::Pix => "PIX",
        PaymentMethod::CartaoDebito => "Cartão de Débito",
        PaymentMethod::CartaoCredito => "Cartão de Crédito",
        PaymentMethod::Crediario => "Crediário",
        PaymentMethod::Boleto => "Boleto",
        PaymentMethod::Transferencia => "Transferência",
    }
}

pub fn format_brl_cents(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let abs = cents.unsigned_abs();
    let reais = abs / 100;
    let centavos = abs % 100;
    format!("{sign}R$ {reais},{centavos:02}")
}
