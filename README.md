<h1 align="center">Artemis</h1>

<p align="center">
  <strong>Sistema completo de gestão empresarial (ERP) e Frente de Caixa (PDV) para o varejo brasileiro, construído com Laravel for Rust, Inertia v3 e React 19.</strong>
</p>

<p align="center">
  <img alt="Rust 2024" src="https://img.shields.io/badge/Rust-edition%202024-000000?logo=rust&logoColor=white" />
  <img alt="Laravel for Rust" src="https://img.shields.io/badge/Laravel%20for%20Rust-0.1.4-FF2D20?logo=laravel&logoColor=white" />
  <img alt="Inertia v3 + React 19" src="https://img.shields.io/badge/Inertia%20v3%20%2B%20React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?logo=tailwindcss&logoColor=white" />
  <img alt="SQLite / PostgreSQL" src="https://img.shields.io/badge/SQLite%20%2F%20PostgreSQL-port%C3%A1vel-003B57?logo=sqlite&logoColor=white" />
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-green" />
</p>

**Artemis** é uma aplicação full-stack de portfólio que reúne a operação completa de um **ERP + PDV de varejo** — do caixa de atendimento com atalhos de teclado e cupom térmico 80mm até controle de estoque por ledger imutável, compras com custo médio ponderado, contas a pagar/receber, fluxo de caixa e DRE gerencial — construída sobre o recém-lançado **[Laravel for Rust](https://laravel.com)** (`laravel-rust 0.1.4`), com interface 100% em PT-BR e aritmética inteira exata (zero floats em cálculos monetários e de estoque).

> Na mitologia grega, Ártemis simboliza foco e precisão — aqui, precisão contábil absoluta em centavos inteiros para a rotina real do varejo.

---

## Interface & Capturas de Tela

### Dashboard Executivo

Visão gerencial adaptada ao perfil autenticado, com KPIs em `R$`, margem bruta sobre CMV, contas vencidas/a vencer, alertas de reposição, caixas abertos em tempo real, faturamento dos últimos 14 dias e participação líquida por meio de pagamento.

![Dashboard Executivo do Artemis ERP](docs/screenshots/02-dashboard.png)

### PDV — Frente de Caixa (`CX-01`)

Operação em tela cheia com sidebar colapsável, omnibox (`F2`) com suporte a `qtd*código` (ex.: `2*7894900011517`), grade de produtos filtrável por categoria, vínculo de cliente com limite de crediário disponível e desconto controlado por teto de perfil.

![PDV Frente de Caixa do Artemis](docs/screenshots/04-pdv-cart.png)

### Fluxos Operacionais, Estoque & DRE

| Cupom Não-Fiscal 80mm (Pagamento Misto + Troco) | Controle de Estoque & Ledger Imutável |
| :---: | :---: |
| ![Cupom Não-Fiscal 80mm](docs/screenshots/05-cupom-nao-fiscal.png) | ![Controle de Estoque](docs/screenshots/03-estoque.png) |
| **DRE Gerencial por Competência (Análise Vertical)** | **Login & Acesso Rápido por Perfil RBAC** |
| ![DRE Gerencial Simplificado](docs/screenshots/06-dre.png) | ![Tela de Login](docs/screenshots/01-login.png) |

---

## Módulos Implementados

| Módulo | Rotas Principais | Recursos |
| --- | --- | --- |
| **Autenticação & Perfil** | `/login`, `/logout`, `/perfil` | Sessões autenticadas no banco, bloqueio imediato de usuários inativos, edição de perfil e troca segura de senha |
| **Dashboard Executivo** | `/dashboard` | Painel adaptado por perfil (`admin`/`gerente`, `operador_caixa`, `estoquista`), KPIs em `R$`, faturamento (14d), meios de pagamento, Top 10 produtos, alertas de estoque e vencimentos |
| **Catálogo** | `/categorias`, `/produtos`, `/clientes`, `/fornecedores` | CRUD completo com SKU/EAN únicos, margem calculada em basis points (`bps`), clientes PF/PJ com limite de crediário e saldo em aberto, e inativação segura (soft-inactivation) |
| **Controle de Estoque** | `/estoque` | KPIs de inventário a custo, filtros de estoque baixo/zerado, unidades discretas (`UN`, `CX`) e fracionadas (`KG`, `LT`), histórico imutável (`stock_movements`) e movimentação manual com motivo obrigatório |
| **PDV (Frente de Caixa)** | `/pdv` | Tela cheia com atalhos `F2`/`F4`/`F8`/`ESC`, parser `qtd*EAN`, desconto por item/global com teto do operador, pagamento misto (Dinheiro com troco, PIX, Débito, Crédito 1x–12x, Crediário com checagem de limite) e **Cupom Não-Fiscal 80mm** imprimível (`@media print`) |
| **Gestão de Caixa** | `/caixa`, `/caixa/sessoes/{id}` | Terminais (`CX-01`, `CX-02`), abertura exclusiva por terminal/operador, suprimento, sangria com validação de saldo em gaveta e fechamento com apuração de quebra de caixa |
| **Vendas & Estorno** | `/vendas`, `/vendas/{id}`, `/vendas/{id}/cupom` | Histórico filtrável, detalhamento com custo e margem real, reimpressão do cupom térmico 80mm e cancelamento/estorno idempotente com recomposição de estoque e estorno financeiro |
| **Compras** | `/compras`, `/compras/nova`, `/compras/{id}` | Pedidos em rascunho/enviado, prévia de recálculo do **custo médio ponderado**, recebimento atômico gerando entrada no ledger de estoque e títulos a pagar |
| **Financeiro & DRE** | `/financeiro/contas-pagar`, `/financeiro/contas-receber`, `/financeiro/categorias`, `/financeiro/fluxo-caixa`, `/financeiro/dre` | Contas a pagar/receber parceladas (sem perda de centavos), baixa atômica, atraso dinâmico, categorias gerenciais, Fluxo de Caixa (realizado + previsto) e **DRE Gerencial** por competência com análise vertical |
| **Administração & Auditoria** | `/usuarios`, `/configuracoes`, `/auditoria` | Gestão de usuários nos 4 perfis RBAC com proteção ao último administrador, políticas operacionais da empresa e trilha completa em `audit_logs` |

---

## Destaques de Engenharia

- **Aritmética inteira exata (zero floats)**: valores monetários armazenados em centavos BRL (`i64`, colunas `*_cents`), quantidades em mili-unidades (`i64`, `1 UN = 1000`, `0,250 KG = 250`), percentuais em basis points (`bps`, `100% = 10_000`) e cálculos intermediários em `i128` com arredondamento *half-up* (`src/domain/money.rs`).
- **Integridade transacional & idempotência**: vendas, estornos, fechamentos de caixa, recebimentos de compra e baixas financeiras executam em transações SQL atômicas. Transições de estado utilizam `UPDATE ... WHERE status = ...` com verificação de `rows_affected == 1` (optimistic locking), impedindo dupla finalização ou estorno duplicado.
- **Ledger imutável de estoque**: toda alteração de saldo passa exclusivamente por `domain::ledger::stock::record_movement`, respeitando a política configurável de bloqueio de estoque negativo e registrando saldo anterior, variação e saldo resultante em `stock_movements`.
- **SQLite zero-config com schema portátil para PostgreSQL**: roda localmente sem daemon externo (`storage/app/database.sqlite`), mas as **18 tabelas de domínio** (21 migrations) seguem rigorosamente convenções compatíveis com PostgreSQL (`BIGINT`, `VARCHAR` + `CHECK`, partial unique indexes e buscas case-insensitive portáveis).
- **RBAC server-side & proteção de domínio**: 4 perfis (`admin`, `gerente`, `operador_caixa`, `estoquista`) aplicados em middleware (`ensure_active_user`, `ensure_role`) e políticas `#[policy]`, nunca dependendo apenas da ocultação visual no frontend.
- **Qualidade validada ponta a ponta**: **72 rotas** web/ERP registradas, **31 testes automatizados em Rust** (unitários + integração HTTP/DB/RBAC/PDV/Compras/Financeiro/Seed) e **8 fluxos E2E** validados em Chromium real.

---

## Arquitetura

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    Browser (Inertia v3 + React 19)                      │
│  AppLayout · PDV (F2/F4/F8/ESC) · Cupom 80mm · Gráficos · Tailwind v4   │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTP / Inertia XHR + CSRF
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                Laravel for Rust 0.1.4 (src/app.rs)                      │
│  Sessões DB · HandleInertiaRequests · RBAC (ensure_active / ensure_role)│
│  72 Rotas ERP/PDV (src/routes/*) → Handlers Resource-Oriented           │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      Camada de Domínio (src/domain/)                    │
│  money.rs (i64/i128) · rbac.rs · codes.rs · settings.rs                 │
│  ledger/{stock.rs, finance.rs, audit.rs}                                │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ Transações Atômicas + Optimistic Lock
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│             SQLite (dev/demo) · Schema 100% Portátil PostgreSQL         │
│  18 tabelas de domínio (catálogo, estoque, caixa, vendas, compras, fin.)│
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Stack Tecnológica

### Backend

- **Rust** (edition 2024, MSRV 1.99+)
- **Laravel for Rust** (`laravel-rust 0.1.4`) — roteamento, sessões em banco, validação `Valid<T>`, políticas `#[policy]`, migrations e CLI
- **Tokio**, **Serde**, **Thiserror**, **Tracing** e **Mimalloc**

### Frontend

- **Inertia v3** (`@inertiajs/react`)
- **React 19** + **TypeScript 5.9** (`strict`)
- **Tailwind CSS v4** (`@tailwindcss/vite`)
- **Lucide React** para iconografia
- **Vite Plus** (`vp dev` / `vp build` / `vp check`)

### Banco de Dados & Qualidade

- **SQLite** configurado por padrão (`storage/app/database.sqlite`, zero setup local) com portabilidade total para **PostgreSQL**
- **`#[laravel::test]`** para testes de integração HTTP/DB/RBAC e testes unitários em Rust
- **Clippy** (`-D warnings`), **`rustfmt`**, **`tsc --noEmit`** e **`vp check`**

---

## Estrutura do Repositório

```text
artemis/
|-- README.md
|-- AGENTS.md                      # Guia principal e invariantes para agentes de IA
|-- CLAUDE.md                      # Ponto de entrada compacto para Claude Code
|-- llms.txt                       # Índice enxuto para ferramentas e agentes de IA
|-- Cargo.toml                     # Dependências Rust (laravel-rust 0.1.4)
|-- package.json                   # Frontend Inertia + React 19 + Vite Plus
|-- src/
|   |-- app.rs                     # Bootstrap da aplicação, middleware e rotas
|   |-- domain/                    # Regras puras e serviços transacionais
|   |   |-- money.rs               # Aritmética inteira i64/i128 half-up e parcelas
|   |   |-- rbac.rs                # Middlewares de perfil e usuário ativo
|   |   |-- codes.rs               # Códigos sequenciais (VND-, CMP-, CX-)
|   |   |-- settings.rs            # Políticas e dados da empresa
|   |   `-- ledger/                # stock.rs, finance.rs, audit.rs
|   |-- models/                    # 10 módulos de modelos e policies
|   |-- routes/                    # 72 rotas ERP/PDV organizadas por domínio
|   `-- http/
|       |-- handlers/              # Handlers resource-oriented por módulo
|       `-- middleware/            # HandleInertiaRequests (props globais)
|-- database/
|   |-- migrations/                # 21 migrations (3 base + 18 domínio ERP/PDV)
|   `-- seeders/demo.rs            # Seed idempotente realista (14 dias de operação)
|-- resources/js/
|   |-- components/                # UI base (MoneyInput, QtyInput, Modal) + PDV + Fin.
|   |-- layouts/AppLayout.tsx      # Navegação lateral filtrada por RBAC
|   |-- lib/format.ts              # Formatação pt-BR (R$, datas, unidades)
|   `-- pages/                     # Páginas Inertia (Dashboard, PDV, Caixa, Estoque, DRE...)
|-- tests/                         # 6 suítes #[laravel::test] (31 testes no total)
|-- docs/
|   |-- screenshots/               # Capturas 1440×900 da aplicação real
|   `-- ai/                        # Documentação modular para agentes de IA
`-- .agents/skills/                # 7 skills oficiais de Laravel for Rust
```

---

## Atalhos do PDV (`/pdv`)

| Atalho | Ação |
| --- | --- |
| `F2` | Foca a omnibox de busca por código de barras (EAN), SKU ou nome |
| `qtd*EAN` + `Enter` | Lança múltiplas unidades ou peso direto no carrinho (ex.: `2*7894900011517`, `0,350*789...`) |
| `F8` | Foca o campo de desconto global da venda (respeitando o teto do perfil operador) |
| `F4` | Abre o modal de pagamento (atalhos **`1`** Dinheiro, **`2`** PIX, **`3`** Débito, **`4`** Crédito, **`5`** Crediário) |
| `ESC` | Fecha o modal ativo ou limpa a ação/carrinho em foco |

---

## Contas de Demonstração (Seed Idempotente)

Após rodar `migrate:fresh --seed`, o banco é populado com a empresa fictícia **Artemis Mercado & Variedades Ltda** (14 dias de histórico operacional, 24 produtos, 16 vendas, 3 compras, caixa `CX-01` aberto para a operadora, terminal `CX-02` disponível e financeiro/DRE populados).

**Senha padrão de todas as contas de demonstração:** `artemis123`

| Perfil | Usuário | E-mail | Escopo Principal |
| --- | --- | --- | --- |
| **Administrador** (`admin`) | Carlos Eduardo Mendes | `admin@artemis.local` | Acesso total (usuários, configurações, auditoria, estornos e fechamento de terceiros) |
| **Gerente** (`gerente`) | Fernanda Lima | `gerente@artemis.local` | Operação completa, Dashboard, Financeiro, DRE, Auditoria, estornos e limite de crédito |
| **Operador de Caixa** (`operador_caixa`) | Mariana Costa | `caixa@artemis.local` | PDV, abertura/fechamento do próprio caixa, vendas próprias, consulta de catálogo/estoque e cadastro de clientes |
| **Estoquista** (`estoquista`) | Rafael Oliveira | `estoque@artemis.local` | Dashboard de estoque, Categorias, Produtos, Fornecedores, movimentações/ajustes de estoque e Compras |

---

## Como Executar Localmente

### Pré-requisitos

- **Rust** (MSRV `1.99+`, edition `2024`) via `rustup`
- **Node.js** `22.18+` (ou `24.11+`) e `npm`
- **Laravel CLI** (`~/.laravel/bin`, opcional — todos os comandos também funcionam via `cargo run -- <comando>`)

```bash
export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"
```

### 1. Clonar, configurar `.env` e instalar dependências

```bash
git clone https://github.com/psielta/artemis.git
cd artemis
cp -n .env.example .env
mkdir -p storage/app
npm install
```

### 2. Criar o banco SQLite e popular o ambiente de demonstração

```bash
laravel migrate:fresh --seed
# ou sem a CLI global:
cargo run -- migrate:fresh --seed
```

> O seeder (`database/seeders/demo.rs`) é **100% idempotente**: executar `db:seed` novamente preserva todas as contagens sem criar duplicatas.

### 3. Executar a aplicação

**Modo desenvolvimento (backend Rust + fila + Vite HMR):**

```bash
npm run dev
# ou:
laravel dev
```

**Modo build de produção (assets compilados + servidor local):**

```bash
npm run build
cargo run -- serve --host 127.0.0.1 --port 8000
```

Acesse **`http://127.0.0.1:8000`** (redireciona automaticamente para `/login` ou `/dashboard`). Na tela de login, basta clicar em qualquer perfil de demonstração no painel lateral para preencher as credenciais.

---

## Validação & Testes

```bash
# Suíte completa de testes Rust (31 testes: 26 integração #[laravel::test] + 5 unitários monetários)
cargo test

# Lint Rust estrito (zero warnings)
cargo clippy --all-targets -- -D warnings

# Formatação Rust
cargo fmt --check

# Verificação de tipos TypeScript
npm run types:check

# Lint e formatação frontend (Vite Plus)
npm run check

# Build de produção do frontend
npm run build

# Listar todas as rotas registradas (72 rotas web/ERP)
laravel route:list
```

Além dos **31 testes automatizados em Rust**, os fluxos críticos de ponta a ponta (login por perfil, dashboard, cadastro de produto + ajuste de estoque, abertura/operação de PDV com `qtd*EAN` + pagamento misto + troco + cupom 80mm, compra com custo médio ponderado, baixa financeira, DRE gerencial e controle RBAC) foram validados em **8 fluxos E2E com Chromium real**.

---

## Documentação para Agentes de IA

Este repositório foi estruturado para ser **AI-agent ready**, permitindo que agentes de código (Antigravity, Claude Code, Codex, Cursor, GitHub Copilot) entendam e evoluam o sistema sem violar invariantes contábeis, de estoque ou de RBAC:

- [`AGENTS.md`](AGENTS.md) — Regras do projeto, mapa do repositório, invariantes obrigatórias e checklist de verificação.
- [`CLAUDE.md`](CLAUDE.md) — Ponto de entrada rápido para sessões com Claude Code.
- [`llms.txt`](llms.txt) — Índice compacto legível por máquina apontando para os documentos-chave.
- [`docs/ai/README.md`](docs/ai/README.md) — Guia de onboarding para agentes por tipo de tarefa, com referências detalhadas em:
  - [`docs/ai/ARCHITECTURE.md`](docs/ai/ARCHITECTURE.md) — Ciclo de requisição, 72 rotas e props globais Inertia.
  - [`docs/ai/DOMAIN_INVARIANTS.md`](docs/ai/DOMAIN_INVARIANTS.md) — Fórmulas contábeis, máquinas de estado e matriz RBAC.
  - [`docs/ai/SCHEMA_AND_SEAMS.md`](docs/ai/SCHEMA_AND_SEAMS.md) — 18 tabelas de domínio e assinaturas verificadas da camada `src/domain/`.
  - [`docs/ai/FRONTEND_AND_PDV.md`](docs/ai/FRONTEND_AND_PDV.md) — Convenções Inertia v3/React 19/Tailwind v4, atalhos do PDV e impressão 80mm.
  - [`docs/ai/TESTING_AND_WORKFLOW.md`](docs/ai/TESTING_AND_WORKFLOW.md) — Padrões de `#[laravel::test]`, idempotência de seed e playbook de novos módulos.
- [`.agents/skills/`](.agents/skills/) — 7 skills oficiais do framework Laravel for Rust (roteamento, modelos/migrations, validação, autenticação/policies, filas/workflows, testes e Inertia frontend).

---

## Notas de Portfólio

Este projeto foi construído para demonstrar:

- Arquitetura full-stack moderna com **Laravel for Rust** + **Inertia v3** + **React 19** sem camada REST redundante.
- Modelagem financeira e de inventário rigorosa (aritmética inteira `i64`/`i128`, ledger imutável, custo médio ponderado e DRE gerencial).
- UX focada em operação real de varejo (PDV rápido via teclado, pagamento misto, troco automático e cupom térmico 80mm).
- Controle de acesso multi-perfil (RBAC) aplicado no servidor, trilha de auditoria e base pronta para colaboração humano + agentes de IA.

## Licença

[MIT](LICENSE.md) — Desenvolvido por [Mateus Salgueiro (@psielta)](https://github.com/psielta) · [mateussalgueiro.com.br](https://mateussalgueiro.com.br)
