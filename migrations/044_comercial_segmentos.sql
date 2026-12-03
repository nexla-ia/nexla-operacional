-- ============================================================
-- Migration 044 — Comercial: segmentos, planos e qualificação do lead
--
-- Segmento (nicho) vira entidade própria para comparar qual rende mais.
-- Cada segmento tem playbook (dores, objeções, perguntas), régua padrão
-- e planos. O lead ganha os campos de qualificação da prospecção em lote.
--
-- Leitura: qualquer membro da Nexla. Escrita de segmentos e planos: só admin.
-- Idempotente: pode rodar mais de uma vez.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Segmentos ────────────────────────────────────────────────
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

-- ── Planos / ofertas (gerais ou de um segmento) ──────────────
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

-- ── Campos novos no lead ─────────────────────────────────────
alter table public.crm_leads
  add column if not exists segmento_id    uuid references public.crm_segments (id) on delete set null,
  add column if not exists tratamento     text,      -- 'Dr.', 'Dra.', 'Sr.', 'Sra.' ou vazio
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
create index if not exists crm_planos_segmento_idx on public.crm_planos (segmento_id, posicao);

-- ── Triggers ─────────────────────────────────────────────────
drop trigger if exists crm_segments_updated_at on public.crm_segments;
create trigger crm_segments_updated_at
  before update on public.crm_segments
  for each row execute procedure public.nexla_set_updated_at();

drop trigger if exists crm_segments_set_user_id on public.crm_segments;
create trigger crm_segments_set_user_id
  before insert on public.crm_segments
  for each row execute procedure public.nexla_set_user_id();

-- ── RLS: membro lê, admin escreve ────────────────────────────
alter table public.crm_segments enable row level security;
alter table public.crm_planos   enable row level security;

drop policy if exists "crm_segments_select" on public.crm_segments;
drop policy if exists "crm_segments_admin"  on public.crm_segments;
drop policy if exists "crm_planos_select"   on public.crm_planos;
drop policy if exists "crm_planos_admin"    on public.crm_planos;

create policy "crm_segments_select" on public.crm_segments for select using (public.nexla_is_member());
create policy "crm_segments_admin"  on public.crm_segments for all
  using (public.nexla_is_admin()) with check (public.nexla_is_admin());
create policy "crm_planos_select"   on public.crm_planos   for select using (public.nexla_is_member());
create policy "crm_planos_admin"    on public.crm_planos   for all
  using (public.nexla_is_admin()) with check (public.nexla_is_admin());
