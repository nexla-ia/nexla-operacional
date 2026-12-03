-- ============================================================
-- Migration 045 — Comercial: lotes de prospecção
--
-- Lote = coorte de leads que começa junto (disparo numa terça) e recebe
-- cada toque da régua no mesmo dia: due_date = data_disparo + dia_offset.
-- Também: resultado do toque, passos só para algumas classes (visita só
-- para classe A), canal Visita e a interação "resposta" do lead.
-- Idempotente: pode rodar mais de uma vez.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Lotes ────────────────────────────────────────────────────
-- status: só 'encerrado' é decisivo. 'preparando' (antes do disparo) e
-- 'em_cadencia' (a partir do disparo) a tela deriva de data_disparo.
create table if not exists public.crm_lotes (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid references auth.users (id) on delete set null,
  nome           text not null,               -- 'Advocacia · Vilhena · #3'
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

alter table public.crm_leads drop constraint if exists crm_leads_lote_fk;
alter table public.crm_leads add constraint crm_leads_lote_fk
  foreign key (lote_id) references public.crm_lotes (id) on delete set null;

-- ── Tarefas: vínculo com o lote e resultado do toque ─────────
alter table public.crm_tasks
  add column if not exists lote_id   uuid references public.crm_lotes (id) on delete set null,
  add column if not exists resultado text
    check (resultado in ('feito', 'sem_resposta', 'nao_atendeu', 'respondeu', 'pulado', 'cancelado'));

-- ── Passos só para algumas classes (null = todas) ────────────
-- dia_offset negativo é permitido: D-1 = preparação na véspera do disparo.
alter table public.crm_cadence_steps
  add column if not exists somente_classes text[];

-- ── Canal novo: visita presencial ────────────────────────────
-- Remove as checks antigas de canal pelo conteúdo (o nome gerado pelo
-- Postgres pode variar) e recria com 'visita'.
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tabela
    from pg_constraint c
    where c.contype = 'c'
      and c.conrelid in ('public.crm_cadence_steps'::regclass, 'public.crm_tasks'::regclass)
      and pg_get_constraintdef(c.oid) like '%canal%'
  loop
    execute format('alter table %s drop constraint %I', r.tabela, r.conname);
  end loop;
end $$;

alter table public.crm_cadence_steps add constraint crm_cadence_steps_canal_check
  check (canal in ('ligacao', 'whatsapp', 'email', 'instagram', 'reuniao', 'visita', 'outro'));
alter table public.crm_tasks add constraint crm_tasks_canal_check
  check (canal in ('ligacao', 'whatsapp', 'email', 'instagram', 'reuniao', 'visita', 'outro'));

-- ── Interações novas: visita e resposta do lead ──────────────
do $$
declare r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.contype = 'c'
      and c.conrelid = 'public.crm_interactions'::regclass
      and pg_get_constraintdef(c.oid) like '%tipo%'
  loop
    execute format('alter table public.crm_interactions drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.crm_interactions add constraint crm_interactions_tipo_check
  check (tipo in ('nota', 'ligacao', 'whatsapp', 'email', 'reuniao', 'proposta', 'etapa',
                  'tarefa', 'ganho', 'perdido', 'visita', 'resposta'));

-- ── Índices ──────────────────────────────────────────────────
create index if not exists crm_tasks_lote_idx on public.crm_tasks (lote_id, due_date);
create index if not exists crm_lotes_disparo_idx on public.crm_lotes (data_disparo desc);

-- ── Triggers ─────────────────────────────────────────────────
drop trigger if exists crm_lotes_updated_at on public.crm_lotes;
create trigger crm_lotes_updated_at
  before update on public.crm_lotes
  for each row execute procedure public.nexla_set_updated_at();

drop trigger if exists crm_lotes_set_user_id on public.crm_lotes;
create trigger crm_lotes_set_user_id
  before insert on public.crm_lotes
  for each row execute procedure public.nexla_set_user_id();

-- ── RLS: qualquer membro da Nexla (mesmo padrão das tabelas crm_*) ──
alter table public.crm_lotes enable row level security;

drop policy if exists "crm_lotes_all" on public.crm_lotes;
create policy "crm_lotes_all" on public.crm_lotes
  for all using (public.nexla_is_member()) with check (public.nexla_is_member());
