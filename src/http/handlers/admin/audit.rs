use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::time::civil::Date;
use serde::Serialize;

use crate::domain::settings::current_company_settings;
use crate::models::AuditLog;

#[laravel::query]
#[derive(Serialize)]
pub struct AuditFilters {
    pub user_id: Option<i64>,
    pub action: Option<String>,
    pub entity_type: Option<String>,
    pub search: Option<String>,
    pub date_from: Option<Date>,
    pub date_to: Option<Date>,
}

#[derive(Serialize, db::FromRow)]
struct AuditUserOption {
    id: i64,
    name: String,
    email: String,
}

pub async fn index(Query(filters): Query<AuditFilters>) -> laravel::Result<Page> {
    let settings = current_company_settings().await?;
    let tz = settings.timezone;

    let mut query = AuditLog::query().with(AuditLog::user);

    if let Some(user_id) = filters.user_id {
        query = query.filter(AuditLog::user_id.eq(user_id));
    }

    if let Some(action) = filters.action.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        query = query.filter(AuditLog::action.eq(action));
    }

    if let Some(entity_type) = filters.entity_type.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        query = query.filter(AuditLog::entity_type.eq(entity_type));
    }

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pattern = format!("%{}%", escape_like(search));
        query = query.filter(db::raw!(
            "(LOWER(summary) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(action) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(entity_type) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(COALESCE(metadata_json, '')) LIKE LOWER({pattern}) ESCAPE '!'
              OR LOWER(COALESCE(ip_address, '')) LIKE LOWER({pattern}) ESCAPE '!')"
        ));
    }

    if let Some(from) = filters.date_from
        && let Ok(zdt) = from.at(0, 0, 0, 0).in_tz(&tz)
    {
        query = query.filter(AuditLog::created_at.ge(zdt.timestamp()));
    }

    if let Some(to) = filters.date_to
        && let Ok(zdt) = to.at(23, 59, 59, 999_999_000).in_tz(&tz)
    {
        query = query.filter(AuditLog::created_at.le(zdt.timestamp()));
    }

    let logs = query
        .order_by(AuditLog::created_at.desc())
        .order_by(AuditLog::id.desc())
        .paginate(20)
        .await?
        .with_query_string();

    let users = db::query!("SELECT id, name, email FROM users ORDER BY name ASC")
        .select_as::<AuditUserOption>()
        .await?;

    let actions = db::query!("SELECT DISTINCT action FROM audit_logs ORDER BY action ASC")
        .select_as::<String>()
        .await?;

    let entity_types = db::query!("SELECT DISTINCT entity_type FROM audit_logs ORDER BY entity_type ASC")
        .select_as::<String>()
        .await?;

    Ok(inertia::render(
        "Admin/Audit/Index",
        props! {
            logs,
            filters,
            users,
            actions,
            entity_types,
        },
    ))
}

fn escape_like(term: &str) -> String {
    term.replace('!', "!!").replace('%', "!%").replace('_', "!_")
}
