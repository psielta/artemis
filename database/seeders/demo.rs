use laravel::model::create;

use crate::models::{Role, User};

pub async fn run() -> laravel::Result<()> {
    if User::first_where(User::email.eq("admin@artemis.local"))
        .await?
        .is_none()
    {
        create!(User {
            name: "Carlos Eduardo Mendes",
            email: "admin@artemis.local",
            email_verified_at: laravel::now(),
            password: "artemis123",
            role: Role::Admin,
            active: true,
        })
        .await?;
    }

    Ok(())
}
