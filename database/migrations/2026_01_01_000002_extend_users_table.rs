use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("role").length(24).default("operador_caixa");
            table.boolean("active").default(true);
            table.timestamp("last_login_at").nullable();

            table.check(
                "users_role_check",
                col("role").is_in(["admin", "gerente", "operador_caixa", "estoquista"]),
            );
            table.index(["role"]);
            table.index(["active"]);
        })
        .await
}
