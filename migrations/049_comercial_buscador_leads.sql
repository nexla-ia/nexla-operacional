-- ============================================================
-- Migration 049 — Comercial: Buscador de Leads (Fase 5)
--
-- Substitui o fluxo do n8n "Comercial · Buscar leads no Google Maps".
-- A Edge Function nexla-buscador-leads busca no Google Places, confere o
-- WhatsApp na Evolution e grava aqui (service role). O front só lê e age
-- pelas funções abaixo.
--
--   * crm_segments.termos_busca        — buscas padrão do segmento ("termo | área")
--   * app_settings.buscador_limite_diario — teto de chamadas ao Google por dia
--   * crm_buscas / crm_busca_resultados — histórico de execuções e resultados
--   * crm_busca_descartados            — lugares que nunca mais aparecem
--   * crm_leads.google_place_id        — deduplicação de verdade (+ backfill da tag gmaps:)
--   * etapa "Na base" no funil Prospecção — lead adicionado, ainda sem lote
--   * crm_pode_buscar(), crm_buscador_uso_hoje(), crm_busca_adicionar(),
--     crm_busca_descartar(), crm_busca_mudar_classe()
--
-- Acesso: admin ou quem tem a tela 'com-buscador' em nexla_tela_acesso.
-- Os segredos (Google, Evolution) ficam só nas Secrets da Edge Function.
-- Rodar depois da 044–048. Idempotente: pode rodar mais de uma vez.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Configuração ─────────────────────────────────────────────
alter table public.crm_segments
  add column if not exists termos_busca text[] not null default '{}';

alter table public.app_settings
  add column if not exists buscador_limite_diario integer not null default 200;

-- ── Execuções do buscador ────────────────────────────────────
create table if not exists public.crm_buscas (
  id               uuid primary key default uuid_generate_v4(),
  user_id          uuid references auth.users (id) on delete set null,
  segmento_id      uuid references public.crm_segments (id) on delete set null,
  cidade           text not null,
  uf               text not null,
  termos           text[] not null,
  min_avaliacoes_a integer not null default 50,
  status           text not null default 'rodando' check (status in ('rodando', 'ok', 'erro')),
  chamadas_google  integer not null default 0,
  encontrados      integer not null default 0,
  ja_no_crm        integer not null default 0,
  com_whatsapp     integer not null default 0,
  erro             text,
  avisos           text[] not null default '{}', -- ex.: tempo esgotado antes de um termo, Evolution fora
  iniciado_em      timestamptz not null default now(),
  terminado_em     timestamptz
);
create index if not exists crm_buscas_ini_idx on public.crm_buscas (iniciado_em desc);

-- Resultados de cada busca (a "área de espera" antes de virar lead)
create table if not exists public.crm_busca_resultados (
  id             uuid primary key default uuid_generate_v4(),
  busca_id       uuid not null references public.crm_buscas (id) on delete cascade,
  place_id       text not null,
  nome           text not null,
  telefone       text,               -- só dígitos, com 55
  telefone_tipo  text check (telefone_tipo in ('celular', 'fixo', 'outro')),
  whatsapp       boolean,            -- null = não verificado
  area_atuacao   text,
  classe         text check (classe in ('A', 'B', 'C')),
  nota           numeric(2,1),
  avaliacoes     integer not null default 0,
  endereco       text,
  site           text,
  maps_url       text,
  status         text not null default 'novo'
                   check (status in ('novo', 'adicionado', 'descartado', 'ja_no_crm')),
  lead_id        uuid references public.crm_leads (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (busca_id, place_id)
);
create index if not exists crm_busca_resultados_busca_idx on public.crm_busca_resultados (busca_id);

-- Lugares descartados nunca mais aparecem nas próximas buscas
create table if not exists public.crm_busca_descartados (
  place_id       text primary key,
  motivo         text,
  descartado_por uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);

-- ── Lead guarda o ID do Google ───────────────────────────────
alter table public.crm_leads
  add column if not exists google_place_id text;

-- Backfill ANTES do índice único: leads do fluxo do n8n têm a tag 'gmaps:<place_id>'.
-- Se dois leads tiverem a mesma tag, só o mais antigo recebe o place_id
-- (senão o índice único não pode ser criado).
with tag as (
  select l.id, substring(t from 7) as pid, l.created_at
  from public.crm_leads l, unnest(l.tags) t
  where t like 'gmaps:%' and l.google_place_id is null
),
um as (
  select distinct on (pid) id, pid
  from tag
  where pid <> ''
    and not exists (select 1 from public.crm_leads x where x.google_place_id = tag.pid)
  order by pid, created_at, id
)
update public.crm_leads l
   set google_place_id = um.pid
  from um
 where l.id = um.id and l.google_place_id is null;

create unique index if not exists crm_leads_google_place_uidx
  on public.crm_leads (google_place_id) where google_place_id is not null;

-- ── Etapa "Na base" no funil Prospecção ──────────────────────
-- Lead adicionado pelo buscador, esperando um lote (o lote move para "Na cadência").
insert into public.crm_stages (funil_id, nome, cor, posicao, alerta_dias, tipo)
select f.id, 'Na base', '#475569', -1, null, 'aberto'
from (select id from public.crm_funnels where nome = 'Prospecção' order by posicao limit 1) f
where not exists (select 1 from public.crm_stages s where s.funil_id = f.id and s.nome = 'Na base');

-- ── Seed: buscas padrão da Advocacia ─────────────────────────
update public.crm_segments
   set termos_busca = array[
     'escritório de advocacia',
     'advogado',
     'advogado previdenciário INSS | Previdenciário',
     'advogado trabalhista | Trabalhista',
     'advogado divórcio inventário | Família',
     'advogado criminal | Criminal',
     'advogado tributário empresarial | Tributário',
     'advogado agronegócio | Agronegócio',
     'sociedade de advogados',
     'advogado consumidor bancário | Consumidor'
   ]
 where nome = 'Advocacia' and termos_busca = '{}';

-- ── Acesso ───────────────────────────────────────────────────
create or replace function public.crm_pode_buscar()
returns boolean language plpgsql stable security definer
set search_path = public as $$
begin
  return public.nexla_is_admin() or public.nexla_tem_tela('com-buscador');
end;
$$;
revoke all on function public.crm_pode_buscar() from public, anon;
grant execute on function public.crm_pode_buscar() to authenticated;

-- ── RLS: leitura para quem pode buscar; escrita só pela Edge Function e pelas funções ──
alter table public.crm_buscas            enable row level security;
alter table public.crm_busca_resultados  enable row level security;
alter table public.crm_busca_descartados enable row level security;

drop policy if exists "crm_buscas_select" on public.crm_buscas;
create policy "crm_buscas_select" on public.crm_buscas
  for select using (public.crm_pode_buscar());
drop policy if exists "crm_busca_resultados_select" on public.crm_busca_resultados;
create policy "crm_busca_resultados_select" on public.crm_busca_resultados
  for select using (public.crm_pode_buscar());
drop policy if exists "crm_busca_descartados_select" on public.crm_busca_descartados;
create policy "crm_busca_descartados_select" on public.crm_busca_descartados
  for select using (public.crm_pode_buscar());

revoke all on public.crm_buscas, public.crm_busca_resultados, public.crm_busca_descartados from anon;
revoke insert, update, delete on public.crm_buscas, public.crm_busca_resultados, public.crm_busca_descartados from authenticated;
grant select on public.crm_buscas, public.crm_busca_resultados, public.crm_busca_descartados to authenticated;

-- ── Uso do dia (linha de custo da tela) ──────────────────────
-- Dia no fuso de Rondônia. app_settings só é legível por admin: a função
-- devolve o limite para quem tem a tela.
create or replace function public.crm_buscador_uso_hoje()
returns jsonb language plpgsql stable security definer
set search_path = public as $$
declare
  v_inicio timestamptz := date_trunc('day', now() at time zone 'America/Porto_Velho') at time zone 'America/Porto_Velho';
  v_limite integer;
  v_usado  integer;
begin
  if not public.crm_pode_buscar() then
    raise exception 'sem acesso ao buscador de leads' using errcode = '42501';
  end if;
  select coalesce((select buscador_limite_diario from public.app_settings where id = 1), 200) into v_limite;
  select coalesce(sum(chamadas_google), 0) into v_usado from public.crm_buscas where iniciado_em >= v_inicio;
  return jsonb_build_object('limite', v_limite, 'usado', v_usado);
end;
$$;
revoke all on function public.crm_buscador_uso_hoje() from public, anon;
grant execute on function public.crm_buscador_uso_hoje() to authenticated;

-- ── Adicionar à base ─────────────────────────────────────────
-- Cria os leads SEM lote (funil Prospecção, etapa "Na base"). Não duplica:
-- on conflict no google_place_id; resultados "já no CRM" / já adicionados
-- contam como existentes. Devolve { criados, existentes, lead_ids }.
create or replace function public.crm_busca_adicionar(p_resultado_ids uuid[], p_responsavel uuid default null)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  r           record;
  v_lead      uuid;
  v_criados   integer := 0;
  v_existentes integer := 0;
  v_lead_ids  uuid[] := '{}';
  v_funil     uuid;
  v_stage     uuid;
  v_resp      uuid := coalesce(p_responsavel, auth.uid());
  v_resp_nome text;
  v_obs       text;
  v_tel       text;
  d           text;
begin
  if not public.crm_pode_buscar() then
    raise exception 'sem acesso ao buscador de leads' using errcode = '42501';
  end if;

  select id into v_funil from public.crm_funnels where nome = 'Prospecção' order by posicao limit 1;
  if v_funil is not null then
    select id into v_stage from public.crm_stages where funil_id = v_funil and nome = 'Na base' limit 1;
  end if;
  select full_name into v_resp_nome from public.nexla_profiles where id = v_resp;

  for r in
    select res.*, b.segmento_id, b.cidade
    from public.crm_busca_resultados res
    join public.crm_buscas b on b.id = res.busca_id
    where res.id = any(p_resultado_ids) and res.status <> 'descartado'
  loop
    v_lead := r.lead_id;

    if r.status = 'novo' then
      -- telefone no formato do CRM: (69) 99999-9999
      d := coalesce(r.telefone, '');
      v_tel := case
        when length(d) = 13 then format('(%s) %s-%s', substr(d, 3, 2), substr(d, 5, 5), substr(d, 10, 4))
        when length(d) = 12 then format('(%s) %s-%s', substr(d, 3, 2), substr(d, 5, 4), substr(d, 9, 4))
        else nullif(d, '')
      end;
      v_obs := concat_ws(E'\n',
        case when r.nota is not null then format('Google: nota %s (%s avaliações)', r.nota, r.avaliacoes) end,
        case when r.endereco is not null then 'Endereço: ' || r.endereco end,
        case when r.site     is not null then 'Site: ' || r.site end,
        case when r.maps_url is not null then 'Maps: ' || r.maps_url end,
        case r.telefone_tipo
          when 'fixo'  then 'Atenção: telefone fixo — confira se tem WhatsApp antes de colocar num lote.'
          when 'outro' then 'Atenção: 0800 / central de atendimento — procure outro contato.'
        end,
        case when r.telefone is null then 'Atenção: sem telefone no Google.' end
      );

      insert into public.crm_leads (
        funil_id, stage_id, nome, empresa, telefone, google_place_id, segmento_id, cidade,
        area_atuacao, classe, origem, fonte_lead, temperatura, responsavel_id, responsavel_nome,
        tags, observacoes
      ) values (
        v_funil, v_stage, r.nome, r.nome, v_tel, r.place_id, r.segmento_id, r.cidade,
        r.area_atuacao, r.classe, 'Prospecção ativa', 'Google Maps', 'frio', v_resp, v_resp_nome,
        array[case r.whatsapp when true then 'whatsapp-ok' when false then 'sem-whatsapp' else 'whatsapp-nao-verificado' end],
        nullif(v_obs, '')
      )
      on conflict (google_place_id) where google_place_id is not null do nothing
      returning id into v_lead;

      if v_lead is null then
        select id into v_lead from public.crm_leads where google_place_id = r.place_id;
        v_existentes := v_existentes + 1;
      else
        v_criados := v_criados + 1;
      end if;

      update public.crm_busca_resultados set status = 'adicionado', lead_id = v_lead where id = r.id;
    else
      v_existentes := v_existentes + 1;
    end if;

    if v_lead is not null then v_lead_ids := v_lead_ids || v_lead; end if;
  end loop;

  return jsonb_build_object('criados', v_criados, 'existentes', v_existentes, 'lead_ids', to_jsonb(v_lead_ids));
end;
$$;
revoke all on function public.crm_busca_adicionar(uuid[], uuid) from public, anon;
grant execute on function public.crm_busca_adicionar(uuid[], uuid) to authenticated;

-- ── Descartar ────────────────────────────────────────────────
create or replace function public.crm_busca_descartar(p_resultado_ids uuid[], p_motivo text default null)
returns integer language plpgsql security definer
set search_path = public as $$
declare v_n integer;
begin
  if not public.crm_pode_buscar() then
    raise exception 'sem acesso ao buscador de leads' using errcode = '42501';
  end if;

  insert into public.crm_busca_descartados (place_id, motivo, descartado_por)
  select distinct res.place_id, nullif(trim(p_motivo), ''), auth.uid()
  from public.crm_busca_resultados res
  where res.id = any(p_resultado_ids) and res.status = 'novo'
  on conflict (place_id) do nothing;

  update public.crm_busca_resultados set status = 'descartado'
   where id = any(p_resultado_ids) and status = 'novo';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.crm_busca_descartar(uuid[], text) from public, anon;
grant execute on function public.crm_busca_descartar(uuid[], text) to authenticated;

-- ── Classe editável na tabela de resultados ──────────────────
create or replace function public.crm_busca_mudar_classe(p_resultado_ids uuid[], p_classe text)
returns integer language plpgsql security definer
set search_path = public as $$
declare v_n integer;
begin
  if not public.crm_pode_buscar() then
    raise exception 'sem acesso ao buscador de leads' using errcode = '42501';
  end if;
  if p_classe not in ('A', 'B', 'C') then
    raise exception 'classe inválida: %', p_classe using errcode = '22023';
  end if;
  update public.crm_busca_resultados set classe = p_classe
   where id = any(p_resultado_ids) and status = 'novo';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.crm_busca_mudar_classe(uuid[], text) from public, anon;
grant execute on function public.crm_busca_mudar_classe(uuid[], text) to authenticated;
