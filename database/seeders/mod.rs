pub mod demo;

use laravel::db::seeder;

use crate::domain::ledger::finance::ensure_system_categories;
use crate::domain::settings::ensure_company_settings;

pub async fn seed_base() -> laravel::Result<()> {
    ensure_company_settings().await?;
    ensure_system_categories().await?;
    Ok(())
}

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    seed_base().await?;
    demo::run().await?;
    Ok(())
}
