# Nexla Operacional

Plataforma interna de gestão operacional da Nexla. Centraliza projetos, clientes, financeiro, kanban e gestão de tokens de IA.

## Stack

- **React 18** + **TypeScript** — interface
- **Vite 5** — bundler
- **Tailwind CSS 3** — estilização
- **Supabase** — banco de dados (PostgreSQL), autenticação e realtime
- **React Router v7** — roteamento
- **Lucide React** — ícones

## Funcionalidades

| Módulo | Descrição |
|---|---|
| **Dashboard** | Visão geral financeira — saldo, entradas, despesas, projetos |
| **Comercial · Painel** | Meta da semana × realizado (por pessoa e equipe), aderência à régua, mês com projeção, funil com taxas de referência e reuniões da semana; briefing do gestor IA para quem está no gestor |
| **Comercial · Hoje** | Toques do dia em blocos (prioridades do gestor IA, lotes, fora de lote, avulsas), executados em sequência com a mensagem pronta e atalhos de teclado |
| **Comercial · Lotes** | Lotes de prospecção: leads que começam juntos numa terça e recebem cada toque no mesmo dia |
| **Comercial · Buscador** | Busca empresas no Google Places, confere o WhatsApp (Evolution) e traz para a base ou direto para um lote, sem duplicar |
| **Comercial · Pipeline** | O CRM: funil kanban, tabela de toques, agenda e alertas; ganho com plano |
| **Comercial · Segmentos** | Nichos com playbook (dores, objeções, perguntas), mensagens por toque, planos e régua |
| **Comercial · Desempenho** | Por vendedor, por segmento, por lote e resposta por passo da régua |
| **Projetos** | Cadastro e gestão de projetos por cliente |
| **Kanban** | Board de tarefas com drag-and-drop manual |
| **Clientes** | Cadastro de PF/PJ com dados completos |
| **Usuários** | Gestão de usuários com perfis admin/operador |
| **Despesas** | Controle de despesas fixas e avulsas |
| **Mensalidades** | Recorrências mensais por cliente |
| **Entradas de Projetos** | Registro de recebimentos por projeto |
| **Cobranças** | Acompanhamento de cobranças pendentes |
| **Calendário** | Eventos e agenda da equipe |
| **Erros N8N** | Monitor de erros de automações N8N com badge e alerta sonoro |
| **Conversor de Moeda** | Conversão USD ↔ BRL via AwesomeAPI para custo de tokens de IA |

## Roles

- `admin` — acesso completo a todos os módulos
- `operator` — acesso ao Comercial (segmentos só leitura), calendários, ponto, kanban e clientes

## Setup

### Pré-requisitos

- Node.js 18+
- Conta no [Supabase](https://supabase.com)

### Instalação

```bash
npm install
```

### Variáveis de ambiente

Crie um arquivo `.env` na raiz:

```env
VITE_SUPABASE_URL=https://seu-projeto.supabase.co
VITE_SUPABASE_ANON_KEY=sua-anon-key
VITE_SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key
```

### Banco de dados

Execute as migrations na ordem em **Supabase → SQL Editor**:

```
migrations/001_initial_schema.sql
migrations/002_projects.sql
...
migrations/043_radar_limpeza_encerrados.sql
```

> O banco é compartilhado com outros sistemas: veja `AGENTS.md` para as convenções (`nexla_*`).

#### Módulo Comercial

| Arquivo | O que faz |
|---|---|
| `044_comercial_segmentos.sql` | Segmentos, planos e campos de qualificação do lead (classe, cidade, área, Instagram, tratamento, não contatar…) |
| `045_comercial_lotes.sql` | Lotes, resultado do toque, passos só para algumas classes, canal Visita, interação Resposta |
| `046_comercial_templates.sql` | Mensagens prontas de cada toque, com `{{variáveis}}` |
| `049_comercial_buscador_leads.sql` | Buscador de leads: buscas, resultados, descartados, `crm_leads.google_place_id`, etapa "Na base", limite diário e as funções de adicionar / descartar |
| `047_comercial_reunioes_metas.sql` | Reuniões (confirmação D-1/2h, no-show, remarcação), metas da semana e do mês, funções `crm_desempenho`, `crm_realizado_semana` e `crm_respostas_por_passo` |
| `048_comercial_seed_advocacia.sql` | Segmento Advocacia (playbook, planos, régua "Lote Advocacia", mensagens) e funil Prospecção |
| `050_comercial_gestor_ia.sql` | Gestor comercial IA: `crm_briefings`, origem/prioridade/motivo das tarefas, `app_settings.gestor_ia_usuarios` e as funções `crm_resumo_gestor` (leitura) e `crm_publicar_briefing` (escrita) |

Ordem: 044 → 045 → 046 → 048 → 047 → 049 → 050 (a 047 não depende da 048).

**Buscador (049)**: além da migration, publique a Edge Function `nexla-buscador-leads` e cadastre em
Edge Functions › Secrets: `GOOGLE_PLACES_API_KEY`, `EVOLUTION_URL`, `EVOLUTION_APIKEY` e `EVOLUTION_INSTANCE`.
Admin vê a tela; para liberar a outra pessoa: `insert into nexla_tela_acesso (user_id, tela) values ('<uuid>', 'com-buscador');` Plano completo em `docs/PLANO_COMERCIAL.md`.

**Gestor IA (050)**: depois da migration, em Configurações › Gestor comercial IA marque quem recebe o
briefing (ou `update app_settings set gestor_ia_usuarios = array['<uuid>']::uuid[] where id = 1;`).
O Claude usa só `select crm_resumo_gestor(current_date - 1);` e `select crm_publicar_briefing('{...}'::jsonb);`
(formato em `docs/FASE_4_GESTOR_IA.md`). Tarefa para quem não está na lista é recusada.

### Desenvolvimento

```bash
npm run dev
```

Acesse [http://localhost:5173](http://localhost:5173).

### Build

```bash
npm run build
```

## Estrutura

```
src/
├── components/
│   ├── cadastros/       # Clientes, Usuários, Despesas, Mensalidades, etc.
│   ├── crm/             # Pipeline: funil, tabela de toques, agenda, painel do lead, importação, réguas
│   ├── comercial/       # Painel, Hoje (sequência), Lotes, Segmentos, Desempenho, reuniões, metas e mensagens
│   ├── DashboardHome    # Visão geral financeira
│   ├── KanbanBoard      # Board de tarefas
│   ├── Projects         # Gestão de projetos
│   ├── Cobranca         # Cobranças
│   ├── ErrosN8n         # Monitor de erros N8N
│   └── Configuracoes    # Conversor de moeda / configurações do sistema
├── pages/
│   ├── Dashboard.tsx    # Shell principal com sidebar
│   └── LoginPage.tsx    # Autenticação
└── lib/
    ├── supabase.ts      # Cliente Supabase
    ├── auth.ts          # Funções de autenticação
    ├── types.ts         # Interfaces TypeScript
    └── utils.ts         # Formatação de datas e valores BRL
```
