use laravel::db;
use laravel::str;

pub fn temp_code(prefix: &str) -> String {
    let ulid = str::ulid().to_string();
    format!("{prefix}-T-{}", &ulid[..12])
}

pub fn format_code(prefix: &str, id: i64) -> String {
    format!("{prefix}-{id:06}")
}

pub async fn assign_sale_code(sale_id: i64) -> laravel::Result<String> {
    let code = format_code("VND", sale_id);

    db::query!("UPDATE sales SET code = {code} WHERE id = {sale_id}")
        .update()
        .await?;

    Ok(code)
}

pub async fn assign_purchase_code(purchase_order_id: i64) -> laravel::Result<String> {
    let code = format_code("CMP", purchase_order_id);

    db::query!("UPDATE purchase_orders SET code = {code} WHERE id = {purchase_order_id}")
        .update()
        .await?;

    Ok(code)
}
