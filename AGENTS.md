# Nexla Operacional — guia para agentes

Sistema interno da Nexla (projetos, financeiro, CRM/Comercial, ponto, kanban). **Não é Next.js.**

## Stack

- React 18 + TypeScript, Vite 5, React Router 7
- Tailwind 3 — tema escuro (fundos `slate-900`/`#060709`, destaque `indigo`), ícones `lucide-react`
- Supabase JS chamado direto nos componentes (`src/lib/supabase.ts`). Sem react-query, sem estado global.
- Textos da interface em **português do Brasil**.

## Banco (Supabase compartilhado com outros sistemas)

O banco é **compartilhado** com outros projetos (mesmo `auth.users`). Por isso:

- Funções da Nexla têm prefixo `nexla_`: use `public.nexla_set_user_id()`, `public.nexla_set_updated_at()`,
  `public.nexla_is_member()` e `public.nexla_is_admin()`. **Não** use `set_user_id()`/`set_updated_at()`
  nem RLS `auth.uid() is not null` (deixaria contas de outros sistemas lerem os dados).
- Nunca use a service role key no front nem no n8n. Integrações usam funções `security definer`
  autenticadas por token (ver `migrations/041_radar_editais.sql`).
- Telas restritas a usuários específicos: `nexla_tela_acesso` + `nexla_tem_tela('<tela>')`.

### Migrations

- Arquivos numerados em `migrations/NNN_nome.sql`, aplicados **à mão** no SQL Editor do Supabase, em ordem.
- Sempre idempotentes: `create table if not exists`, `add column if not exists`,
  `drop trigger/policy if exists` antes de criar, seeds com `where not exists`.
- Padrão de tabela: `id uuid default uuid_generate_v4()`, `user_id` + trigger `nexla_set_user_id()`,
  `updated_at` + trigger `nexla_set_updated_at()`, RLS ligada com policy `nexla_is_member()`
  (ou leitura para membro e escrita só para `nexla_is_admin()` quando for configuração).
- Para trocar uma `check` existente, remova pelo conteúdo (`pg_get_constraintdef`), não pelo nome — ver 045.
- Nunca edite uma migration já aplicada; crie a próxima.

## Front

- Telas em `src/components/<modulo>/` (ex.: `crm/`, `comercial/`). Tipos em `src/lib/types.ts`.
- Menu lateral em `src/pages/Dashboard.tsx`: `NAV` (admin), `OPERATOR_NAV` (operador), `SECTION_LABELS`
  e o bloco `section === '...' && <Tela />`. Papéis: `admin` e `operator`.
- Toda tela precisa continuar funcionando se a migration nova ainda não rodou: teste a tabela
  na carga e mostre "Configuração pendente" ou esconda o recurso (ver `cadenciaOk`/`comercialOk`
  em `crm/CRM.tsx` e `MigrationPendente` em `comercial/ui.tsx`).
- O Supabase devolve no máximo 1000 linhas por consulta: para listas que crescem (leads, tarefas)
  use `buscarTodos` de `comercial/dados.ts`.

## Módulo Comercial

Plano em `docs/PLANO_COMERCIAL.md` (fases 1–3) e `docs/FASE_4_GESTOR_IA.md`.

- `crm/` — Pipeline (funil, tabela de toques, agenda, alertas, desempenho), painel do lead, importação, réguas.
- `comercial/` — Painel, Hoje (execução em sequência), Lotes, Segmentos, Desempenho.
  - `resultados.ts`: fluxos Respondeu / Agora não / Pediu para parar; `reunioes.ts`: reunião
    (confirmar, realizada, no-show, remarcar). Os dois usam `fluxo.ts` e devolvem `Mudancas`.
  - `templates.ts` troca as `{{variáveis}}` das mensagens.
  - Buscador (Fase 5): `Buscador.tsx` + `buscadorApi.ts` (o nome difere de `Buscador.tsx` de propósito:
    o Windows não distingue maiúsculas). A busca roda na Edge Function `nexla-buscador-leads`
    (regras em `normalizar.ts`); chaves do Google/Evolution só nas Secrets, nunca no front.
  - Métricas vêm do banco: `crm_desempenho(inicio, fim, por)` e `crm_realizado_semana(dia)` (047),
    semana de segunda a domingo no fuso America/Porto_Velho; `metas.ts` só compara com a meta.
  - Gestor IA (Fase 4, 050): o Claude só usa `crm_resumo_gestor(dia)` e `crm_publicar_briefing(payload)`.
    `crm_tasks.origem` é `manual` | `regua` (trigger, quando há `step_id`) | `gestor_ia`. Tarefas do gestor
    não entram nos blocos da tela Hoje: só no bloco "Prioridades do gestor" (`gestor.ts`, `souGestorIa`).
  - Materiais (051): aba Materiais de Segmentos e `BotaoMateriais` em `Materiais.tsx`; dados, upload e links em
    `materiaisApi.ts` (mesmo motivo do Buscador). Bucket privado `comercial-materiais`: só URL assinada, gerada ao
    abrir/copiar; `{{material:chave}}` é resolvido por `useLinksMateriais` antes de `renderizar`.
  - Lotes: colocar leads num lote (novo ou já criado) passa por `colocarNoLote` em `dados.ts`. "Adicionar leads"
    (`AdicionarLeadsLote.tsx`) importa outra planilha; se o lote já começou, os novos entram na régua a partir
    de hoje (`inicioParaNovos`), sem toque atrasado.
  - Guias das telas (`GuiaDaTela` em `ui.tsx`, textos e tooltips em `guias.ts`): ao criar uma tela nova do
    Comercial, acrescente o texto lá e o cartão no topo.

## Cobranças (Financeiro)

- `Cobranca.tsx` + `cobranca/`: `mensagens.ts` (3 variações por tipo, rodízio por `ref_id`), `envio.ts` e
  `EnviarWhatsApp.tsx`. Olha só o mês anterior e o atual em `cobranca_pagamentos` (o histórico antigo está incompleto).
- Envio pelo WhatsApp: Edge Function `nexla-whatsapp-enviar` (052), instância **Nexla Tech** (Secret
  `EVOLUTION_INSTANCE`; `EVOLUTION_INSTANCE_COBRANCA` tem prioridade se existir), um envio por clique, registrado em `whatsapp_envios`. **Nunca** crie envio em massa,
  automático ou pelo número principal da Nexla.

## Antes de entregar

```bash
npm run build   # tsc -b && vite build
npm run lint    # sem erros
```
