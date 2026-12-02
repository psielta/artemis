use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("sales", |table| {
            table.id();
            table.string("code").length(24).unique();
            table
                .foreign_id("cash_session_id")
                .references("cash_sessions")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table
                .foreign_id("customer_id")
                .nullable()
                .references("customers")
                .restrict_on_delete();
            table.string("status").length(16).default("completed");
            table.big_integer("subtotal_cents");
            table.big_integer("order_discount_cents").default(0);
            table.big_integer("discount_cents").default(0);
            table.big_integer("total_cents");
            table.big_integer("total_cost_cents").default(0);
            table.big_integer("paid_cents");
            table.big_integer("change_cents").default(0);
            table.text("notes").nullable();
            table.timestamp("sold_at");
            table.timestamp("cancelled_at").nullable();
            table
                .foreign_id("cancelled_by")
                .nullable()
                .references("users")
                .restrict_on_delete();
            table.text("cancel_reason").nullable();
            table.timestamps();

            table.check(
                "sales_status_check",
                col("status").is_in(["completed", "cancelled"]),
            );
            table.check("sales_subtotal_check", col("subtotal_cents").gt(0));
            table.check("sales_order_discount_check", col("order_discount_cents").ge(0));
            table.check("sales_discount_check", col("discount_cents").ge(0));
            table.check("sales_total_check", col("total_cents").gt(0));
            table.check("sales_total_cost_check", col("total_cost_cents").ge(0));
            table.check("sales_paid_check", col("paid_cents").ge(0));
            table.check("sales_change_check", col("change_cents").ge(0));

            table.index(["sold_at"]);
            table.index(["cash_session_id", "status"]);
            table.index(["customer_id", "sold_at"]);
            table.index(["status", "sold_at"]);
        })
        .await
}
