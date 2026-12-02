use laravel::db;
use laravel::errors::Status;
use laravel::model::create;
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};

use crate::domain::money::split_installments;
use crate::models::{
    DreGroup, FinancialCategory, FinancialEntry, FinancialEntryStatus, FinancialEntryType, FinancialKind, PaymentMethod,
};

#[derive(Debug, thiserror::Error, Status)]
pub enum FinanceError {
    #[error("O valor do lançamento financeiro deve ser maior que zero.")]
    #[status(422)]
    NonPositiveAmount,

    #[error("O valor pago não pode ser negativo.")]
    #[status(422)]
    NegativePaidAmount,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SystemCategory {
    SalesPdv,
    SalesRefund,
    MerchandisePurchase,
}

impl SystemCategory {
    pub fn spec(self) -> (&'static str, &'static str, FinancialKind, DreGroup) {
        match self {
            Self::SalesPdv => (
                "SYS-VENDAS-PDV",
                "Vendas PDV",
                FinancialKind::Receita,
                DreGroup::ReceitaVendas,
            ),
            Self::SalesRefund => (
                "SYS-ESTORNO-VENDAS",
                "Estorno de Vendas",
                FinancialKind::Despesa,
                DreGroup::Estorno,
            ),
            Self::MerchandisePurchase => (
                "SYS-COMPRA-MERCADORIAS",
                "Compra de Mercadorias",
                FinancialKind::Despesa,
                DreGroup::CmvEstoque,
            ),
        }
    }
}

pub async fn resolve_system_category(kind: SystemCategory) -> laravel::Result<FinancialCategory> {
    let (code, name, fin_kind, dre_group) = kind.spec();

    if let Some(existing) =
        FinancialCategory::first_where(FinancialCategory::code.eq(code) | FinancialCategory::name.eq(name)).await?
    {
        return Ok(existing);
    }

    let created = create!(FinancialCategory {
        code: code.to_string(),
        name: name.to_string(),
        kind: fin_kind,
        dre_group,
        is_system: true,
        active: true,
    })
    .await?;

    Ok(created)
}

pub async fn ensure_system_categories() -> laravel::Result<()> {
    for cat in [
        SystemCategory::SalesPdv,
        SystemCategory::SalesRefund,
        SystemCategory::MerchandisePurchase,
    ] {
        resolve_system_category(cat).await?;
    }
    Ok(())
}

pub struct CreateEntryCmd {
    pub entry_type: FinancialEntryType,
    pub category_id: i64,
    pub description: String,
    pub customer_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub sale_id: Option<i64>,
    pub purchase_order_id: Option<i64>,
    pub cash_session_id: Option<i64>,
    pub user_id: i64,
    pub payment_method: Option<PaymentMethod>,
    pub installment_number: i32,
    pub installment_total: i32,
    pub amount_cents: i64,
    pub paid_cents: i64,
    pub status: FinancialEntryStatus,
    pub competence_date: Date,
    pub due_date: Date,
    pub paid_at: Option<Timestamp>,
    pub paid_by: Option<i64>,
    pub notes: Option<String>,
}

pub async fn create_entry(cmd: CreateEntryCmd) -> laravel::Result<FinancialEntry> {
    if cmd.amount_cents <= 0 {
        return Err(FinanceError::NonPositiveAmount.into());
    }
    if cmd.paid_cents < 0 {
        return Err(FinanceError::NegativePaidAmount.into());
    }

    db::transaction(async |_| {
        let entry = create!(FinancialEntry {
            entry_type: cmd.entry_type,
            category_id: cmd.category_id,
            description: cmd.description,
            customer_id: cmd.customer_id,
            supplier_id: cmd.supplier_id,
            sale_id: cmd.sale_id,
            purchase_order_id: cmd.purchase_order_id,
            cash_session_id: cmd.cash_session_id,
            user_id: cmd.user_id,
            payment_method: cmd.payment_method,
            installment_number: cmd.installment_number.max(1),
            installment_total: cmd.installment_total.max(1),
            amount_cents: cmd.amount_cents,
            paid_cents: cmd.paid_cents,
            status: cmd.status,
            competence_date: cmd.competence_date,
            due_date: cmd.due_date,
            paid_at: cmd.paid_at,
            paid_by: cmd.paid_by,
            notes: cmd.notes,
        })
        .await?;

        Ok(entry)
    })
    .await
}

pub struct CreateInstallmentsCmd {
    pub entry_type: FinancialEntryType,
    pub category_id: i64,
    pub description_prefix: String,
    pub customer_id: Option<i64>,
    pub supplier_id: Option<i64>,
    pub sale_id: Option<i64>,
    pub purchase_order_id: Option<i64>,
    pub cash_session_id: Option<i64>,
    pub user_id: i64,
    pub payment_method: Option<PaymentMethod>,
    pub total_cents: i64,
    pub installments: i32,
    pub competence_date: Date,
    pub first_due_date: Date,
    pub interval_days: i64,
    pub notes: Option<String>,
}

pub async fn create_installments(cmd: CreateInstallmentsCmd) -> laravel::Result<Vec<FinancialEntry>> {
    let parts = split_installments(cmd.total_cents, cmd.installments)?;
    let total = parts.len() as i32;

    db::transaction(async |_| {
        let mut created = Vec::with_capacity(parts.len());

        for (idx, amount_cents) in parts.iter().copied().enumerate() {
            let number = (idx + 1) as i32;
            let offset_days = (idx as i64) * cmd.interval_days;
            let due_date = if offset_days == 0 {
                cmd.first_due_date
            } else {
                cmd.first_due_date.plus(offset_days.days())
            };

            let description = if total > 1 {
                format!("{} ({number}/{total})", cmd.description_prefix)
            } else {
                cmd.description_prefix.clone()
            };

            let entry = create!(FinancialEntry {
                entry_type: cmd.entry_type,
                category_id: cmd.category_id,
                description,
                customer_id: cmd.customer_id,
                supplier_id: cmd.supplier_id,
                sale_id: cmd.sale_id,
                purchase_order_id: cmd.purchase_order_id,
                cash_session_id: cmd.cash_session_id,
                user_id: cmd.user_id,
                payment_method: cmd.payment_method,
                installment_number: number,
                installment_total: total,
                amount_cents,
                paid_cents: 0,
                status: FinancialEntryStatus::Pending,
                competence_date: cmd.competence_date,
                due_date,
                paid_at: None::<Timestamp>,
                paid_by: None::<i64>,
                notes: cmd.notes.clone(),
            })
            .await?;

            created.push(entry);
        }

        Ok(created)
    })
    .await
}

pub async fn open_customer_receivables_cents(customer_id: i64) -> laravel::Result<i64> {
    let sum = db::query!(
        "SELECT COALESCE(SUM(amount_cents), 0)
         FROM financial_entries
         WHERE customer_id = {customer_id}
           AND entry_type = 'receivable'
           AND status = 'pending'"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    Ok(sum)
}
