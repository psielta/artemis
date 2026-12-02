use laravel::db::AnyTransaction;

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("audit_logs", |table| {
            table.id();
            table
                .foreign_id("user_id")
                .nullable()
                .references("users")
                .null_on_delete();
            table.string("action").length(64);
            table.string("entity_type").length(48);
            table.big_integer("entity_id").nullable();
            table.text("summary");
            table.text("metadata_json").nullable();
            table.string("ip_address").length(45).nullable();
            table.timestamp("created_at").use_current();

            table.index(["entity_type", "entity_id"]);
            table.index(["user_id", "created_at"]);
            table.index(["created_at"]);
        })
        .await
}
