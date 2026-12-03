-- ============================================================
-- Migration 050 — Comercial: Gestor Comercial IA (Fase 4)
--
-- Todo dia útil cedo, o Claude (pelo conector do Supabase) lê o dia anterior
-- com crm_resumo_gestor(), escreve o briefing e cria as tarefas do gestor com
-- crm_publicar_briefing(). Ele só usa essas duas funções: nunca grava direto
-- nas tabelas, e a função de escrita valida tudo antes de gravar.
--
--   * app_settings.gestor_ia_usuarios — quem recebe briefing e tarefas (hoje, só o Alisson)
--   * crm_briefings                   — briefings diários e semanais
--   * crm_tasks.origem / prioridade / motivo / briefing_id
--       origem: 'manual' | 'regua' | 'gestor_ia'. Tarefa com passo de régua
--       grava 'regua' sozinha (trigger), venha de onde vier.
--   * crm_sou_gestor_ia(), crm_briefing_marcar_lido()
--   * crm_resumo_gestor(p_dia), crm_publicar_briefing(payload)
--
-- O comercial (vendedor) não recebe tarefa do gestor IA: a função de escrita
-- recusa responsável fora de gestor_ia_usuarios.
-- Rodar depois da 044–049. Idempotente: pode rodar mais de uma vez.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Quem recebe o gestor IA ──────────────────────────────────
alter table public.app_settings
  add column if not exists gestor_ia_usuarios uuid[] not null default '{}';

-- ── Briefings ────────────────────────────────────────────────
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
  updated_at    timestamptz not null default now(),
  unique (dia, tipo)
);
create index if not exists crm_briefings_dia_idx on public.crm_briefings (dia desc);

drop trigger if exists crm_briefings_set_updated_at on public.crm_briefings;
create trigger crm_briefings_set_updated_at
  before update on public.crm_briefings
  for each row execute procedure public.nexla_set_updated_at();

-- ── Tarefas: origem, prioridade e motivo ─────────────────────
alter table public.crm_tasks
  add column if not exists origem      text not null default 'manual',
  add column if not exists prioridade  integer,        -- 1 = mais urgente
  add column if not exists motivo      text,           -- "respondeu ontem e ainda não tem reunião"
  add column if not exists briefing_id uuid references public.crm_briefings (id) on delete set null;

alter table public.crm_tasks drop constraint if exists crm_tasks_origem_check;
alter table public.crm_tasks add constraint crm_tasks_origem_check
  check (origem in ('manual', 'regua', 'gestor_ia'));

create index if not exists crm_tasks_origem_idx on public.crm_tasks (origem, due_date);

-- Toque com passo de régua = origem 'regua', de qualquer tela que crie
-- (lote, cadência do Pipeline, importação).
create or replace function public.crm_tasks_origem_regua()
returns trigger language plpgsql as $$
begin
  if new.step_id is not null and coalesce(new.origem, 'manual') = 'manual' then
    new.origem := 'regua';
  end if;
  return new;
end;
$$;

drop trigger if exists crm_tasks_origem_regua on public.crm_tasks;
create trigger crm_tasks_origem_regua
  before insert on public.crm_tasks
  for each row execute procedure public.crm_tasks_origem_regua();

-- Tarefas de régua que já existiam: só a coluna nova muda.
-- Data, status, resultado e responsável continuam como estão.
update public.crm_tasks set origem = 'regua'
 where step_id is not null and origem = 'manual';

-- ── Acesso ───────────────────────────────────────────────────
-- app_settings só é legível por admin: estas funções respondem para o próprio usuário.
create or replace function public.crm_gestor_ia_usuarios()
returns uuid[] language sql stable security definer
set search_path = public as $$
  select coalesce((select gestor_ia_usuarios from public.app_settings where id = 1), '{}'::uuid[]);
$$;
revoke all on function public.crm_gestor_ia_usuarios() from public, anon, authenticated;

create or replace function public.crm_sou_gestor_ia()
returns boolean language sql stable security definer
set search_path = public as $$
  select auth.uid() is not null and auth.uid() = any(public.crm_gestor_ia_usuarios());
$$;
revoke all on function public.crm_sou_gestor_ia() from public, anon;
grant execute on function public.crm_sou_gestor_ia() to authenticated;

-- Quem pode rodar o gestor: admin logado, ou chamada sem usuário (service_role,
-- SQL Editor, conector do Supabase). O anon não tem execute (revoke abaixo).
create or replace function public.crm_gestor_ia_pode_operar()
returns boolean language sql stable security definer
set search_path = public as $$
  select auth.uid() is null or public.nexla_is_admin();
$$;
revoke all on function public.crm_gestor_ia_pode_operar() from public, anon, authenticated;

-- ── RLS dos briefings: só quem está no gestor IA lê; ninguém grava pelo app ──
alter table public.crm_briefings enable row level security;

drop policy if exists "crm_briefings_select" on public.crm_briefings;
create policy "crm_briefings_select" on public.crm_briefings
  for select using (public.crm_sou_gestor_ia());

revoke all on public.crm_briefings from anon;
revoke insert, update, delete on public.crm_briefings from authenticated;
grant select on public.crm_briefings to authenticated;

-- Botão "Li" do Painel
create or replace function public.crm_briefing_marcar_lido(p_id uuid)
returns timestamptz language plpgsql security definer
set search_path = public as $$
declare
  v_lido timestamptz;
begin
  if not public.crm_sou_gestor_ia() then
    raise exception 'só quem está no gestor IA marca briefing como lido' using errcode = '42501';
  end if;
  update public.crm_briefings set lido_em = coalesce(lido_em, now())
   where id = p_id
  returning lido_em into v_lido;
  return v_lido;
end;
$$;
revoke all on function public.crm_briefing_marcar_lido(uuid) from public, anon;
grant execute on function public.crm_briefing_marcar_lido(uuid) to authenticated;

-- ============================================================
-- Leitura: crm_resumo_gestor(p_dia) → jsonb
--
-- p_dia é o dia analisado (normalmente ontem). "ontem", "acoes" e
-- "meta_semana" consideram só os usuários do gestor IA; "lotes_ativos" e
-- "segmentos_30d" consideram a empresa toda (servem para a estratégia).
-- Dias no fuso America/Porto_Velho. Cada motivo de "acoes" traz no máximo
-- 30 leads; "acoes_total" diz quantos havia de cada.
-- ============================================================
create or replace function public.crm_resumo_gestor(p_dia date)
returns jsonb language plpgsql stable security definer
set search_path = public as $$
declare
  c_tz       constant text := 'America/Porto_Velho';
  c_max      constant integer := 30;
  v_users    uuid[] := public.crm_gestor_ia_usuarios();
  v_hoje     date := p_dia + 1;                                    -- o dia do briefing
  v_ini      timestamptz := p_dia::timestamp at time zone c_tz;    -- início de p_dia
  v_ref      timestamptz := v_hoje::timestamp at time zone c_tz;   -- fim de p_dia
  v_semana   date := date_trunc('week', p_dia)::date;              -- segunda
  v_ontem    jsonb;
  v_acoes    jsonb;
  v_total    jsonb;
  v_lotes    jsonb;
  v_segs     jsonb;
  v_meta     jsonb;
  v_brief    jsonb;
  v_usuarios jsonb;
begin
  if not public.crm_gestor_ia_pode_operar() then
    raise exception 'só admin ou o gestor IA (service_role) leem o resumo' using errcode = '42501';
  end if;
  if p_dia is null then
    raise exception 'informe o dia analisado (p_dia)';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', coalesce(nullif(trim(p.full_name), ''), 'Sem nome'))), '[]')
    into v_usuarios
    from public.nexla_profiles p where p.id = any(v_users);

  -- ── O que aconteceu em p_dia (só os usuários do gestor) ──
  with tarefas as (
    select t.*, coalesce(t.responsavel_id, l.responsavel_id) as dono
      from public.crm_tasks t join public.crm_leads l on l.id = t.lead_id
  ),
  feitos as (
    select * from tarefas
     where concluida and concluida_em >= v_ini and concluida_em < v_ref
       and coalesce(resultado, 'feito') not in ('pulado', 'cancelado')
       and dono = any(v_users)
  )
  select jsonb_build_object(
    'toques_previstos', (select count(*) from tarefas
                          where cadence_id is not null and due_date = p_dia
                            and coalesce(resultado, '') <> 'cancelado' and dono = any(v_users)),
    'toques_feitos',    (select count(*) from feitos),
    'por_canal',        jsonb_build_object(
                          'whatsapp',  (select count(*) from feitos where canal = 'whatsapp'),
                          'ligacao',   (select count(*) from feitos where canal = 'ligacao'),
                          'instagram', (select count(*) from feitos where canal = 'instagram'),
                          'visita',    (select count(*) from feitos where canal = 'visita'),
                          'outros',    (select count(*) from feitos where coalesce(canal, 'outro') not in ('whatsapp', 'ligacao', 'instagram', 'visita'))),
    'respostas',        (select count(*) from public.crm_leads l
                          where l.respondeu_em >= v_ini and l.respondeu_em < v_ref and l.responsavel_id = any(v_users)),
    'reunioes_marcadas',   (select count(*) from public.crm_reunioes r join public.crm_leads l on l.id = r.lead_id
                             where r.created_at >= v_ini and r.created_at < v_ref
                               and coalesce(r.responsavel_id, l.responsavel_id) = any(v_users)),
    'reunioes_realizadas', (select count(*) from public.crm_reunioes r join public.crm_leads l on l.id = r.lead_id
                             where r.status = 'realizada' and r.data_hora >= v_ini and r.data_hora < v_ref
                               and coalesce(r.responsavel_id, l.responsavel_id) = any(v_users)),
    'no_show',             (select count(*) from public.crm_reunioes r join public.crm_leads l on l.id = r.lead_id
                             where r.status = 'no_show' and r.data_hora >= v_ini and r.data_hora < v_ref
                               and coalesce(r.responsavel_id, l.responsavel_id) = any(v_users)),
    'ganhos',   (select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'empresa', coalesce(l.empresa, l.nome),
                                                              'valor', l.valor, 'mensal', l.valor_recorrente)), '[]')
                   from public.crm_leads l
                  where l.status = 'ganho' and l.data_fechamento >= v_ini and l.data_fechamento < v_ref
                    and l.responsavel_id = any(v_users)),
    'perdidos', (select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'empresa', coalesce(l.empresa, l.nome),
                                                              'motivo', l.motivo_perda)), '[]')
                   from public.crm_leads l
                  where l.status = 'perdido' and l.data_fechamento >= v_ini and l.data_fechamento < v_ref
                    and l.responsavel_id = any(v_users)),
    'tarefas_gestor_previstas', (select count(*) from tarefas where origem = 'gestor_ia' and due_date = p_dia),
    'tarefas_gestor_feitas',    (select count(*) from tarefas where origem = 'gestor_ia' and due_date = p_dia and concluida)
  ) into v_ontem;

  -- ── Ações: leads dos usuários do gestor, abertos e que podem ser contatados ──
  with leads as (
    select l.*, s.nome as etapa, sg.nome as segmento
      from public.crm_leads l
      left join public.crm_stages s    on s.id = l.stage_id
      left join public.crm_segments sg on sg.id = l.segmento_id
     where l.status = 'aberto' and not coalesce(l.nao_contatar, false)
       and l.responsavel_id = any(v_users)
  ),
  ult_interacao as (
    select i.lead_id, max(i.created_at) as em
      from public.crm_interactions i
     where i.lead_id in (select id from leads)
     group by i.lead_id
  ),
  brutas as (
    -- respondeu há mais de 24h e não tem reunião (nem passou da etapa de resposta)
    select l.id as lead_id, 'respondeu_sem_reuniao'::text as motivo, 1 as ordem, l.respondeu_em as quando,
           'Respondeu há ' || floor(extract(epoch from (v_ref - l.respondeu_em)) / 3600)::int
             || 'h e não tem reunião marcada' as detalhe
      from leads l
     where l.respondeu_em is not null and l.respondeu_em <= v_ref - interval '24 hours'
       and coalesce(l.etapa, '') not in ('Reunião marcada', 'Reunião realizada', 'Proposta', 'Nutrição (retomar)')
       and not exists (select 1 from public.crm_reunioes r
                        where r.lead_id = l.id and r.status in ('agendada', 'realizada')
                          and (r.created_at >= l.respondeu_em or r.data_hora >= l.respondeu_em))

    union all
    -- reunião hoje ou amanhã sem nenhuma confirmação
    select l.id, 'reuniao_sem_confirmacao', 2, r.data_hora,
           'Reunião ' || case when (r.data_hora at time zone c_tz)::date = v_hoje then 'hoje' else 'amanhã' end
             || ' às ' || to_char(r.data_hora at time zone c_tz, 'HH24:MI') || ' sem confirmação'
      from leads l join public.crm_reunioes r on r.lead_id = l.id
     where r.status = 'agendada'
       and (r.data_hora at time zone c_tz)::date in (v_hoje, v_hoje + 1)
       and not r.confirmada_d1 and not r.confirmada_2h

    union all
    -- no-show e nenhuma reunião nova agendada depois
    select l.id, 'no_show_sem_reagendar', 3, r.data_hora,
           'Não compareceu em ' || to_char(r.data_hora at time zone c_tz, 'DD/MM') || ' e não tem reunião nova'
      from leads l join public.crm_reunioes r on r.lead_id = l.id
     where r.status = 'no_show'
       and r.data_hora = (select max(r2.data_hora) from public.crm_reunioes r2
                           where r2.lead_id = l.id and r2.status = 'no_show')
       and not exists (select 1 from public.crm_reunioes r3
                        where r3.lead_id = l.id and r3.status in ('agendada', 'realizada')
                          and r3.data_hora > r.data_hora)

    union all
    -- proposta parada: 3, 7 ou 14 dias (ou mais) sem interação
    select l.id, 'proposta_parada', 4, x.parado_desde,
           'Proposta parada há ' || x.dias || ' dias sem interação (marco de '
             || case when x.dias >= 14 then 14 when x.dias >= 7 then 7 else 3 end || ' dias)'
      from leads l
      left join ult_interacao u on u.lead_id = l.id
      cross join lateral (
        select greatest(l.data_entrada_etapa, coalesce(u.em, l.data_entrada_etapa),
                        coalesce(l.data_ult_contato, l.data_entrada_etapa)) as parado_desde
      ) p
      cross join lateral (
        select p.parado_desde, (v_hoje - (p.parado_desde at time zone c_tz)::date) as dias
      ) x
     where l.etapa = 'Proposta' and x.dias >= 3

    union all
    -- toque da régua vencido e não concluído (um por lead, com a contagem)
    select l.id, 'toque_atrasado', 5, min(t.due_date)::timestamp at time zone c_tz,
           count(*) || ' toque(s) da régua atrasado(s), o mais antigo de ' || to_char(min(t.due_date), 'DD/MM')
      from leads l join public.crm_tasks t on t.lead_id = l.id
     where t.origem = 'regua' and not t.concluida and t.due_date <= p_dia
       and coalesce(t.responsavel_id, l.responsavel_id) = any(v_users)
     group by l.id

    union all
    -- "agora não" que já pode voltar
    select l.id, 'retomar_vencido', 6, l.retomar_em::timestamp at time zone c_tz,
           'Pediu para retomar em ' || to_char(l.retomar_em, 'DD/MM')
      from leads l
     where l.retomar_em is not null and l.retomar_em <= v_hoje

    union all
    -- quente e sem contato há mais de 3 dias
    select l.id, 'quente_sem_contato', 7, l.data_ult_contato,
           case when l.data_ult_contato is null then 'Lead quente sem nenhum contato registrado'
                else 'Lead quente sem contato há ' || (v_hoje - (l.data_ult_contato at time zone c_tz)::date) || ' dias' end
      from leads l
     where l.temperatura = 'quente'
       and (l.data_ult_contato is null or l.data_ult_contato < v_ref - interval '3 days')
  ),
  numeradas as (
    select b.*, row_number() over (partition by b.motivo order by b.quando nulls first) as n
      from brutas b
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'lead_id', l.id, 'nome', l.nome, 'empresa', l.empresa, 'segmento', l.segmento,
      'etapa', l.etapa, 'telefone', l.telefone, 'responsavel_id', l.responsavel_id,
      'motivo', a.motivo, 'detalhe', a.detalhe
    ) order by a.ordem, a.quando nulls first) filter (where a.n <= c_max), '[]'),
    coalesce((select jsonb_object_agg(motivo, qtd) from (select motivo, count(*) as qtd from brutas group by motivo) q), '{}')
    into v_acoes, v_total
    from numeradas a join leads l on l.id = a.lead_id;

  -- ── Lotes ativos (empresa toda) ──
  with d as (
    select * from public.crm_desempenho('2000-01-01', v_hoje, 'lote') where not total
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'lote_id', lt.id, 'nome', lt.nome, 'status', lt.status, 'disparo', lt.data_disparo,
           'abordados', coalesce(d.abordados, 0),
           'taxa_resposta', case when coalesce(d.abordados, 0) > 0 then round(d.respostas::numeric / d.abordados, 2) end,
           'taxa_reuniao',  case when coalesce(d.respostas, 0) > 0 then round(d.reunioes_marcadas::numeric / d.respostas, 2) end,
           'proximo_toque', (select 'D' || s.dia_offset || ' · ' || s.titulo
                               from public.crm_tasks t join public.crm_cadence_steps s on s.id = t.step_id
                              where t.lote_id = lt.id and not t.concluida and t.due_date >= v_hoje
                              order by t.due_date, s.posicao limit 1)
         ) order by lt.data_disparo), '[]')
    into v_lotes
    from public.crm_lotes lt
    left join d on d.chave = lt.id
   where lt.status <> 'encerrado';

  -- ── Segmentos nos últimos 30 dias (empresa toda) ──
  select coalesce(jsonb_agg(jsonb_build_object(
           'segmento', coalesce(s.nome, 'Sem segmento'), 'segmento_id', d.chave,
           'abordados', d.abordados,
           'taxa_resposta',   case when d.abordados > 0 then round(d.respostas::numeric / d.abordados, 2) end,
           'taxa_reuniao',    case when d.respostas > 0 then round(d.reunioes_marcadas::numeric / d.respostas, 2) end,
           'taxa_fechamento', case when d.reunioes_realizadas > 0 then round(d.fechamentos::numeric / d.reunioes_realizadas, 2) end,
           'ganhos', d.fechamentos,
           'ticket_medio',    case when d.fechamentos > 0 then round(d.faturamento / d.fechamentos, 2) end,
           'faturamento', d.faturamento, 'mrr', d.mrr,
           'faturamento_por_abordado', case when d.abordados > 0 then round(d.faturamento / d.abordados, 2) end
         ) order by d.faturamento desc, d.abordados desc), '[]')
    into v_segs
    from public.crm_desempenho(v_hoje - 30, v_hoje, 'segmento') d
    left join public.crm_segments s on s.id = d.chave
   where not d.total;

  -- ── Meta da semana × realizado até p_dia (só os usuários do gestor) ──
  with m as (
    select * from public.crm_metas_semana
     where semana_inicio = v_semana and responsavel_id = any(v_users) and segmento_id is null
  ),
  r as (
    select * from public.crm_desempenho(v_semana, v_hoje, 'responsavel')
     where not total and chave = any(v_users)
  )
  select jsonb_build_object(
    'semana_inicio', v_semana,
    'meta', case when exists (select 1 from m) then jsonb_build_object(
      'novos_em_cadencia',   (select sum(novos_em_cadencia) from m),
      'toques',              (select sum(toques) from m),
      'ligacoes',            (select sum(ligacoes) from m),
      'visitas',             (select sum(visitas) from m),
      'respostas',           (select sum(respostas) from m),
      'reunioes_marcadas',   (select sum(reunioes_marcadas) from m),
      'reunioes_realizadas', (select sum(reunioes_realizadas) from m),
      'fechamentos',         (select sum(fechamentos) from m),
      'faturamento_implant', (select sum(faturamento_implant) from m),
      'ticket_medio_min',    (select max(ticket_medio_min) from m)
    ) else '{}'::jsonb end,
    'realizado_ate_ontem', jsonb_build_object(
      'novos_em_cadencia',   coalesce((select sum(novos_em_cadencia) from r), 0),
      'toques',              coalesce((select sum(toques) from r), 0),
      'ligacoes',            coalesce((select sum(ligacoes) from r), 0),
      'visitas',             coalesce((select sum(visitas) from r), 0),
      'respostas',           coalesce((select sum(respostas) from r), 0),
      'reunioes_marcadas',   coalesce((select sum(reunioes_marcadas) from r), 0),
      'reunioes_realizadas', coalesce((select sum(reunioes_realizadas) from r), 0),
      'fechamentos',         coalesce((select sum(fechamentos) from r), 0),
      'faturamento_implant', coalesce((select sum(faturamento) from r), 0),
      'toques_previstos',    coalesce((select sum(toques_previstos) from r), 0),
      'toques_no_dia',       coalesce((select sum(toques_no_dia) from r), 0)
    )
  ) into v_meta;

  -- ── Briefings recentes ──
  select coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'tipo', b.tipo, 'titulo', b.titulo, 'foco', s.nome)
                            order by b.dia desc, b.tipo), '[]')
    into v_brief
    from (select * from public.crm_briefings where dia < v_hoje order by dia desc, tipo limit 5) b
    left join public.crm_segments s on s.id = b.foco_segmento;

  return jsonb_build_object(
    'dia',                p_dia,
    'briefing_de',        v_hoje,
    'usuarios',           v_usuarios,
    'ontem',              v_ontem,
    'acoes',              v_acoes,
    'acoes_total',        v_total,
    'lotes_ativos',       v_lotes,
    'segmentos_30d',      v_segs,
    'meta_semana',        v_meta,
    'briefings_recentes', v_brief
  );
end;
$$;
revoke all on function public.crm_resumo_gestor(date) from public, anon;
grant execute on function public.crm_resumo_gestor(date) to authenticated, service_role;

-- ============================================================
-- Escrita: crm_publicar_briefing(payload jsonb) → jsonb
--
-- Upsert do briefing por (dia, tipo): rodar duas vezes não duplica.
-- Cada tarefa só entra se o lead existe, está aberto e pode ser contatado,
-- o responsável está no gestor IA, o canal é válido e ainda não há tarefa do
-- gestor para o mesmo lead, dia e canal. No máximo 40 tarefas do gestor por dia.
-- Devolve { briefing_id, tarefas_criadas, rejeitadas: [{ lead_id, motivo }] }.
-- ============================================================
create or replace function public.crm_publicar_briefing(payload jsonb)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  c_max_dia  constant integer := 40;
  v_users    uuid[] := public.crm_gestor_ia_usuarios();
  v_dia      date;
  v_tipo     text := coalesce(nullif(trim(payload->>'tipo'), ''), 'diario');
  v_titulo   text := nullif(trim(payload->>'titulo'), '');
  v_conteudo text := nullif(trim(payload->>'conteudo'), '');
  v_foco     uuid;
  v_briefing uuid;
  v_ja       integer;
  v_criadas  integer := 0;
  v_rejeit   jsonb := '[]';
  t          jsonb;
  v_lead     public.crm_leads%rowtype;
  v_lead_id  uuid;
  v_resp     uuid;
  v_canal    text;
  v_tit      text;
  v_motivo   text;
  v_prio     integer;
  v_task     uuid;
begin
  if not public.crm_gestor_ia_pode_operar() then
    raise exception 'só admin ou o gestor IA (service_role) publicam briefing' using errcode = '42501';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'payload precisa ser um objeto JSON';
  end if;

  begin
    v_dia := (payload->>'dia')::date;
  exception when others then
    raise exception 'dia inválido: %', payload->>'dia';
  end;
  if v_dia is null then raise exception 'informe o dia do briefing'; end if;
  if v_tipo not in ('diario', 'semanal') then raise exception 'tipo deve ser diario ou semanal'; end if;
  if v_titulo is null or v_conteudo is null then raise exception 'titulo e conteudo são obrigatórios'; end if;

  if nullif(payload->>'foco_segmento', '') is not null then
    begin
      v_foco := (payload->>'foco_segmento')::uuid;
    exception when others then
      v_foco := null;
    end;
    if v_foco is not null and not exists (select 1 from public.crm_segments where id = v_foco) then
      v_foco := null;
    end if;
  end if;

  insert into public.crm_briefings (dia, tipo, titulo, conteudo, foco_segmento, metricas)
  values (v_dia, v_tipo, v_titulo, v_conteudo, v_foco, payload->'metricas')
  on conflict (dia, tipo) do update
     set titulo        = excluded.titulo,
         conteudo      = excluded.conteudo,
         foco_segmento = excluded.foco_segmento,
         metricas      = excluded.metricas,
         -- conteúdo novo volta a aparecer como não lido
         lido_em       = case when public.crm_briefings.conteudo = excluded.conteudo
                              then public.crm_briefings.lido_em end
  returning id into v_briefing;

  select count(*) into v_ja from public.crm_tasks where origem = 'gestor_ia' and due_date = v_dia;

  for t in select value from jsonb_array_elements(coalesce(payload->'tarefas', '[]'::jsonb))
  loop
    v_lead_id := null; v_resp := null;
    begin
      v_lead_id := (t->>'lead_id')::uuid;
      v_resp    := (t->>'responsavel_id')::uuid;
    exception when others then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', t->>'lead_id', 'motivo', 'lead_id ou responsavel_id inválido');
      continue;
    end;
    v_canal  := lower(coalesce(nullif(trim(t->>'canal'), ''), 'outro'));
    v_tit    := nullif(trim(t->>'titulo'), '');
    v_motivo := nullif(trim(t->>'motivo'), '');
    v_prio   := case when (t->>'prioridade') ~ '^\d+$' then (t->>'prioridade')::integer end;

    select * into v_lead from public.crm_leads where id = v_lead_id;
    if not found then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'lead inexistente'); continue;
    end if;
    if v_lead.status <> 'aberto' then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'lead não está aberto (' || v_lead.status || ')'); continue;
    end if;
    if coalesce(v_lead.nao_contatar, false) then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'lead pediu para não ser contatado'); continue;
    end if;
    if v_resp is null or not (v_resp = any(v_users)) then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'responsavel fora da lista do gestor IA'); continue;
    end if;
    if v_canal not in ('ligacao', 'whatsapp', 'email', 'instagram', 'reuniao', 'visita', 'outro') then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'canal inválido: ' || v_canal); continue;
    end if;
    if v_tit is null then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'tarefa sem título'); continue;
    end if;
    if exists (select 1 from public.crm_tasks
                where origem = 'gestor_ia' and lead_id = v_lead_id and due_date = v_dia and canal = v_canal) then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'já existe tarefa do gestor para este lead, dia e canal'); continue;
    end if;
    if v_ja >= c_max_dia then
      v_rejeit := v_rejeit || jsonb_build_object('lead_id', v_lead_id, 'motivo', 'limite de ' || c_max_dia || ' tarefas do gestor por dia'); continue;
    end if;

    insert into public.crm_tasks
      (lead_id, titulo, descricao, due_date, responsavel_id, responsavel_nome, canal,
       origem, prioridade, motivo, briefing_id)
    values
      (v_lead_id, v_tit, v_motivo, v_dia, v_resp,
       (select nullif(trim(full_name), '') from public.nexla_profiles where id = v_resp),
       v_canal, 'gestor_ia', v_prio, v_motivo, v_briefing)
    returning id into v_task;

    insert into public.crm_interactions (lead_id, tipo, conteudo, autor_nome, metadata)
    values (v_lead_id, 'tarefa', 'Gestor IA: ' || v_tit, 'Gestor IA',
            jsonb_build_object('task_id', v_task, 'briefing_id', v_briefing, 'motivo', v_motivo, 'due_date', v_dia));

    v_ja := v_ja + 1;
    v_criadas := v_criadas + 1;
  end loop;

  return jsonb_build_object('briefing_id', v_briefing, 'tarefas_criadas', v_criadas, 'rejeitadas', v_rejeit);
end;
$$;
revoke all on function public.crm_publicar_briefing(jsonb) from public, anon;
grant execute on function public.crm_publicar_briefing(jsonb) to authenticated, service_role;
