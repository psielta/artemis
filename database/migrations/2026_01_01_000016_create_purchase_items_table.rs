use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("purchase_items", |table| {
            table.id();
            table
                .foreign_id("purchase_order_id")
                .references("purchase_orders")
                .cascade_on_delete();
            table
                .foreign_id("product_id")
                .references("products")
                .restrict_on_delete();
            table.big_integer("quantity_milli");
            table.big_integer("unit_cost_cents");
            table.big_integer("line_total_cents");
            table.big_integer("previous_cost_cents").nullable();
            table.big_integer("new_cost_cents").nullable();
            table.timestamp("created_at").use_current();

            table.check("purchase_items_qty_check", col("quantity_milli").gt(0));
            table.check("purchase_items_unit_cost_check", col("unit_cost_cents").gt(0));
            table.check("purchase_items_line_total_check", col("line_total_cents").gt(0));

            table.index(["purchase_order_id"]);
            table.index(["product_id"]);
        })
        .await
}
