use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("financial_entries", |table| {
            table.id();
            table.string("entry_type").length(16);
            table
                .foreign_id("category_id")
                .references("financial_categories")
                .restrict_on_delete();
            table.string("description").length(200);
            table
                .foreign_id("customer_id")
                .nullable()
                .references("customers")
                .restrict_on_delete();
            table
                .foreign_id("supplier_id")
                .nullable()
                .references("suppliers")
                .restrict_on_delete();
            table
                .foreign_id("sale_id")
                .nullable()
                .references("sales")
                .restrict_on_delete();
            table
                .foreign_id("purchase_order_id")
                .nullable()
                .references("purchase_orders")
                .restrict_on_delete();
            table
                .foreign_id("cash_session_id")
                .nullable()
                .references("cash_sessions")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table.string("payment_method").length(20).nullable();
            table.integer("installment_number").default(1);
            table.integer("installment_total").default(1);
            table.big_integer("amount_cents");
            table.big_integer("paid_cents").default(0);
            table.string("status").length(16).default("pending");
            table.date("competence_date");
            table.date("due_date");
            table.timestamp("paid_at").nullable();
            table
                .foreign_id("paid_by")
                .nullable()
                .references("users")
                .restrict_on_delete();
            table.text("notes").nullable();
            table.timestamps();

            table.check(
                "financial_entries_type_check",
                col("entry_type").is_in(["payable", "receivable"]),
            );
            table.check(
                "financial_entries_payment_method_check",
                col("payment_method").is_null()
                    | col("payment_method").is_in([
                        "dinheiro",
                        "pix",
                        "cartao_debito",
                        "cartao_credito",
                        "crediario",
                        "boleto",
                        "transferencia",
                    ]),
            );
            table.check("financial_entries_amount_check", col("amount_cents").gt(0));
            table.check("financial_entries_paid_check", col("paid_cents").ge(0));
            table.check(
                "financial_entries_status_check",
                col("status").is_in(["pending", "paid", "cancelled"]),
            );

            table.index(["entry_type", "status", "due_date"]);
            table.index(["status", "paid_at"]);
            table.index(["competence_date", "category_id"]);
            table.index(["sale_id"]);
            table.index(["purchase_order_id"]);
            table.index(["customer_id", "status"]);
            table.index(["supplier_id", "status"]);
        })
        .await
}
