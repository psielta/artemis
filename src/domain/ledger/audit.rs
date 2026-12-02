use laravel::model::create;

use crate::models::AuditLog;

pub struct AuditCmd {
    pub user_id: Option<i64>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: Option<i64>,
    pub summary: String,
    pub metadata: Option<serde_json::Value>,
    pub ip_address: Option<String>,
}

pub async fn record_audit(cmd: AuditCmd) -> laravel::Result<AuditLog> {
    let metadata_json = cmd.metadata.map(|val| serde_json::to_string(&val)).transpose()?;

    let log = create!(AuditLog {
        user_id: cmd.user_id,
        action: cmd.action,
        entity_type: cmd.entity_type,
        entity_id: cmd.entity_id,
        summary: cmd.summary,
        metadata_json,
        ip_address: cmd.ip_address,
        created_at: laravel::now().timestamp(),
    })
    .await?;

    Ok(log)
}
