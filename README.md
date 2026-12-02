# Artemis ERP + PDV

Sistema completo de gestão empresarial (**ERP**) com **Frente de Caixa (PDV)** voltado ao varejo brasileiro, construído em **Laravel for Rust** (`laravel-rust 0.1.4`) com interface moderna 100% em PT-BR e aritmética inteira exata (zero floats em cálculos monetários e de estoque).

---

## Stack Tecnológica

- **Backend**: Rust (edition 2024, MSRV 1.99+) + **Laravel for Rust** (`laravel-rust 0.1.4`), sessões autenticadas, políticas `#[policy]` e RBAC em middleware.
- **Frontend**: **Inertia v3** (`@inertiajs/react`), **React 19**, **TypeScript 5.9**, **Tailwind CSS v4**, **Lucide React** e **Vite Plus** (`vp dev` / `vp build` / `vp check`).
- **Banco de Dados**: **SQLite** configurado por padrão (`storage/app/database.sqlite`, zero daemon local) com schema 100% portátil para **PostgreSQL** (`BIGINT` em centavos `_cents` e mili-unidades `_milli`, `VARCHAR` + `CHECK`, partial unique indexes e buscas case-insensitive portáveis).
- **Integridade Contábil e Transacional**:
  - Dinheiro em centavos BRL (`i64`, cálculos em `i128` com arredondamento half-up).
  - Quantidades em mili-unidades (`1 UN = 1000`, `0,250 KG = 250`), validando unidades discretas (`UN`, `CX`) e fracionadas (`KG`, `LT`).
  - Ledger imutável de estoque (`stock_movements`) com atualização atômica condicional, custo médio ponderado/último custo e auditoria (`audit_logs`).

---

## Módulos Implementados

| Módulo | Rotas Principais | Recursos |
| --- | --- | --- |
| **Autenticação & Perfil** | `/login`, `/logout`, `/perfil` | Login com sessão, bloqueio de usuários inativos, atualização de dados e troca de senha |
| **Dashboard Executivo** | `/dashboard` | Visão adaptada por perfil (`admin`/`gerente`, `operador_caixa`, `estoquista`), KPIs em `R$`, gráfico de faturamento (14d), meios de pagamento, Top 10 produtos, alertas de estoque e vencimentos |
| **Catálogo** | `/categorias`, `/produtos`, `/clientes`, `/fornecedores` | CRUD completo, SKU/EAN únicos, margem calculada em bps, PF/PJ com limite de crediário e saldo em aberto, soft-inactivation |
| **Controle de Estoque** | `/estoque` | KPIs de inventário, filtros de estoque baixo/zerado, histórico auditável de `stock_movements` e movimentação manual (`entrada`, `saida`, `ajuste`) com motivo obrigatório |
| **PDV (Frente de Caixa)** | `/pdv` | Modo tela cheia com sidebar colapsável, omnibox por EAN/SKU/nome, grade por categoria, desconto por item/global com teto do operador, pagamento misto (Dinheiro com troco, PIX, Débito, Crédito 1x–12x, Crediário com validação de limite) e **Cupom Não-Fiscal 80mm** imprimível |
| **Gestão de Caixa** | `/caixa`, `/caixa/sessoes/{id}` | Terminais (`CX-01`, `CX-02`), abertura/fechamento exclusivo por terminal e operador, suprimento, sangria com validação de saldo em gaveta e conferência de quebra de caixa |
| **Vendas & Estorno** | `/vendas`, `/vendas/{id}`, `/vendas/{id}/cupom` | Histórico filtrável, detalhe completo com custo/margem, reimpressão de cupom térmico 80mm e cancelamento/estorno idempotente com recomposição de estoque e estorno financeiro |
| **Compras** | `/compras`, `/compras/nova`, `/compras/{id}` | Pedidos em rascunho/enviado, preview de atualização de custo médio ponderado, recebimento atômico gerando entrada em estoque e contas a pagar |
| **Financeiro & DRE** | `/financeiro/contas-pagar`, `/financeiro/contas-receber`, `/financeiro/categorias`, `/financeiro/fluxo-caixa`, `/financeiro/dre` | Contas a pagar/receber parceladas, baixa atômica, detecção dinâmica de atraso, categorias gerenciais, Fluxo de Caixa (realizado + previsto) e DRE Gerencial por competência |
| **Administração** | `/usuarios`, `/configuracoes`, `/auditoria` | Gestão de usuários/perfis com proteção ao último admin, configurações da empresa e políticas de operação, e trilha completa de auditoria com inspeção de metadados |

---

## Atalhos do PDV (`/pdv`)

- **`F2`**: foca a omnibox de leitura de código de barras/SKU/nome.
- **`qtd*EAN` + `Enter`**: adiciona múltiplas unidades ou peso diretamente (ex.: `2*7894900011517`, `0,350*789...`).
- **`F8`**: foca/abre o desconto global da venda (respeitando o teto `max_operator_discount_bps` para operadores).
- **`F4`**: abre o modal de pagamento (atalhos numéricos **`1`** Dinheiro, **`2`** PIX, **`3`** Débito, **`4`** Crédito, **`5`** Crediário).
- **`ESC`**: limpa/cancela ação ou fecha modal ativo.

---

## Contas de Demonstração (Seed Idempotente)

Após executar `laravel migrate:fresh --seed`, o banco fica populado com **Artemis Mercado & Variedades Ltda** (18 tabelas com 14 dias de histórico, 24 produtos, 16 vendas, 3 compras, caixa `CX-01` aberto para a operadora, `CX-02` livre e financeiro populado).

**Senha padrão de todas as contas demo:** `artemis123`

| Perfil | Usuário | E-mail | Escopo Principal |
| --- | --- | --- | --- |
| **Administrador** (`admin`) | Carlos Eduardo Mendes | `admin@artemis.local` | Acesso total (inclui usuários, configurações, auditoria, estornos e fechamento de terceiros) |
| **Gerente** (`gerente`) | Fernanda Lima | `gerente@artemis.local` | Operação completa, Dashboard, Financeiro, DRE, Auditoria, estornos e limite de crédito; leitura em Usuários/Configurações |
| **Operador de Caixa** (`operador_caixa`) | Mariana Costa | `caixa@artemis.local` | PDV, abertura/fechamento do próprio caixa, vendas próprias, consulta de catálogo/estoque e cadastro básico de clientes |
| **Estoquista** (`estoquista`) | Rafael Oliveira | `estoque@artemis.local` | Dashboard (estoque), Categorias, Produtos, Fornecedores, movimentação/ajuste de estoque e Compras |

---

## Como Executar Localmente

Certifique-se de ter Rust (`~/.cargo/bin`), Laravel CLI (`~/.laravel/bin`) e Node.js 22+ no `PATH`:

```bash
export PATH="$HOME/.cargo/bin:$HOME/.laravel/bin:$PATH"
```

### 1. Configurar ambiente e dependências

```bash
cp -n .env.example .env
mkdir -p storage/app
npm install
```

### 2. Criar banco SQLite e popular dados de demonstração

```bash
laravel migrate:fresh --seed
```

> O seeder (`database/seeders/demo.rs`) é 100% idempotente: rodar `laravel db:seed` novamente preserva todas as contagens sem duplicatas.

### 3. Build dos assets e execução do servidor

**Modo desenvolvimento (backend + Vite HMR):**
```bash
npm run dev
# ou via CLI:
laravel dev
```

**Modo servidor compilado (com build de produção do frontend):**
```bash
npm run build
cargo run -- serve --host 127.0.0.1 --port 8000
```

Acesse `http://127.0.0.1:8000` (redireciona automaticamente para `/login` ou `/dashboard`).

---

## Comandos de Verificação e Qualidade

```bash
# Suite completa de testes (unitários + integração HTTP/DB/RBAC/PDV/Compras/Financeiro/Seed)
cargo test

# Lint Rust estrito (zero warnings)
cargo clippy --all-targets -- -D warnings

# Verificação de tipos TypeScript
npm run types:check

# Lint e formatação frontend (Vite Plus)
npm run check

# Build de produção do frontend
npm run build

# Listar todas as rotas registradas
laravel route:list
```
