# Fase 4 · Gestor Comercial IA

> Complemento do `docs/PLANO_COMERCIAL.md` (Fases 1 a 3), para o Claude Code implementar no `nexla-operacional`.
> Depende das tabelas criadas nas fases anteriores: `crm_leads` (com `segmento_id`, `lote_id`, `respondeu_em`, `nao_contatar`, `retomar_em`), `crm_tasks` (com `lote_id`, `resultado`), `crm_segments`, `crm_lotes`, `crm_reunioes`, `crm_metas_semana`.

## Como usar

Salve como `docs/FASE_4_GESTOR_IA.md` e cole no Claude Code:

```
Leia docs/FASE_4_GESTOR_IA.md e implemente. Use o próximo número de migration livre.
Siga os padrões das migrations e telas que você já criou no módulo Comercial.
Antes de codar, me mostre os arquivos e as migrations que vai criar.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## Objetivo

Todo dia útil cedo, o Claude roda como **gestor comercial do Alisson**:

- lê o que aconteceu no dia anterior;
- decide o foco do dia;
- publica um briefing;
- cria as tarefas do Alisson dentro do sistema.

Uma vez por semana, ele faz a revisão de estratégia: qual segmento rende mais, o que mudar na mensagem e qual segmento ou cidade testar a seguir.

**O comercial (vendedor) não recebe tarefas do gestor IA.** Ele segue o próprio plano e a régua.

O Claude acessa o banco pelo conector do Supabase, mas **só usa duas funções SQL**: uma de leitura e uma de escrita. Ele nunca altera tabelas direto, e a função de escrita valida tudo antes de gravar.

---

## 1. Migration `NNN_comercial_gestor_ia.sql`

```sql
-- Quem recebe briefing e tarefas do gestor IA (hoje, só o Alisson)
alter table public.app_settings
  add column if not exists gestor_ia_usuarios uuid[] not null default '{}';

create table if not exists public.crm_briefings (
  id            uuid primary key default uuid_generate_v4(),
  dia           date not null,
  tipo          text not null default 'diario' check (tipo in ('diario', 'semanal')),
  titulo        text not null,
  conteudo      text not null,            -- markdown: o que aconteceu, foco de hoje, alertas
  foco_segmento uuid references public.crm_segments (id) on delete set null,
  metricas      jsonb,                    -- números que o gestor usou
  autor         text not null default 'Gestor IA',
  lido_em       timestamptz,
  created_at    timestamptz not null default now(),
  unique (dia, tipo)
);

alter table public.crm_tasks
  add column if not exists origem      text not null default 'manual'
    check (origem in ('manual', 'regua', 'gestor_ia')),
  add column if not exists prioridade  integer,        -- 1 = mais urgente
  add column if not exists motivo      text,           -- "respondeu ontem e ainda não tem reunião"
  add column if not exists briefing_id uuid references public.crm_briefings (id) on delete set null;

create index if not exists crm_tasks_origem_idx on public.crm_tasks (origem, due_date);
```

- RLS em `crm_briefings`: só usuários em `app_settings.gestor_ia_usuarios` leem; ninguém insere direto pelo app (a escrita é só pela função).
- Tarefas que a régua cria passam a gravar `origem = 'regua'`.
- Na tela de Configurações (admin), um campo para escolher os usuários do gestor IA.

---

## 2. Função de leitura: `crm_resumo_gestor(p_dia date) returns jsonb`

`security definer`, `stable`, `set search_path = public`. `p_dia` é o dia que está sendo analisado (normalmente ontem). Devolve um JSON compacto, para o Claude não precisar varrer tabelas:

```json
{
  "dia": "2026-12-07",
  "usuarios": [{ "id": "uuid", "nome": "Alisson" }],
  "ontem": {
    "toques_previstos": 48, "toques_feitos": 42,
    "por_canal": { "whatsapp": 30, "ligacao": 9, "instagram": 3, "visita": 0 },
    "respostas": 6, "reunioes_marcadas": 2, "reunioes_realizadas": 1, "no_show": 0,
    "ganhos": [{ "lead_id": "uuid", "empresa": "…", "valor": 2000 }],
    "perdidos": [{ "lead_id": "uuid", "empresa": "…", "motivo": "Preço" }],
    "tarefas_gestor_previstas": 8, "tarefas_gestor_feitas": 6
  },
  "acoes": [
    { "lead_id": "uuid", "nome": "…", "empresa": "…", "segmento": "Advocacia",
      "etapa": "Respondeu", "telefone": "…", "motivo": "respondeu_sem_reuniao",
      "detalhe": "Respondeu há 26h e não tem reunião marcada" }
  ],
  "lotes_ativos": [
    { "lote_id": "uuid", "nome": "Advocacia · Vilhena · #2", "abordados": 60,
      "taxa_resposta": 0.18, "taxa_reuniao": 0.33, "proximo_toque": "D8 · Case" }
  ],
  "segmentos_30d": [
    { "segmento": "Advocacia", "abordados": 180, "taxa_resposta": 0.22, "taxa_reuniao": 0.40,
      "taxa_fechamento": 0.25, "ticket_medio": 1800, "faturamento": 9000 }
  ],
  "meta_semana": { "meta": { }, "realizado_ate_ontem": { } },
  "briefings_recentes": [{ "dia": "2026-12-04", "titulo": "…", "foco": "…" }]
}
```

**Regras de `acoes`** (só leads dos usuários em `gestor_ia_usuarios`, `status = aberto`, `nao_contatar = false`):

| motivo | Regra |
|---|---|
| `respondeu_sem_reuniao` | `respondeu_em` há mais de 24h e nenhuma reunião agendada |
| `reuniao_sem_confirmacao` | reunião hoje ou amanhã sem confirmação |
| `no_show_sem_reagendar` | reunião com `no_show` e nenhuma nova agendada |
| `proposta_parada` | etapa Proposta há 3, 7 ou 14 dias sem interação |
| `toque_atrasado` | tarefa da régua vencida e não concluída |
| `retomar_vencido` | `retomar_em` <= hoje |
| `quente_sem_contato` | temperatura quente e `data_ult_contato` há mais de 3 dias |

`ontem`, `acoes` e `meta_semana` consideram só os usuários do gestor IA. `lotes_ativos` e `segmentos_30d` consideram a empresa toda, porque servem para a estratégia.

---

## 3. Função de escrita: `crm_publicar_briefing(payload jsonb) returns jsonb`

`security definer`, `set search_path = public`. Entrada:

```json
{
  "dia": "2026-12-08",
  "tipo": "diario",
  "titulo": "Segunda: 6 respostas para virar reunião",
  "conteudo": "## Ontem\n...\n## Foco de hoje\n...\n## Alertas\n...",
  "foco_segmento": "uuid ou null",
  "metricas": { },
  "tarefas": [
    { "lead_id": "uuid", "responsavel_id": "uuid", "canal": "ligacao",
      "titulo": "Ligar e marcar reunião",
      "motivo": "Respondeu ontem às 16h, sem reunião", "prioridade": 1 }
  ]
}
```

Validações:

- Faz upsert do briefing por `(dia, tipo)`: rodar duas vezes não duplica.
- Cada tarefa só é aceita se:
  - o `lead_id` existe, tem `status = aberto` e `nao_contatar = false`;
  - o `responsavel_id` está em `gestor_ia_usuarios` (tarefa para o comercial ou outra pessoa é **rejeitada**);
  - o `canal` é válido;
  - ainda não existe tarefa `gestor_ia` para o mesmo lead, no mesmo dia e canal.
- Máximo de 40 tarefas por dia; o excedente é rejeitado.
- Grava as tarefas com `origem = 'gestor_ia'`, `due_date = dia`, `briefing_id`, `motivo`, `prioridade`.
- Registra no histórico do lead (`crm_interactions`, tipo `tarefa`): "Gestor IA: <título>".
- Devolve:

```json
{ "briefing_id": "uuid", "tarefas_criadas": 7,
  "rejeitadas": [{ "lead_id": "uuid", "motivo": "responsavel fora da lista do gestor IA" }] }
```

Permissões: `revoke all` de `anon`; `grant execute` só para `authenticated` e `service_role`. Dentro da função, quando chamada por usuário autenticado, conferir se ele é admin.

---

## 4. Telas

Tudo isto aparece **só** para quem está em `gestor_ia_usuarios`. O comercial não vê nada.

- **Painel**: card "Briefing do dia" no topo, com o markdown renderizado e o botão "Li". Link "Briefings anteriores" com o histórico. O semanal aparece destacado na segunda-feira.
- **Hoje**: bloco "Prioridades do gestor" antes dos blocos de lote, com as tarefas `origem = gestor_ia` em ordem de prioridade, o motivo visível em cada uma e os mesmos botões de execução da tela Hoje.
- **Desempenho**: indicador "Tarefas do gestor feitas no dia" (feitas ÷ criadas).

---

## 5. Critérios de aceite

- Com dados de teste, `select crm_resumo_gestor(current_date - 1)` devolve as ações com o motivo certo para cada regra da tabela.
- `crm_publicar_briefing` grava o briefing e as tarefas; rejeita lead inexistente, lead com `nao_contatar` e tarefa para o comercial; não duplica numa segunda chamada igual.
- O briefing aparece no Painel e as tarefas no topo da tela Hoje, só para o Alisson.
- `npm run build` e `npm run lint` sem erro.

---

## 6. Depois de pronto (fora do código)

1. Aplicar a migration no Supabase.
2. Preencher `app_settings.gestor_ia_usuarios` com o id do Alisson.
3. Testar as duas funções no SQL Editor.
4. Conectar o Supabase ao Claude e avisar: aí o Claude cria as tarefas agendadas.
   - **Diário**, dias úteis, por volta das 7h de Vilhena: chama `crm_resumo_gestor(ontem)`, decide o foco do dia, escreve o briefing (curto, direto, com números) e publica as tarefas com `crm_publicar_briefing`.
   - **Semanal**, segunda cedo: analisa os últimos 30 dias por segmento e lote, pesquisa sinais do mercado na web e publica o briefing semanal com o segmento que mais rendeu por lead abordado, o que mudar na mensagem ou na régua, e se vale abrir segmento ou cidade nova.
