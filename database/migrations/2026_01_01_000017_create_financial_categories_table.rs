use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("financial_categories", |table| {
            table.id();
            table.string("code").length(24).unique();
            table.string("name").length(100).unique();
            table.string("kind").length(16);
            table.string("dre_group").length(32);
            table.boolean("is_system").default(false);
            table.boolean("active").default(true);
            table.timestamps();

            table.check(
                "financial_categories_kind_check",
                col("kind").is_in(["receita", "despesa"]),
            );
            table.check(
                "financial_categories_dre_group_check",
                col("dre_group").is_in([
                    "receita_vendas",
                    "estorno",
                    "outras_receitas",
                    "cmv_estoque",
                    "despesa_operacional",
                ]),
            );
        })
        .await
}
