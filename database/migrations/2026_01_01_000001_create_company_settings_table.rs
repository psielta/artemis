use laravel::db::{AnyTransaction, col};

pub async fn migrate(tx: &mut AnyTransaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("company_settings", |table| {
            table.id();
            table.string("trade_name").length(160);
            table.string("legal_name").length(160);
            table.string("cnpj").length(18);
            table.string("state_registration").length(32).nullable();
            table.string("phone").length(30).nullable();
            table.string("email").length(120).nullable();
            table.text("address").nullable();
            table.string("city").length(80).nullable();
            table.string("state").length(2).nullable();
            table.string("zip_code").length(10).nullable();
            table.text("receipt_footer");
            table.boolean("allow_negative_stock").default(false);
            table.string("cost_method").length(20).default("weighted_avg");
            table.big_integer("max_operator_discount_bps").default(1000);
            table.integer("default_credit_due_days").default(30);
            table.string("timezone").length(50).default("America/Sao_Paulo");
            table.timestamp("updated_at").use_current();

            table.check(
                "company_settings_cost_method_check",
                col("cost_method").is_in(["weighted_avg", "last_cost"]),
            );
            table.check(
                "company_settings_discount_bps_check",
                col("max_operator_discount_bps").ge(0) & col("max_operator_discount_bps").le(10000),
            );
            table.check(
                "company_settings_credit_due_days_check",
                col("default_credit_due_days").ge(0),
            );
        })
        .await
}
