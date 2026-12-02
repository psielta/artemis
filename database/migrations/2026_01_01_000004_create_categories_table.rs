use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("categories", |table| {
            table.id();
            table.string("name").length(100).unique();
            table.string("slug").length(120).unique();
            table.text("description").nullable();
            table.boolean("active").default(true);
            table.timestamps();
        })
        .await
}
