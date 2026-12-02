use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("cash_sessions", |table| {
            table.id();
            table
                .foreign_id("cash_register_id")
                .references("cash_registers")
                .restrict_on_delete();
            table
                .foreign_id("user_id")
                .references("users")
                .restrict_on_delete();
            table
                .foreign_id("closed_by")
                .nullable()
                .references("users")
                .restrict_on_delete();
            table.string("status").length(16).default("open");
            table.big_integer("opening_balance_cents");
            table.timestamp("opened_at");
            table.timestamp("closed_at").nullable();

            table.big_integer("expected_cash_cents").nullable();
            table.big_integer("expected_pix_cents").nullable();
            table.big_integer("expected_debit_cents").nullable();
            table.big_integer("expected_credit_cents").nullable();
            table.big_integer("expected_crediario_cents").nullable();

            table.big_integer("counted_cash_cents").nullable();
            table.big_integer("counted_pix_cents").nullable();
            table.big_integer("counted_debit_cents").nullable();
            table.big_integer("counted_credit_cents").nullable();
            table.big_integer("counted_crediario_cents").nullable();

            table.big_integer("difference_cash_cents").nullable();
            table.big_integer("difference_total_cents").nullable();

            table.text("opening_notes").nullable();
            table.text("closing_notes").nullable();
            table.timestamps();

            table.check(
                "cash_sessions_status_check",
                col("status").is_in(["open", "closed"]),
            );
            table.check(
                "cash_sessions_opening_balance_check",
                col("opening_balance_cents").ge(0),
            );

            table.index(["status", "opened_at"]);
        })
        .await?;

    tx.query(
        "CREATE UNIQUE INDEX idx_cash_sessions_open_register ON cash_sessions (cash_register_id) WHERE status = 'open'",
    )
    .statement()
    .await?;

    tx.query(
        "CREATE UNIQUE INDEX idx_cash_sessions_open_user ON cash_sessions (user_id) WHERE status = 'open'",
    )
    .statement()
    .await?;

    Ok(())
}
