use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("sale_payments", |table| {
            table.id();
            table
                .foreign_id("sale_id")
                .references("sales")
                .cascade_on_delete();
            table.string("method").length(20);
            table.big_integer("amount_cents");
            table.big_integer("change_cents").default(0);
            table.big_integer("net_amount_cents");
            table.integer("installments").default(1);
            table.timestamp("created_at").use_current();

            table.check(
                "sale_payments_method_check",
                col("method").is_in([
                    "dinheiro",
                    "pix",
                    "cartao_debito",
                    "cartao_credito",
                    "crediario",
                ]),
            );
            table.check("sale_payments_amount_check", col("amount_cents").gt(0));
            table.check("sale_payments_change_check", col("change_cents").ge(0));
            table.check("sale_payments_net_amount_check", col("net_amount_cents").gt(0));
            table.check(
                "sale_payments_installments_check",
                col("installments").ge(1) & col("installments").le(24),
            );

            table.index(["sale_id"]);
            table.index(["method"]);
        })
        .await
}
