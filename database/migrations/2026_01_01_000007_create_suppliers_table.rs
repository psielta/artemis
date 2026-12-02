use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("suppliers", |table| {
            table.id();
            table.string("name").length(160);
            table.string("trade_name").length(160).nullable();
            table.string("cnpj").length(18).nullable().unique();
            table.string("contact_name").length(120).nullable();
            table.string("phone").length(30).nullable();
            table.string("email").length(120).nullable();
            table.text("address").nullable();
            table.integer("payment_terms_days").default(30);
            table.text("notes").nullable();
            table.boolean("active").default(true);
            table.timestamps();

            table.check("suppliers_payment_terms_check", col("payment_terms_days").ge(0));

            table.index(["name"]);
        })
        .await
}
