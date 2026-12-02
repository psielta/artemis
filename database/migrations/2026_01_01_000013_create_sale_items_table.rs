use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("sale_items", |table| {
            table.id();
            table
                .foreign_id("sale_id")
                .references("sales")
                .cascade_on_delete();
            table
                .foreign_id("product_id")
                .references("products")
                .restrict_on_delete();
            table.string("product_sku").length(50);
            table.string("product_name").length(160);
            table.string("unit").length(8);
            table.big_integer("quantity_milli");
            table.big_integer("unit_price_cents");
            table.big_integer("unit_cost_cents");
            table.big_integer("line_gross_cents");
            table.big_integer("discount_cents").default(0);
            table.big_integer("line_total_cents");
            table.big_integer("line_cost_cents");
            table.timestamp("created_at").use_current();

            table.check("sale_items_qty_check", col("quantity_milli").gt(0));
            table.check("sale_items_unit_price_check", col("unit_price_cents").gt(0));
            table.check("sale_items_unit_cost_check", col("unit_cost_cents").ge(0));
            table.check("sale_items_line_gross_check", col("line_gross_cents").gt(0));
            table.check("sale_items_discount_check", col("discount_cents").ge(0));
            table.check("sale_items_line_total_check", col("line_total_cents").ge(0));
            table.check("sale_items_line_cost_check", col("line_cost_cents").ge(0));

            table.index(["sale_id"]);
            table.index(["product_id"]);
        })
        .await
}
