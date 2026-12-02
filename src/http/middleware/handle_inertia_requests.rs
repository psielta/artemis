use laravel::inertia::{self, Props, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::domain::settings::current_company_settings;
use crate::models::{Role, User};

#[derive(Serialize)]
struct AuthUserProp {
    id: i64,
    name: String,
    email: String,
    role: Role,
    active: bool,
}

#[derive(Serialize)]
struct AuthProp {
    user: Option<AuthUserProp>,
}

#[derive(Serialize)]
struct CompanyProp {
    trade_name: String,
    legal_name: String,
    cnpj: String,
    receipt_footer: String,
    allow_negative_stock: bool,
    max_operator_discount_bps: i64,
    default_credit_due_days: i32,
    timezone: String,
}

#[derive(Serialize)]
struct FlashProp {
    toast: Option<String>,
    error: Option<String>,
}

pub struct HandleInertiaRequests;

impl inertia::Middleware for HandleInertiaRequests {
    async fn share(&self, request: &Request) -> laravel::Result<Props> {
        let user: Option<User> = request.user().await?;
        let auth_user = user.map(|u| AuthUserProp {
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role,
            active: u.active,
        });

        let settings = current_company_settings().await?;
        let company = CompanyProp {
            trade_name: settings.trade_name,
            legal_name: settings.legal_name,
            cnpj: settings.cnpj,
            receipt_footer: settings.receipt_footer,
            allow_negative_stock: settings.allow_negative_stock,
            max_operator_discount_bps: settings.max_operator_discount_bps,
            default_credit_due_days: settings.default_credit_due_days,
            timezone: settings.timezone,
        };

        let session = request.session().ok();
        let flash = FlashProp {
            toast: session
                .as_ref()
                .and_then(|s| s.get::<String>("toast").or_else(|| s.get::<String>("status"))),
            error: session.as_ref().and_then(|s| s.get::<String>("error")),
        };

        Ok(props! {
            name => laravel::config().app.name.clone(),
            auth => AuthProp { user: auth_user },
            company => company,
            flash => flash,
        })
    }

    fn error_page(&self) -> Option<&str> {
        Some("Error")
    }
}
