use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("cash_movements", |table| {
            table.id();
            table
                .foreign_id("cash_session_id")
                .references("cash_sessions")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table.string("movement_type").length(16);
            table.big_integer("amount_cents");
            table.text("reason");
            table.timestamp("created_at").use_current();

            table.check(
                "cash_movements_type_check",
                col("movement_type").is_in(["suprimento", "sangria"]),
            );
            table.check("cash_movements_amount_check", col("amount_cents").gt(0));

            table.index(["cash_session_id", "created_at"]);
        })
        .await
}
