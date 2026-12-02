use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("stock_movements", |table| {
            table.id();
            table
                .foreign_id("product_id")
                .references("products")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table.string("movement_type").length(24);
            table.big_integer("quantity_delta_milli");
            table.big_integer("balance_before_milli");
            table.big_integer("balance_after_milli");
            table.big_integer("unit_cost_cents").default(0);
            table.string("reference_type").length(32).nullable();
            table.big_integer("reference_id").nullable();
            table.string("document_number").length(64).nullable();
            table.text("reason");
            table.timestamp("created_at").use_current();

            table.check(
                "stock_movements_type_check",
                col("movement_type").is_in([
                    "entrada",
                    "saida",
                    "ajuste",
                    "venda",
                    "estorno_venda",
                    "compra",
                ]),
            );
            table.check("stock_movements_delta_check", col("quantity_delta_milli").ne(0));

            table.index(["product_id", "created_at"]);
            table.index(["movement_type", "created_at"]);
            table.index(["reference_type", "reference_id"]);
        })
        .await
}
