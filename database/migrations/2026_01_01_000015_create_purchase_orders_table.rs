use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("purchase_orders", |table| {
            table.id();
            table.string("code").length(24).unique();
            table
                .foreign_id("supplier_id")
                .references("suppliers")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table
                .foreign_id("received_by")
                .nullable()
                .references("users")
                .restrict_on_delete();
            table.string("invoice_number").length(64).nullable();
            table.string("status").length(16).default("draft");
            table.date("issue_date");
            table.date("due_date");
            table.timestamp("received_at").nullable();
            table.big_integer("total_cents").default(0);
            table.integer("installments").default(1);
            table.text("notes").nullable();
            table.timestamps();

            table.check(
                "purchase_orders_status_check",
                col("status").is_in(["draft", "ordered", "received", "cancelled"]),
            );
            table.check("purchase_orders_total_check", col("total_cents").ge(0));
            table.check(
                "purchase_orders_installments_check",
                col("installments").ge(1) & col("installments").le(12),
            );

            table.index(["supplier_id", "status"]);
            table.index(["status", "issue_date"]);
        })
        .await
}
