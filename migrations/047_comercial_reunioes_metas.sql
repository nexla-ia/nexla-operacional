-- ============================================================
-- Migration 047 — Comercial: reuniões, metas e medição (Fase 2)
--
--   * crm_reunioes      — reunião do lead (agendada → realizada / no-show / remarcada)
--   * crm_tasks.reuniao_id — liga as tarefas de confirmação (D-1 e 2h) à reunião
--   * crm_metas_semana  — meta da semana por pessoa (ou da equipe: responsavel_id null)
--   * crm_metas_mes     — meta do mês (clientes novos, faturamento de projetos, MRR)
--   * crm_desempenho()          — realizado num período, por responsável / segmento / lote + total
--   * crm_realizado_semana()    — atalho: semana (seg a dom) por responsável + total
--   * crm_respostas_por_passo() — em qual toque da régua as pessoas respondem
--
-- Semana = segunda a domingo, fuso America/Porto_Velho.
-- As funções rodam com a permissão de quem chama (security invoker): a RLS
-- das tabelas crm_* continua valendo, conta de outro sistema não vê nada.
-- Rodar depois da 044–046 (a 048 pode ter rodado antes, não depende desta).
-- Idempotente: pode rodar mais de uma vez.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Reuniões ─────────────────────────────────────────────────
create table if not exists public.crm_reunioes (
  id                  uuid primary key default uuid_generate_v4(),
  user_id             uuid references auth.users (id) on delete set null,
  lead_id             uuid not null references public.crm_leads (id) on delete cascade,
  data_hora           timestamptz not null,
  formato             text not null default 'presencial' check (formato in ('presencial', 'video', 'telefone')),
  status              text not null default 'agendada'
                        check (status in ('agendada', 'realizada', 'no_show', 'remarcada', 'cancelada')),
  responsavel_id      uuid references auth.users (id) on delete set null,
  resultado           text,           -- resumo / próximos passos
  confirmada_d1       boolean not null default false,
  confirmada_2h       boolean not null default false,
  reuniao_anterior_id uuid references public.crm_reunioes (id) on delete set null, -- remarcação / reagendamento após no-show
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists crm_reunioes_lead_idx on public.crm_reunioes (lead_id, data_hora desc);
create index if not exists crm_reunioes_data_idx on public.crm_reunioes (data_hora);

-- Tarefas de confirmação (D-1 e 2h antes) apontam para a reunião
alter table public.crm_tasks
  add column if not exists reuniao_id uuid references public.crm_reunioes (id) on delete cascade;
create index if not exists crm_tasks_reuniao_idx on public.crm_tasks (reuniao_id) where reuniao_id is not null;

-- ── Meta da semana (por pessoa, ou da equipe quando responsavel_id é null) ──
create table if not exists public.crm_metas_semana (
  id                    uuid primary key default uuid_generate_v4(),
  user_id               uuid references auth.users (id) on delete set null,
  semana_inicio         date not null check (extract(isodow from semana_inicio) = 1), -- sempre segunda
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
  -- nulls not distinct: só uma linha "equipe" (responsavel_id null) por semana
  constraint crm_metas_semana_unica unique nulls not distinct (semana_inicio, responsavel_id, segmento_id)
);

-- ── Meta do mês (contexto do painel) ─────────────────────────
create table if not exists public.crm_metas_mes (
  id                   uuid primary key default uuid_generate_v4(),
  user_id              uuid references auth.users (id) on delete set null,
  mes                  date not null unique check (extract(day from mes) = 1), -- dia 1 do mês
  clientes_novos       integer not null default 10,
  faturamento_projetos numeric(12,2) not null default 15000, -- sem mensalidades
  mrr_novo             numeric(12,2) not null default 2000,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ── Triggers ─────────────────────────────────────────────────
drop trigger if exists crm_reunioes_updated_at on public.crm_reunioes;
create trigger crm_reunioes_updated_at
  before update on public.crm_reunioes
  for each row execute procedure public.nexla_set_updated_at();

drop trigger if exists crm_reunioes_set_user_id on public.crm_reunioes;
create trigger crm_reunioes_set_user_id
  before insert on public.crm_reunioes
  for each row execute procedure public.nexla_set_user_id();

drop trigger if exists crm_metas_semana_updated_at on public.crm_metas_semana;
create trigger crm_metas_semana_updated_at
  before update on public.crm_metas_semana
  for each row execute procedure public.nexla_set_updated_at();

drop trigger if exists crm_metas_semana_set_user_id on public.crm_metas_semana;
create trigger crm_metas_semana_set_user_id
  before insert on public.crm_metas_semana
  for each row execute procedure public.nexla_set_user_id();

drop trigger if exists crm_metas_mes_updated_at on public.crm_metas_mes;
create trigger crm_metas_mes_updated_at
  before update on public.crm_metas_mes
  for each row execute procedure public.nexla_set_updated_at();

drop trigger if exists crm_metas_mes_set_user_id on public.crm_metas_mes;
create trigger crm_metas_mes_set_user_id
  before insert on public.crm_metas_mes
  for each row execute procedure public.nexla_set_user_id();

-- ── RLS ──────────────────────────────────────────────────────
-- Reuniões: qualquer membro (operação do dia a dia).
alter table public.crm_reunioes enable row level security;
drop policy if exists "crm_reunioes_all" on public.crm_reunioes;
create policy "crm_reunioes_all" on public.crm_reunioes
  for all using (public.nexla_is_member()) with check (public.nexla_is_member());

-- Metas: membro lê, só admin grava.
alter table public.crm_metas_semana enable row level security;
drop policy if exists "crm_metas_semana_select" on public.crm_metas_semana;
create policy "crm_metas_semana_select" on public.crm_metas_semana
  for select using (public.nexla_is_member());
drop policy if exists "crm_metas_semana_admin" on public.crm_metas_semana;
create policy "crm_metas_semana_admin" on public.crm_metas_semana
  for all using (public.nexla_is_admin()) with check (public.nexla_is_admin());

alter table public.crm_metas_mes enable row level security;
drop policy if exists "crm_metas_mes_select" on public.crm_metas_mes;
create policy "crm_metas_mes_select" on public.crm_metas_mes
  for select using (public.nexla_is_member());
drop policy if exists "crm_metas_mes_admin" on public.crm_metas_mes;
create policy "crm_metas_mes_admin" on public.crm_metas_mes
  for all using (public.nexla_is_admin()) with check (public.nexla_is_admin());

-- ── Realizado num período ────────────────────────────────────
-- p_inicio incluso, p_fim excluído (datas no fuso America/Porto_Velho).
-- p_por: 'responsavel' | 'segmento' | 'lote'. Uma linha por chave
-- (chave null = sem responsável / segmento / lote) e uma linha total = true.
--
--   novos_em_cadencia   leads cujo lote tem data_disparo no período
--   abordados           leads distintos com algum toque feito no período
--   toques              tarefas concluídas no período (fora pulado/cancelado)
--   ligacoes / visitas  idem, por canal
--   respostas           leads com respondeu_em no período
--   reunioes_marcadas   crm_reunioes criadas no período
--   reunioes_realizadas status realizada com data_hora no período
--   no_show             status no_show com data_hora no período
--   fechamentos         leads ganhos com data_fechamento no período
--   faturamento / mrr   soma de valor / valor_recorrente desses ganhos
--   toques_previstos    toques da régua com due_date no período até hoje (fora cancelados)
--   toques_no_dia       desses, os concluídos no próprio due_date  → aderência
--   dias_ate_ganho      média de dias do primeiro toque feito ao ganho
create or replace function public.crm_desempenho(p_inicio date, p_fim date, p_por text default 'responsavel')
returns table (
  chave               uuid,
  total               boolean,
  novos_em_cadencia   integer,
  abordados           integer,
  toques              integer,
  ligacoes            integer,
  visitas             integer,
  respostas           integer,
  reunioes_marcadas   integer,
  reunioes_realizadas integer,
  no_show             integer,
  fechamentos         integer,
  faturamento         numeric,
  mrr                 numeric,
  toques_previstos    integer,
  toques_no_dia       integer,
  dias_ate_ganho      numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  with lim as (
    select (p_inicio::timestamp at time zone 'America/Porto_Velho') as ini,
           (p_fim::timestamp    at time zone 'America/Porto_Velho') as fim,
           (now() at time zone 'America/Porto_Velho')::date          as hoje
  ),
  ev as (
    -- novos em cadência
    select case p_por when 'responsavel' then l.responsavel_id when 'segmento' then l.segmento_id else l.lote_id end as chave,
           'novo'::text as tipo, l.id as lead_id, null::text as canal, false as no_dia,
           0::numeric as valor, 0::numeric as mrr, null::numeric as dias
    from crm_leads l
    join crm_lotes lt on lt.id = l.lote_id
    where lt.data_disparo >= p_inicio and lt.data_disparo < p_fim

    union all
    -- toques feitos
    select case p_por when 'responsavel' then t.responsavel_id when 'segmento' then l.segmento_id else coalesce(t.lote_id, l.lote_id) end,
           'toque', t.lead_id, t.canal, false, 0, 0, null
    from crm_tasks t
    join crm_leads l on l.id = t.lead_id, lim
    where t.concluida and t.concluida_em >= lim.ini and t.concluida_em < lim.fim
      and coalesce(t.resultado, 'feito') not in ('pulado', 'cancelado')

    union all
    -- toques previstos da régua (aderência)
    select case p_por when 'responsavel' then t.responsavel_id when 'segmento' then l.segmento_id else coalesce(t.lote_id, l.lote_id) end,
           'previsto', t.lead_id, t.canal,
           (t.concluida and t.concluida_em is not null
             and (t.concluida_em at time zone 'America/Porto_Velho')::date = t.due_date),
           0, 0, null
    from crm_tasks t
    join crm_leads l on l.id = t.lead_id, lim
    where t.cadence_id is not null
      and t.due_date >= p_inicio and t.due_date < p_fim
      and (t.due_date < lim.hoje or (t.due_date = lim.hoje and t.concluida))
      and coalesce(t.resultado, '') <> 'cancelado'

    union all
    -- respostas
    select case p_por when 'responsavel' then l.responsavel_id when 'segmento' then l.segmento_id else l.lote_id end,
           'resposta', l.id, null, false, 0, 0, null
    from crm_leads l, lim
    where l.respondeu_em >= lim.ini and l.respondeu_em < lim.fim

    union all
    -- reuniões marcadas (criadas no período)
    select case p_por when 'responsavel' then r.responsavel_id when 'segmento' then l.segmento_id else l.lote_id end,
           'reuniao_marcada', r.lead_id, null, false, 0, 0, null
    from crm_reunioes r
    join crm_leads l on l.id = r.lead_id, lim
    where r.created_at >= lim.ini and r.created_at < lim.fim

    union all
    -- reuniões realizadas / no-show (pela data da reunião)
    select case p_por when 'responsavel' then r.responsavel_id when 'segmento' then l.segmento_id else l.lote_id end,
           case r.status when 'realizada' then 'reuniao_realizada' else 'no_show' end,
           r.lead_id, null, false, 0, 0, null
    from crm_reunioes r
    join crm_leads l on l.id = r.lead_id, lim
    where r.status in ('realizada', 'no_show')
      and r.data_hora >= lim.ini and r.data_hora < lim.fim

    union all
    -- fechamentos
    select case p_por when 'responsavel' then l.responsavel_id when 'segmento' then l.segmento_id else l.lote_id end,
           'ganho', l.id, null, false,
           coalesce(l.valor, 0), coalesce(l.valor_recorrente, 0),
           (select extract(epoch from (l.data_fechamento - min(t.concluida_em))) / 86400
              from crm_tasks t
             where t.lead_id = l.id and t.concluida and t.concluida_em is not null
               and coalesce(t.resultado, 'feito') not in ('pulado', 'cancelado'))
    from crm_leads l, lim
    where l.status = 'ganho'
      and l.data_fechamento >= lim.ini and l.data_fechamento < lim.fim
  )
  select ev.chave,
         grouping(ev.chave) = 1                                                  as total,
         (count(*) filter (where tipo = 'novo'))::int                            as novos_em_cadencia,
         (count(distinct lead_id) filter (where tipo = 'toque'))::int            as abordados,
         (count(*) filter (where tipo = 'toque'))::int                           as toques,
         (count(*) filter (where tipo = 'toque' and canal = 'ligacao'))::int     as ligacoes,
         (count(*) filter (where tipo = 'toque' and canal = 'visita'))::int      as visitas,
         (count(*) filter (where tipo = 'resposta'))::int                        as respostas,
         (count(*) filter (where tipo = 'reuniao_marcada'))::int                 as reunioes_marcadas,
         (count(*) filter (where tipo = 'reuniao_realizada'))::int               as reunioes_realizadas,
         (count(*) filter (where tipo = 'no_show'))::int                         as no_show,
         (count(*) filter (where tipo = 'ganho'))::int                           as fechamentos,
         coalesce(sum(valor) filter (where tipo = 'ganho'), 0)                   as faturamento,
         coalesce(sum(mrr)   filter (where tipo = 'ganho'), 0)                   as mrr,
         (count(*) filter (where tipo = 'previsto'))::int                        as toques_previstos,
         (count(*) filter (where tipo = 'previsto' and no_dia))::int             as toques_no_dia,
         round(avg(dias) filter (where tipo = 'ganho'), 1)                       as dias_ate_ganho
  from ev
  group by grouping sets ((ev.chave), ())
$$;

-- ── Semana (seg a dom) por responsável + total ───────────────
-- Aceita qualquer dia da semana: normaliza para a segunda.
create or replace function public.crm_realizado_semana(p_semana date)
returns table (
  chave               uuid,
  total               boolean,
  novos_em_cadencia   integer,
  abordados           integer,
  toques              integer,
  ligacoes            integer,
  visitas             integer,
  respostas           integer,
  reunioes_marcadas   integer,
  reunioes_realizadas integer,
  no_show             integer,
  fechamentos         integer,
  faturamento         numeric,
  mrr                 numeric,
  toques_previstos    integer,
  toques_no_dia       integer,
  dias_ate_ganho      numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select * from public.crm_desempenho(
    date_trunc('week', p_semana)::date,
    date_trunc('week', p_semana)::date + 7,
    'responsavel')
$$;

-- ── Em qual passo da régua as pessoas respondem ──────────────
-- enviados: toques do passo feitos no período.
-- respostas: leads que responderam no período, atribuídos ao último toque
-- da régua feito antes da resposta (folga de 5 min para o toque concluído
-- junto com o "Respondeu").
create or replace function public.crm_respostas_por_passo(p_inicio date, p_fim date)
returns table (
  cadence_id uuid,
  step_id    uuid,
  posicao    integer,
  dia_offset integer,
  canal      text,
  titulo     text,
  enviados   integer,
  respostas  integer
)
language sql
stable
security invoker
set search_path = public
as $$
  with lim as (
    select (p_inicio::timestamp at time zone 'America/Porto_Velho') as ini,
           (p_fim::timestamp    at time zone 'America/Porto_Velho') as fim
  ),
  resp as (
    select l.id as lead_id, l.respondeu_em
    from crm_leads l, lim
    where l.respondeu_em >= lim.ini and l.respondeu_em < lim.fim
  ),
  ultimo as (
    select distinct on (r.lead_id) r.lead_id, t.step_id
    from resp r
    join crm_tasks t on t.lead_id = r.lead_id
    where t.step_id is not null and t.concluida and t.concluida_em is not null
      and t.concluida_em <= r.respondeu_em + interval '5 minutes'
      and coalesce(t.resultado, 'feito') not in ('pulado', 'cancelado')
    order by r.lead_id, t.concluida_em desc
  ),
  enviados as (
    select t.step_id, count(*) as n
    from crm_tasks t, lim
    where t.step_id is not null and t.concluida
      and t.concluida_em >= lim.ini and t.concluida_em < lim.fim
      and coalesce(t.resultado, 'feito') not in ('pulado', 'cancelado')
    group by t.step_id
  ),
  respostas as (
    select u.step_id, count(*) as n from ultimo u group by u.step_id
  )
  select s.cadence_id, s.id, s.posicao, s.dia_offset, s.canal, s.titulo,
         coalesce(e.n, 0)::int, coalesce(rp.n, 0)::int
  from crm_cadence_steps s
  left join enviados  e  on e.step_id  = s.id
  left join respostas rp on rp.step_id = s.id
  where e.n is not null or rp.n is not null
  order by s.cadence_id, s.posicao
$$;

-- Só usuário logado chama (a RLS das tabelas decide o que ele vê).
revoke all on function public.crm_desempenho(date, date, text)   from public, anon;
revoke all on function public.crm_realizado_semana(date)          from public, anon;
revoke all on function public.crm_respostas_por_passo(date, date) from public, anon;
grant execute on function public.crm_desempenho(date, date, text)   to authenticated;
grant execute on function public.crm_realizado_semana(date)          to authenticated;
grant execute on function public.crm_respostas_por_passo(date, date) to authenticated;
