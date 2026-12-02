use laravel::auth::{Authenticatable, RememberToken, policy};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Admin,
    Gerente,
    OperadorCaixa,
    Estoquista,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Admin => "admin",
            Self::Gerente => "gerente",
            Self::OperadorCaixa => "operador_caixa",
            Self::Estoquista => "estoquista",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Admin => "Administrador",
            Self::Gerente => "Gerente",
            Self::OperadorCaixa => "Operador de Caixa",
            Self::Estoquista => "Estoquista",
        }
    }
}

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: PasswordHash,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[default]
    pub role: Role,
    #[default]
    pub active: bool,
    pub last_login_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl User {
    pub fn is_admin(&self) -> bool {
        self.active && self.role == Role::Admin
    }

    pub fn is_manager_or_above(&self) -> bool {
        self.active && matches!(self.role, Role::Admin | Role::Gerente)
    }

    pub fn has_any_role(&self, roles: &[Role]) -> bool {
        self.active && roles.contains(&self.role)
    }

    pub fn can_use_pos(&self) -> bool {
        self.has_any_role(&[Role::Admin, Role::Gerente, Role::OperadorCaixa])
    }

    pub fn can_cancel_sales(&self) -> bool {
        self.is_manager_or_above()
    }

    pub fn can_manage_catalog(&self) -> bool {
        self.has_any_role(&[Role::Admin, Role::Gerente, Role::Estoquista])
    }

    pub fn can_manage_stock(&self) -> bool {
        self.has_any_role(&[Role::Admin, Role::Gerente, Role::Estoquista])
    }

    pub fn can_manage_purchases(&self) -> bool {
        self.has_any_role(&[Role::Admin, Role::Gerente, Role::Estoquista])
    }

    pub fn can_access_finance(&self) -> bool {
        self.is_manager_or_above()
    }

    pub fn can_edit_credit_limit(&self) -> bool {
        self.is_manager_or_above()
    }

    pub fn can_close_other_cash_session(&self) -> bool {
        self.is_manager_or_above()
    }

    pub fn can_view_audit(&self) -> bool {
        self.is_manager_or_above()
    }

    pub fn can_manage_users(&self) -> bool {
        self.is_admin()
    }

    pub fn can_edit_company_settings(&self) -> bool {
        self.is_admin()
    }
}

pub struct UserPolicy;

#[policy]
impl UserPolicy {
    pub fn view_any(user: &User) -> bool {
        user.is_manager_or_above()
    }

    pub fn view(user: &User, _target: &User) -> bool {
        user.is_manager_or_above()
    }

    pub fn create(user: &User) -> bool {
        user.is_admin()
    }

    pub fn update(user: &User, _target: &User) -> bool {
        user.is_admin()
    }

    pub fn delete(user: &User, target: &User) -> bool {
        user.is_admin() && user.id != target.id
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            email_verified_at: laravel::now(),
            password: "password",
            role: Role::OperadorCaixa,
            active: true,
        })
    }

    pub fn admin(self) -> Self {
        self.state(|user, _| user.role(Role::Admin))
    }

    pub fn gerente(self) -> Self {
        self.state(|user, _| user.role(Role::Gerente))
    }

    pub fn operador_caixa(self) -> Self {
        self.state(|user, _| user.role(Role::OperadorCaixa))
    }

    pub fn estoquista(self) -> Self {
        self.state(|user, _| user.role(Role::Estoquista))
    }

    pub fn inactive(self) -> Self {
        self.state(|user, _| user.active(false))
    }
}
