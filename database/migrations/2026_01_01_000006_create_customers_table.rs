use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("customers", |table| {
            table.id();
            table.string("person_type").length(4).default("PF");
            table.string("name").length(160);
            table.string("document").length(18).nullable().unique();
            table.string("phone").length(30).nullable();
            table.string("email").length(120).nullable();
            table.text("address").nullable();
            table.big_integer("credit_limit_cents").default(0);
            table.text("notes").nullable();
            table.boolean("active").default(true);
            table.timestamps();

            table.check("customers_person_type_check", col("person_type").is_in(["PF", "PJ"]));
            table.check("customers_credit_limit_check", col("credit_limit_cents").ge(0));

            table.index(["name"]);
            table.index(["active"]);
        })
        .await
}
