use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("products", |table| {
            table.id();
            table
                .foreign_id("category_id")
                .nullable()
                .references("categories")
                .null_on_delete();
            table.string("sku").length(50).unique();
            table.string("barcode").length(32).nullable().unique();
            table.string("name").length(160);
            table.text("description").nullable();
            table.string("unit").length(8).default("UN");
            table.big_integer("cost_price_cents").default(0);
            table.big_integer("sale_price_cents");
            table.big_integer("stock_milli").default(0);
            table.big_integer("min_stock_milli").default(0);
            table.string("image_url").length(500).nullable();
            table.boolean("active").default(true);
            table.timestamps();

            table.check("products_unit_check", col("unit").is_in(["UN", "KG", "CX", "LT"]));
            table.check("products_cost_price_check", col("cost_price_cents").ge(0));
            table.check("products_sale_price_check", col("sale_price_cents").gt(0));
            table.check("products_min_stock_check", col("min_stock_milli").ge(0));

            table.index(["name"]);
            table.index(["category_id"]);
            table.index(["active", "stock_milli", "min_stock_milli"]);
        })
        .await
}
