use laravel::auth::policy;
use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;

use crate::models::User;

#[model]
pub struct AuditLog {
    pub id: i64,
    pub user_id: Option<i64>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<i64>,
    pub summary: String,
    pub metadata_json: Option<String>,
    pub ip_address: Option<String>,
    #[default]
    pub created_at: Timestamp,

    #[belongs_to]
    pub user: BelongsTo<Option<User>>,
}

pub struct AuditLogPolicy;

#[policy]
impl AuditLogPolicy {
    pub fn view_any(user: &User) -> bool {
        user.can_view_audit()
    }
}
