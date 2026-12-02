use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("cash_registers", |table| {
            table.id();
            table.string("code").length(20).unique();
            table.string("name").length(80);
            table.boolean("active").default(true);
            table.timestamps();
        })
        .await
}
