# Plano · Módulo Comercial do Nexla Operacional

> Especificação para o Claude Code implementar no repositório `nexla-ia/nexla-operacional`.
> Base: o código atual (commit `fab9d04`) e o *Plano Comercial Nexla 2027* + *Plano de Ação · Advocacia*.
> Entregar em **3 fases**, cada uma num PR separado. Não começar a fase seguinte sem a anterior aprovada.

---

## 0. Como usar este arquivo

Cole no Claude Code, dentro do repositório, uma fase por vez:

```
Leia o arquivo docs/PLANO_COMERCIAL.md inteiro. Implemente APENAS a Fase 1.
Siga os padrões do código existente em src/components/crm e das migrations 037/038.
Antes de codar, me mostre a lista de arquivos que vai criar/alterar e as migrations.
Ao final, rode `npm run build` e `npm run lint` e corrija tudo.
```

(Salve este arquivo como `docs/PLANO_COMERCIAL.md` no repo antes.)

---

## 1. Antes de tudo: corrigir o CLAUDE.md / AGENTS.md

Hoje o `CLAUDE.md` aponta para o `AGENTS.md`, que diz *"This is NOT the Next.js you know… leia node_modules/next/dist/docs"*. **O projeto não é Next.js**: é React 18 + Vite 5 + Tailwind 3 + Supabase + React Router 7. Essa instrução vai confundir o Claude Code.

**Tarefa 0 (dentro da Fase 1):** reescrever o `AGENTS.md` com o contexto real:

- Stack: React 18, TypeScript, Vite 5, Tailwind 3 (tema escuro, slate + indigo), lucide-react, Supabase JS direto nos componentes (sem react-query, sem estado global).
- Banco: migrations SQL numeradas em `migrations/NNN_nome.sql`, idempotentes (`create table if not exists`, `drop policy if exists` antes de `create policy`), aplicadas à mão no SQL Editor do Supabase.
- Padrões de tabela: `uuid_generate_v4()`, `user_id` + trigger `public.set_user_id()`, `updated_at` + trigger `public.set_updated_at()`, RLS `auth.uid() is not null`.
- Componentes de tela ficam em `src/components/<modulo>/`. Menu lateral em `src/pages/Dashboard.tsx` (`NAV`, `operatorNav`, `SECTION_LABELS` e o `switch` de seções).
- Telas devem continuar funcionando se uma migration nova ainda não foi aplicada (ver o padrão `cadenciaOk` / `migrationPending` em `crm/CRM.tsx`).
- Textos da interface em português do Brasil.

> **Nota de implementação (dez/2026):** desde a migração para o banco Supabase compartilhado (`ee2a60c`), os nomes reais são `public.nexla_set_user_id()`, `public.nexla_set_updated_at()` e RLS `public.nexla_is_member()` (escrita só de admin: `public.nexla_is_admin()`). O `AGENTS.md` e as migrations novas seguem esses nomes, não os desta seção.

---

## 2. O que já existe (não reescrever, reaproveitar)

| Peça | Onde | Serve para |
|---|---|---|
| Funis e etapas | `crm_funnels`, `crm_stages` | Board kanban de vendas |
| Leads | `crm_leads` | Nome, empresa, telefone, origem, temperatura, valor, valor recorrente, tags, responsável, status, motivo de perda |
| Histórico | `crm_interactions` | Toda ligação, WhatsApp, reunião, proposta, mudança de etapa |
| Tarefas | `crm_tasks` | Toques com data, canal, vínculo com a régua |
| Réguas | `crm_cadences`, `crm_cadence_steps` | Sequência de toques com `dia_offset` que vira tarefas |
| Telas | `crm/CRM.tsx` (views: Funil, Pipeline, Agenda, Alertas, Desempenho), `LeadPanel`, `ImportarModal`, `CadenciaModal` | Operação atual |
| Importação | `crm/planilha.ts` | CSV/colagem com adivinhação de colunas (Instagram hoje vai para `observacoes`) |
| Propostas | `proposals` | Setup + mensalidade |

**O que falta para o plano comercial:**

1. **Segmento** como entidade (hoje é só tag), para comparar qual nicho rende mais.
2. **Lote** (coorte de prospecção): 60 leads que começam juntos numa terça e recebem cada toque no mesmo dia.
3. **Playbook por segmento**: mensagem pronta de cada toque, com variáveis, dores, objeções e link da demo.
4. **Execução em lote**: tela para disparar dezenas de toques seguidos, rápido, sem abrir lead por lead.
5. **Respostas e reuniões** como eventos medidos (respondeu, reunião marcada, realizada, no-show).
6. **Metas semanais** por pessoa e da equipe, com o realizado calculado sozinho.
7. **Desempenho por segmento e por lote**: taxa de resposta, reunião, fechamento e ticket médio.
8. Campos de qualificação no lead: cidade, área de atuação, Instagram, classe A/B/C, anuncia (sim/não), não contatar.

---

## 3. Novo menu "Comercial"

Substituir a folha solta `CRM` por um grupo no `NAV` (admin) e no `operatorNav` (operador):

```
Comercial (ícone Target)
├── Painel        → metas da semana × realizado, funil do mês, ranking   (id: com-painel)
├── Hoje          → execução em lote dos toques do dia                    (id: com-hoje)
├── Lotes         → criar e acompanhar lotes de prospecção                (id: com-lotes)
├── Pipeline      → o CRM atual (Funil, Pipeline, Agenda, Alertas)        (id: crm)  ← mantém o id
├── Segmentos     → segmentos, playbooks, mensagens, dores, objeções      (id: com-segmentos)
└── Desempenho    → por vendedor, por segmento, por lote                  (id: com-desempenho)
```

- Admin vê tudo e edita metas, segmentos e réguas.
- Operador (o comercial) vê Painel, Hoje, Lotes, Pipeline e Desempenho filtrados para os próprios leads; Segmentos em modo leitura.
- A view "Desempenho" de dentro do `CRM.tsx` sai de lá e vira a tela `com-desempenho` (ampliada).
- Novos componentes em `src/components/comercial/`.

---

## 4. Banco de dados

Migrations novas, a partir de `044`. Todas idempotentes, no padrão da 037/038.

### 044_comercial_segmentos.sql

```sql
-- Segmentos (nichos) de prospecção
create table if not exists public.crm_segments (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid references auth.users (id) on delete set null,
  nome        text not null unique,          -- 'Advocacia', 'Clínicas', 'Barbearias'...
  descricao   text,
  cor         text not null default '#6366f1',
  ativo       boolean not null default true, -- segmento em foco agora
  cadence_id  uuid references public.crm_cadences (id) on delete set null, -- régua padrão do segmento
  demo_url    text,                          -- link do vídeo de demo padrão
  dores       jsonb not null default '[]',   -- [{dor, como_aparece, o_que_a_ia_faz}]
  objecoes    jsonb not null default '[]',   -- [{objecao, resposta}]
  perguntas_diagnostico jsonb not null default '[]', -- ["Quantos contatos novos chegam por semana?", ...]
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Planos/ofertas (podem ser gerais ou de um segmento)
create table if not exists public.crm_planos (
  id            uuid primary key default uuid_generate_v4(),
  segmento_id   uuid references public.crm_segments (id) on delete cascade, -- null = vale para todos
  nome          text not null,               -- 'Essencial', 'Profissional', 'Completo'
  implantacao   numeric(12,2) not null default 0,
  mensalidade   numeric(12,2) not null default 0,
  inclui        text,
  prazo_dias    integer,
  posicao       integer not null default 0,
  created_at    timestamptz not null default now()
);

-- Campos novos no lead
alter table public.crm_leads
  add column if not exists segmento_id    uuid references public.crm_segments (id) on delete set null,
  add column if not exists cidade         text,
  add column if not exists area_atuacao   text,      -- ex.: 'Previdenciário', 'Trabalhista'
  add column if not exists instagram      text,
  add column if not exists classe         text check (classe in ('A', 'B', 'C')),
  add column if not exists anuncia        boolean not null default false,
  add column if not exists fonte_lead     text,      -- 'Base assinada', 'Google Maps', 'Instagram', 'Indicação', 'Biblioteca de anúncios'
  add column if not exists lote_id        uuid,      -- FK criada na 045
  add column if not exists respondeu_em   timestamptz,
  add column if not exists nao_contatar   boolean not null default false, -- pediu para parar (LGPD): nunca mais entra em lote
  add column if not exists retomar_em     date,      -- "agora não": volta em 30 dias
  add column if not exists plano_id       uuid references public.crm_planos (id) on delete set null;

create index if not exists crm_leads_segmento_idx on public.crm_leads (segmento_id);
create index if not exists crm_leads_lote_idx     on public.crm_leads (lote_id);
```

+ triggers `set_updated_at` / `set_user_id` e RLS no padrão.

Ajustar o `ImportarModal`/`planilha.ts` para mapear `instagram`, `cidade`, `area_atuacao`, `classe`, `anuncia`, `fonte_lead` em colunas próprias (hoje o Instagram vai para `observacoes`), e permitir escolher o segmento na importação.

### 045_comercial_lotes.sql

```sql
create table if not exists public.crm_lotes (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid references auth.users (id) on delete set null,
  nome           text not null,               -- 'Advocacia · Vilhena · Lote 3'
  segmento_id    uuid references public.crm_segments (id) on delete set null,
  cadence_id     uuid references public.crm_cadences (id) on delete set null,
  cidade         text,
  data_disparo   date not null,               -- D0 (terça). Toques = data_disparo + dia_offset
  responsavel_id uuid references auth.users (id) on delete set null,
  status         text not null default 'preparando'
                   check (status in ('preparando', 'em_cadencia', 'encerrado')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.crm_leads
  drop constraint if exists crm_leads_lote_fk,
  add constraint crm_leads_lote_fk foreign key (lote_id) references public.crm_lotes (id) on delete set null;

alter table public.crm_tasks
  add column if not exists lote_id   uuid references public.crm_lotes (id) on delete set null,
  add column if not exists resultado text
    check (resultado in ('feito', 'sem_resposta', 'nao_atendeu', 'respondeu', 'pulado', 'cancelado'));

-- Passos podem valer só para algumas classes (ex.: visita só para classe A)
-- e podem começar antes do disparo (D-1: preparação/aquecimento no Instagram)
alter table public.crm_cadence_steps
  add column if not exists somente_classes text[];   -- null = todas

-- Canal novo: visita presencial
alter table public.crm_cadence_steps drop constraint if exists crm_cadence_steps_canal_check;
alter table public.crm_cadence_steps add constraint crm_cadence_steps_canal_check
  check (canal in ('ligacao', 'whatsapp', 'email', 'instagram', 'reuniao', 'visita', 'outro'));
alter table public.crm_tasks drop constraint if exists crm_tasks_canal_check;
alter table public.crm_tasks add constraint crm_tasks_canal_check
  check (canal in ('ligacao', 'whatsapp', 'email', 'instagram', 'reuniao', 'visita', 'outro'));

-- Interação nova: resposta do lead
alter table public.crm_interactions drop constraint if exists crm_interactions_tipo_check;
alter table public.crm_interactions add constraint crm_interactions_tipo_check
  check (tipo in ('nota', 'ligacao', 'whatsapp', 'email', 'reuniao', 'proposta', 'etapa',
                  'tarefa', 'ganho', 'perdido', 'visita', 'resposta'));

create index if not exists crm_tasks_lote_idx on public.crm_tasks (lote_id, due_date);
```

> Conferir no banco o nome real das constraints `check` antes de dropar (`select conname from pg_constraint where conrelid = 'public.crm_tasks'::regclass`).

### 046_comercial_templates.sql

```sql
-- Mensagem pronta de cada toque, por segmento
create table if not exists public.crm_templates (
  id          uuid primary key default uuid_generate_v4(),
  segmento_id uuid references public.crm_segments (id) on delete cascade,
  step_id     uuid references public.crm_cadence_steps (id) on delete cascade,
  canal       text not null,
  titulo      text not null,
  corpo       text not null,   -- com variáveis: {{nome}}, {{tratamento}}, {{empresa}}, {{area}}, {{cidade}}, {{demo_url}}, {{vendedor}}
  observacao  text,            -- dica de uso ("não atendeu: mande áudio de 20s")
  posicao     integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
```

`{{tratamento}}` = "Dr."/"Dra." quando o segmento for Advocacia (campo opcional no lead ou derivado do nome); senão vazio.

### 047_comercial_reunioes_metas.sql

```sql
create table if not exists public.crm_reunioes (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid references auth.users (id) on delete set null,
  lead_id        uuid not null references public.crm_leads (id) on delete cascade,
  data_hora      timestamptz not null,
  formato        text not null default 'presencial' check (formato in ('presencial', 'video', 'telefone')),
  status         text not null default 'agendada'
                   check (status in ('agendada', 'realizada', 'no_show', 'remarcada', 'cancelada')),
  responsavel_id uuid references auth.users (id) on delete set null,
  resultado      text,           -- resumo / próximos passos
  confirmada_d1  boolean not null default false,
  confirmada_2h  boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Meta da semana (por pessoa ou da equipe quando responsavel_id é null)
create table if not exists public.crm_metas_semana (
  id                    uuid primary key default uuid_generate_v4(),
  semana_inicio         date not null,          -- sempre segunda-feira
  responsavel_id        uuid references auth.users (id) on delete cascade,
  segmento_id           uuid references public.crm_segments (id) on delete set null,
  novos_em_cadencia     integer not null default 0,
  toques                integer not null default 0,
  ligacoes              integer not null default 0,
  visitas               integer not null default 0,
  respostas             integer not null default 0,
  reunioes_marcadas     integer not null default 0,
  reunioes_realizadas   integer not null default 0,
  fechamentos           integer not null default 0,
  faturamento_implant   numeric(12,2) not null default 0,
  ticket_medio_min      numeric(12,2) not null default 1500,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (semana_inicio, responsavel_id, segmento_id)
);

-- Metas do ano (contexto do painel)
create table if not exists public.crm_metas_mes (
  id                   uuid primary key default uuid_generate_v4(),
  mes                  date not null unique,   -- dia 1 do mês
  clientes_novos       integer not null default 10,
  faturamento_projetos numeric(12,2) not null default 15000, -- sem mensalidades
  mrr_novo             numeric(12,2) not null default 2000
);
```

### 048_comercial_seed_advocacia.sql

Seed **idempotente** (só insere se não existir pelo nome):

**Segmento** `Advocacia`, ativo, com:

- `dores`:
  1. Mensagem fora do horário: cliente escreve às 22h de sexta e só tem resposta na segunda. → Responde na hora, coleta o caso e marca a consulta.
  2. Demora na primeira resposta: advogado em audiência, lead esfria. → Primeira resposta em segundos.
  3. Triagem e curiosos: muita gente quer só dúvida grátis. → Pergunta área, resumo e urgência; só passa o caso qualificado.
  4. Perguntas repetidas: valor da consulta, documentos, prazos. → Responde com o texto aprovado pelo escritório.
  5. Cliente da carteira perguntando do processo, misturado com lead novo. → Separa e encaminha para a pessoa certa.
- `objecoes`: "A OAB permite isso?", "E o sigilo dos clientes?", "Meu cliente quer falar comigo, não com robô", "Tenho secretária", "O volume aqui é pequeno", "Já tentei chatbot e ficou robótico", "Vou pensar" — com as respostas do *Plano de Ação · Advocacia*.
- `perguntas_diagnostico`: as 13 perguntas do plano de advocacia.

**Planos** do segmento: Essencial (implantação 500), Profissional (2000), Completo (3500), mensalidades editáveis na tela.

**Régua** `Lote Advocacia` (vinculada ao segmento):

| posicao | dia_offset | canal | titulo | somente_classes |
|---|---|---|---|---|
| 0 | -1 | instagram | Preparação: seguir e curtir 2 posts | — |
| 1 | 0 | whatsapp | Mensagem 1 | — |
| 2 | 2 | whatsapp | Demo em vídeo | — |
| 3 | 6 | ligacao | Ligação (não atendeu: áudio de 20s) | — |
| 4 | 8 | whatsapp | Case das advogadas clientes | — |
| 5 | 8 | instagram | DM / resposta a story | — |
| 6 | 10 | visita | Visita com a demo no celular | {A} |
| 7 | 16 | whatsapp | Pergunta de sim ou não | — |
| 8 | 20 | ligacao | Ligação final | — |
| 9 | 22 | whatsapp | Encerramento | — |

Com `data_disparo` numa terça, os toques caem em: seg (D-1), ter (D0), qui (D2), seg (D6), qua (D8), sex (D10), qui (D16), seg (D20), qua (D22). **Isso é proposital**: cada dia da semana tem o seu bloco de trabalho.

**Templates** (um por passo) com os textos do *Plano de Ação · Advocacia*, trocando os colchetes por variáveis. Exemplo:

```
D0 · Mensagem 1
Bom dia, {{tratamento}} {{nome}}! Aqui é o {{vendedor}}, da Nexla, de Vilhena. Vi que o escritório atende bastante {{area}}. Pergunta rápida: quando um cliente novo chama no WhatsApp à noite ou enquanto o senhor está em audiência, alguém consegue responder na hora?
```

**Funil** `Prospecção` com etapas (criar se não existir):

| Etapa | tipo | alerta_dias |
|---|---|---|
| Na cadência | aberto | — |
| Respondeu | aberto | 1 |
| Reunião marcada | aberto | 2 |
| Reunião realizada | aberto | 3 |
| Proposta | aberto | 7 |
| Nutrição (retomar) | aberto | — |
| Ganho | ganho | — |
| Perdido | perdido | — |

Motivos de perda: incluir "Pediu para parar" (marca `nao_contatar = true`).

---

## 5. Telas

### 5.1 Comercial › Hoje (o coração da operação em lote)

Objetivo: fazer 60 toques seguidos em menos de 1 hora.

**Topo:** data, total de toques do dia, feitos, pendentes, atrasados. Filtro por responsável (admin) e por canal.

**Blocos do dia**, agrupados por `lote + passo`:

```
Lote Advocacia · Vilhena · #3   D2 · Demo em vídeo · WhatsApp     48 pendentes   [Executar em sequência]
Lote Advocacia · Vilhena · #1   D16 · Sim ou não · WhatsApp        37 pendentes   [Executar em sequência]
```

**Modo sequência** (modal em tela cheia ou painel):

- Card do lead: nome, empresa, classe, área, cidade, Instagram (link), toques anteriores (mini-régua que já existe no `ReguaMini`).
- Mensagem do template já renderizada com as variáveis, editável antes de enviar.
- Botões: **Copiar**, **Abrir WhatsApp** (`https://wa.me/55DDDNUMERO?text=<mensagem url-encoded>`, reaproveitar `waLink`), **Ligar** (`tel:`), **Abrir Instagram**.
- Botões de resultado (com atalhos de teclado):
  - `F` Feito → conclui a tarefa, registra interação no histórico, atualiza `data_ult_contato`, vai para o próximo.
  - `N` Não atendeu (ligação) → conclui com `resultado = nao_atendeu` e abre o template de áudio/WhatsApp como sugestão.
  - `R` Respondeu → ver 5.4.
  - `A` Agora não → ver 5.4.
  - `P` Pediu para parar → ver 5.4.
  - `S` Pular → mantém pendente, vai para o próximo.
- Barra de progresso "23 de 48".
- Passos com `somente_classes` aparecem só para os leads dessas classes.

### 5.2 Comercial › Lotes

- Lista de lotes: nome, segmento, cidade, data do disparo, leads, status, mini-funil (abordados → responderam → reunião → ganho).
- **Criar lote**:
  1. Escolher segmento (pré-seleciona a régua do segmento), cidade e responsável.
  2. Data do disparo: sugerir a próxima terça.
  3. Adicionar leads: (a) importar planilha (reaproveitar `ImportarModal`), (b) selecionar leads da base sem lote, do segmento, sem `nao_contatar`, ou com `retomar_em <= hoje`.
  4. Aviso se passar de 60 leads ("acima de 60 por dia aumenta o risco de bloqueio do número").
  5. Ao confirmar: grava `lote_id` nos leads, coloca na etapa "Na cadência" do funil Prospecção e gera as tarefas com `due_date = data_disparo + dia_offset`, `lote_id` preenchido e respeitando `somente_classes`. Gerar em lote num único insert (não um por lead), reaproveitando a lógica de `inserirCadencia`.
- **Detalhe do lote**: tabela lead × toque (matriz com ✓, ✗, pendente), taxas do lote e botão "Exportar para disparo" (Fase 3).
- Lote vira `encerrado` automaticamente quando não há mais tarefas pendentes.

### 5.3 Comercial › Painel

- **Meta da semana × realizado**, por pessoa e total, em barras de progresso:
  - novos em cadência, toques feitos, ligações, visitas, respostas, reuniões marcadas, reuniões realizadas, fechamentos, faturamento de implantação, ticket médio.
  - Aderência: % dos toques da semana feitos **no dia previsto**.
- **Mês**: clientes novos e faturamento de projetos × `crm_metas_mes`, com projeção pelo ritmo atual.
- **Funil do mês** com as taxas entre etapas e a meta de referência (25% resposta, 40% reunião, 80% comparecimento, 25% fechamento). Taxa abaixo da referência fica em vermelho com a dica da seção 9 do plano ("Taxa de resposta baixa → troque a mensagem 1 ou o segmento").
- **Reuniões da semana**: lista com status e checkboxes de confirmação D-1 e 2h.
- Admin edita as metas da semana (com botão "copiar da semana anterior").

Cálculo do realizado (semana = segunda a domingo, fuso America/Porto_Velho):

| Métrica | Fonte |
|---|---|
| Novos em cadência | leads cujo lote tem `data_disparo` na semana |
| Toques | `crm_tasks` concluídas na semana (exceto `resultado = pulado`) |
| Ligações / visitas | idem, filtrando `canal` |
| Respostas | leads com `respondeu_em` na semana |
| Reuniões marcadas | `crm_reunioes.created_at` na semana |
| Reuniões realizadas | `crm_reunioes.status = realizada` com `data_hora` na semana |
| Fechamentos / faturamento | leads `status = ganho` com `data_fechamento` na semana, soma de `valor` |
| Ticket médio | faturamento ÷ fechamentos |

Fazer essas contas numa view SQL ou função RPC (`crm_realizado_semana(semana_inicio date)`) em vez de puxar todas as tabelas no front.

### 5.4 Fluxos de resultado do lead

- **Respondeu**: grava `respondeu_em`, interação `resposta`, move para a etapa "Respondeu" e marca as tarefas pendentes da régua daquele lead como `resultado = cancelado` (sai da cadência). Abre um mini-form "Marcar reunião" (data/hora, formato) → cria `crm_reunioes`, move para "Reunião marcada" e cria 2 tarefas de confirmação (D-1 e 2h antes).
- **Agora não**: `retomar_em = hoje + 30`, etapa "Nutrição", cancela os toques pendentes.
- **Pediu para parar**: `nao_contatar = true`, status `perdido`, motivo "Pediu para parar", cancela os toques. Esse lead nunca mais aparece para lote nem importação (avisar como duplicado bloqueado).
- **Reunião**: botões Realizada / No-show / Remarcar. Realizada → etapa "Reunião realizada" e abre o resultado (texto). No-show → tarefa de reagendamento para o dia seguinte.
- **Ganho**: o modal de ganho atual passa a pedir o **plano** (`crm_planos`) e preenche `valor` (implantação) e `valor_recorrente` (mensalidade) a partir dele, editáveis.

### 5.5 Comercial › Segmentos

- Lista de segmentos com cor, ativo/inativo e número de leads.
- Página do segmento com abas:
  - **Playbook**: dores (tabela editável), perguntas de diagnóstico, objeções e respostas, link da demo.
  - **Mensagens**: os templates de cada passo da régua do segmento, com pré-visualização usando um lead de exemplo e lista das variáveis disponíveis.
  - **Planos**: Essencial / Profissional / Completo com implantação, mensalidade, o que inclui e prazo.
  - **Régua**: reaproveitar o `CadenciaModal`, agora com o campo "só para classes" e o canal Visita.
- Operador: só leitura. Admin: edita.
- O painel do lead (`LeadPanel`) ganha um bloco "Playbook" que mostra as objeções e perguntas do segmento dele durante a ligação ou a reunião.

### 5.6 Comercial › Desempenho

Ampliar o `Desempenho.tsx` atual com três recortes (abas):

1. **Por vendedor** (o que já existe) + respostas, reuniões e aderência à régua.
2. **Por segmento**: para cada segmento → leads abordados, taxa de resposta, taxa de reunião, comparecimento, taxa de fechamento, ticket médio, faturamento, MRR conquistado, dias médios do primeiro toque ao ganho. Ordenar por faturamento por lead abordado. **É a tela que responde "qual segmento rendeu melhor".**
3. **Por lote**: as mesmas taxas por lote, para comparar mensagens e cidades.

Também mostrar **taxa de resposta por passo da régua** (em qual toque as pessoas respondem), para ajustar a cadência.

---

## 6. Fase 3 · Integração com o n8n (disparo automático)

Objetivo: o disparo de terça (D0) e os toques de WhatsApp saem pelo n8n no método da Nexla (lotes de 1 a 5, intervalo, IA reescrevendo o texto), e as respostas voltam sozinhas para o CRM.

- `app_settings` ganha `n8n_disparo_webhook text` e `n8n_token text` (tela Configurações, só admin).
- Botão **"Enviar bloco para disparo"** no bloco do dia (tela Hoje) e no detalhe do lote: `POST` para o webhook com:

```json
{
  "lote_id": "uuid",
  "passo": { "step_id": "uuid", "titulo": "Mensagem 1", "dia_offset": 0 },
  "numero_prospeccao": "chip-1",
  "itens": [
    { "task_id": "uuid", "lead_id": "uuid", "telefone": "5569999999999",
      "mensagem": "texto já renderizado", "variacao_ia": true }
  ]
}
```

- Edge function nova `supabase/functions/nexla-comercial-webhook` (padrão das funções existentes), autenticada por token, com duas rotas:
  - `enviado`: `{task_id, enviado_em}` → conclui a tarefa com `resultado = feito` e registra a interação.
  - `resposta`: `{telefone, texto, recebido_em}` → acha o lead pelo telefone, aplica o fluxo **Respondeu** (5.4) e notifica o responsável (realtime, como já é feito com os erros do n8n).
- Os itens enviados ficam com status "na fila do n8n" na tela Hoje até a confirmação.
- Nunca enviar para lead com `nao_contatar = true` (filtrar no front **e** na função).

---

## 7. Fases e critérios de aceite

### Fase 1 · Base da operação em lote

- Tarefa 0 (AGENTS.md), migrations 044, 045, 046 e 048 (seed).
- Menu Comercial com Hoje, Lotes, Pipeline (CRM atual) e Segmentos.
- Importação com os campos novos e o segmento.
- Fluxos 5.4 (Respondeu, Agora não, Pediu para parar).

**Aceite:** consigo criar o lote "Advocacia · Vilhena · #1" importando uma planilha de 60 escritórios com disparo na próxima terça; as tarefas aparecem nos dias certos (seg, ter, qui, seg, qua, sex, qui, seg, qua); a visita só aparece para classe A; na tela Hoje executo o bloco inteiro em sequência com a mensagem pronta e o WhatsApp abrindo com o texto; marcar "Respondeu" tira o lead da cadência.

### Fase 2 · Metas e medição

- Migration 047, tela Painel, reuniões, metas semanais e mensais, Desempenho por segmento e por lote, plano no ganho.

**Aceite:** o Painel mostra meta × realizado da semana por pessoa e total, a aderência à régua e o funil do mês com as taxas; Desempenho compara Advocacia com outro segmento lado a lado.

### Fase 3 · n8n

- Seção 6.

**Aceite:** um bloco de 10 leads de teste sai pelo n8n, as tarefas são concluídas sozinhas e uma resposta de teste move o lead para "Respondeu" com notificação.

### Regras gerais para todas as fases

- Não quebrar o CRM atual nem os dados existentes: leads antigos sem segmento e sem lote continuam funcionando no Pipeline.
- Toda migration idempotente e com RLS.
- Tipos novos em `src/lib/types.ts`, constantes em `src/components/crm/constants.ts` (ou `comercial/constants.ts`).
- Visual igual ao resto do app (tema escuro, slate/indigo, lucide-react).
- `npm run build` e `npm run lint` sem erro ao final de cada fase.
- Atualizar o `README.md` com o módulo Comercial e a lista de migrations novas.
