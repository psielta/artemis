use laravel::errors::Status;

use crate::models::Unit;

pub const QTY_SCALE: i64 = 1000;
pub const BPS_SCALE: i64 = 10_000;

#[derive(Debug, thiserror::Error, Status, PartialEq, Eq)]
pub enum MoneyError {
    #[error("A quantidade deve ser maior que zero.")]
    #[status(422)]
    NonPositiveQuantity,

    #[error("Unidade {unit} exige quantidade inteira (sem fração).")]
    #[status(422)]
    FractionalDiscreteQuantity { unit: &'static str },

    #[error("Valor monetário inválido.")]
    #[status(422)]
    InvalidAmount,

    #[error("Número de parcelas deve estar entre 1 e 24.")]
    #[status(422)]
    InvalidInstallments,

    #[error("Estouro aritmético no cálculo monetário.")]
    #[status(422)]
    Overflow,
}

pub fn validate_quantity_for_unit(unit: Unit, qty_milli: i64) -> Result<(), MoneyError> {
    if qty_milli <= 0 {
        return Err(MoneyError::NonPositiveQuantity);
    }

    if unit.is_discrete() && qty_milli % QTY_SCALE != 0 {
        return Err(MoneyError::FractionalDiscreteQuantity { unit: unit.as_str() });
    }

    Ok(())
}

pub fn line_gross_cents(quantity_milli: i64, unit_price_cents: i64) -> Result<i64, MoneyError> {
    if quantity_milli <= 0 {
        return Err(MoneyError::NonPositiveQuantity);
    }
    if unit_price_cents < 0 {
        return Err(MoneyError::InvalidAmount);
    }

    let prod = (quantity_milli as i128)
        .checked_mul(unit_price_cents as i128)
        .ok_or(MoneyError::Overflow)?;
    let rounded = prod.checked_add((QTY_SCALE / 2) as i128).ok_or(MoneyError::Overflow)? / (QTY_SCALE as i128);

    i64::try_from(rounded).map_err(|_| MoneyError::Overflow)
}

pub fn line_cost_cents(quantity_milli: i64, unit_cost_cents: i64) -> Result<i64, MoneyError> {
    line_gross_cents(quantity_milli, unit_cost_cents)
}

pub fn split_installments(total_cents: i64, count: i32) -> Result<Vec<i64>, MoneyError> {
    if total_cents <= 0 {
        return Err(MoneyError::InvalidAmount);
    }
    if !(1..=24).contains(&count) {
        return Err(MoneyError::InvalidInstallments);
    }

    let n = count as i64;
    let base = total_cents / n;
    let rem = total_cents % n;

    let parts = (0..n).map(|i| base + if i < rem { 1 } else { 0 }).collect();

    Ok(parts)
}

pub fn weighted_avg_cost(
    old_stock_milli: i64,
    old_cost_cents: i64,
    qty_in_milli: i64,
    unit_cost_cents: i64,
) -> Result<i64, MoneyError> {
    if qty_in_milli <= 0 {
        return Err(MoneyError::NonPositiveQuantity);
    }
    if old_cost_cents < 0 || unit_cost_cents < 0 {
        return Err(MoneyError::InvalidAmount);
    }

    let old_qty = old_stock_milli.max(0) as i128;
    let qty_in = qty_in_milli as i128;
    let total_qty = old_qty.checked_add(qty_in).ok_or(MoneyError::Overflow)?;

    if total_qty <= 0 {
        return Ok(unit_cost_cents);
    }

    let old_val = old_qty
        .checked_mul(old_cost_cents as i128)
        .ok_or(MoneyError::Overflow)?;
    let in_val = qty_in
        .checked_mul(unit_cost_cents as i128)
        .ok_or(MoneyError::Overflow)?;
    let numerator = old_val
        .checked_add(in_val)
        .and_then(|v| v.checked_add(total_qty / 2))
        .ok_or(MoneyError::Overflow)?;

    i64::try_from(numerator / total_qty).map_err(|_| MoneyError::Overflow)
}

pub fn margin_bps(cost_price_cents: i64, sale_price_cents: i64) -> i64 {
    if sale_price_cents <= 0 {
        return 0;
    }

    let diff = (sale_price_cents as i128) - (cost_price_cents as i128);
    let bps = (diff * (BPS_SCALE as i128)) / (sale_price_cents as i128);
    bps as i64
}

pub fn exceeds_discount_bps(discount_cents: i64, subtotal_cents: i64, max_bps: i64) -> bool {
    if discount_cents <= 0 {
        return false;
    }
    if subtotal_cents <= 0 {
        return true;
    }

    (discount_cents as i128) * (BPS_SCALE as i128) > (subtotal_cents as i128) * (max_bps as i128)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_discrete_and_fractional_units() {
        assert!(validate_quantity_for_unit(Unit::Un, 1000).is_ok());
        assert!(validate_quantity_for_unit(Unit::Un, 3000).is_ok());
        assert_eq!(
            validate_quantity_for_unit(Unit::Un, 1500),
            Err(MoneyError::FractionalDiscreteQuantity { unit: "UN" })
        );
        assert_eq!(
            validate_quantity_for_unit(Unit::Cx, 500),
            Err(MoneyError::FractionalDiscreteQuantity { unit: "CX" })
        );
        assert!(validate_quantity_for_unit(Unit::Kg, 250).is_ok());
        assert!(validate_quantity_for_unit(Unit::Kg, 1250).is_ok());
        assert!(validate_quantity_for_unit(Unit::Lt, 750).is_ok());
        assert_eq!(
            validate_quantity_for_unit(Unit::Kg, 0),
            Err(MoneyError::NonPositiveQuantity)
        );
        assert_eq!(
            validate_quantity_for_unit(Unit::Un, -1000),
            Err(MoneyError::NonPositiveQuantity)
        );
    }

    #[test]
    fn computes_half_up_line_totals_without_floats() {
        // 2 UN * R$ 12,50 = R$ 25,00
        assert_eq!(line_gross_cents(2000, 1250).unwrap(), 2500);
        // 1.250 KG * R$ 39,90 = 4987.5 cents -> rounds half-up to 4988 cents (R$ 49,88)
        assert_eq!(line_gross_cents(1250, 3990).unwrap(), 4988);
        // 0.333 KG * R$ 10,00 = 333.0 cents
        assert_eq!(line_gross_cents(333, 1000).unwrap(), 333);
        // 0.250 KG * R$ 19,99 = 499.75 -> 500 cents
        assert_eq!(line_cost_cents(250, 1999).unwrap(), 500);
        // 0.250 KG * R$ 19,98 = 499.5 -> 500 cents (exact half-up)
        assert_eq!(line_cost_cents(250, 1998).unwrap(), 500);
        // 0.250 KG * R$ 19,97 = 499.25 -> 499 cents
        assert_eq!(line_cost_cents(250, 1997).unwrap(), 499);
    }

    #[test]
    fn splits_installments_with_exact_sum() {
        assert_eq!(split_installments(10_000, 3).unwrap(), vec![3334, 3333, 3333]);
        assert_eq!(split_installments(10_000, 1).unwrap(), vec![10_000]);
        assert_eq!(split_installments(100, 7).unwrap(), vec![15, 15, 14, 14, 14, 14, 14]);
        let parts = split_installments(99_999, 12).unwrap();
        assert_eq!(parts.len(), 12);
        assert_eq!(parts.iter().sum::<i64>(), 99_999);
        assert!(split_installments(0, 3).is_err());
        assert!(split_installments(1000, 0).is_err());
        assert!(split_installments(1000, 25).is_err());
    }

    #[test]
    fn computes_weighted_average_cost() {
        // 2 UN at R$ 10,00 + 3 UN at R$ 15,00 = 5 UN at R$ 13,00
        assert_eq!(weighted_avg_cost(2000, 1000, 3000, 1500).unwrap(), 1300);
        // Negative current stock clamped to 0 -> new cost equals unit_cost
        assert_eq!(weighted_avg_cost(-2000, 1000, 3000, 1500).unwrap(), 1500);
        // Zero current stock -> new cost equals unit_cost
        assert_eq!(weighted_avg_cost(0, 1000, 500, 2450).unwrap(), 2450);
    }

    #[test]
    fn computes_margin_and_discount_limits() {
        assert_eq!(margin_bps(1000, 2000), 5000); // 50.00%
        assert_eq!(margin_bps(1500, 2000), 2500); // 25.00%
        assert_eq!(margin_bps(1000, 0), 0);

        // 10% limit (1000 bps) on R$ 100,00
        assert!(!exceeds_discount_bps(1000, 10_000, 1000));
        assert!(exceeds_discount_bps(1001, 10_000, 1000));
    }
}
