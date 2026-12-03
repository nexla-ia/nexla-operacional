-- ============================================================
-- Migration 046 — Comercial: mensagens prontas (templates) por toque
--
-- Cada passo da régua de um segmento tem a mensagem pronta, com variáveis:
--   {{tratamento}} {{nome}} {{nome_completo}} {{empresa}} {{area}}
--   {{cidade}} {{demo_url}} {{vendedor}} {{dia}} {{hora}}
-- Um passo pode ter mais de um template (ex.: roteiro da ligação + áudio
-- para quando não atende). step_id null = template avulso do segmento
-- (ex.: confirmação de reunião). corpo vazio = só instrução (observacao).
--
-- Leitura: qualquer membro. Escrita: só admin.
-- ============================================================

create extension if not exists "uuid-ossp";

create table if not exists public.crm_templates (
  id          uuid primary key default uuid_generate_v4(),
  segmento_id uuid references public.crm_segments (id) on delete cascade,
  step_id     uuid references public.crm_cadence_steps (id) on delete cascade,
  canal       text not null,
  titulo      text not null,
  corpo       text not null,
  observacao  text,            -- dica de uso ("não atendeu: mande áudio de 20s")
  posicao     integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists crm_templates_step_idx     on public.crm_templates (step_id, posicao);
create index if not exists crm_templates_segmento_idx on public.crm_templates (segmento_id);

drop trigger if exists crm_templates_updated_at on public.crm_templates;
create trigger crm_templates_updated_at
  before update on public.crm_templates
  for each row execute procedure public.nexla_set_updated_at();

alter table public.crm_templates enable row level security;

drop policy if exists "crm_templates_select" on public.crm_templates;
drop policy if exists "crm_templates_admin"  on public.crm_templates;

create policy "crm_templates_select" on public.crm_templates for select using (public.nexla_is_member());
create policy "crm_templates_admin"  on public.crm_templates for all
  using (public.nexla_is_admin()) with check (public.nexla_is_admin());
