-- ============================================================
-- Migration 051 — Comercial: materiais do segmento
--
-- Biblioteca de materiais de venda por segmento: apresentação da reunião,
-- propostas modelo, depoimentos em vídeo, prints, tabela de pacotes.
-- Os arquivos ficam no bucket PRIVADO `comercial-materiais`; o front só
-- gera URLs assinadas (com prazo) na hora de abrir ou copiar.
-- Templates citam um material por `{{material:<chave>}}`.
--
-- Leitura: qualquer membro. Subir, editar e arquivar: só admin.
-- Não altera nenhum lead, tarefa, régua ou template existente.
-- Idempotente: pode rodar de novo.
-- ============================================================

create extension if not exists "uuid-ossp";

-- ── Tabela ───────────────────────────────────────────────────
create table if not exists public.crm_segment_materials (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid references auth.users (id) on delete set null,
  segmento_id   uuid not null references public.crm_segments (id) on delete cascade,
  titulo        text not null,
  descricao     text,
  tipo          text not null default 'pdf'
                  check (tipo in ('pdf', 'apresentacao', 'video', 'imagem', 'planilha', 'link', 'outro')),
  chave         text check (chave is null or chave ~ '^[a-z0-9_]+$'),
  storage_path  text,
  url_externa   text,
  nome_arquivo  text,
  mime          text,
  tamanho_bytes bigint,
  principal     boolean not null default false,
  arquivado     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- ou é um arquivo no bucket, ou é só um link
  constraint crm_segment_materials_origem_check check (storage_path is not null or url_externa is not null)
);

create index if not exists crm_segment_materials_seg_idx
  on public.crm_segment_materials (segmento_id, arquivado);
-- Uma chave por segmento entre os materiais ativos
create unique index if not exists crm_segment_materials_chave_uk
  on public.crm_segment_materials (segmento_id, chave) where chave is not null and not arquivado;

-- ── Triggers ─────────────────────────────────────────────────
drop trigger if exists crm_segment_materials_set_user_id on public.crm_segment_materials;
create trigger crm_segment_materials_set_user_id
  before insert on public.crm_segment_materials
  for each row execute function public.nexla_set_user_id();

drop trigger if exists crm_segment_materials_updated_at on public.crm_segment_materials;
create trigger crm_segment_materials_updated_at
  before update on public.crm_segment_materials
  for each row execute function public.nexla_set_updated_at();

-- ── RLS: membro lê, admin escreve, anon nada ─────────────────
alter table public.crm_segment_materials enable row level security;
revoke all on public.crm_segment_materials from anon;

drop policy if exists "crm_segment_materials_select" on public.crm_segment_materials;
drop policy if exists "crm_segment_materials_insert" on public.crm_segment_materials;
drop policy if exists "crm_segment_materials_update" on public.crm_segment_materials;
drop policy if exists "crm_segment_materials_delete" on public.crm_segment_materials;

create policy "crm_segment_materials_select" on public.crm_segment_materials
  for select to authenticated using (public.nexla_is_member());
create policy "crm_segment_materials_insert" on public.crm_segment_materials
  for insert to authenticated with check (public.nexla_is_admin());
create policy "crm_segment_materials_update" on public.crm_segment_materials
  for update to authenticated using (public.nexla_is_admin()) with check (public.nexla_is_admin());
create policy "crm_segment_materials_delete" on public.crm_segment_materials
  for delete to authenticated using (public.nexla_is_admin());

-- ── Histórico do lead: interação "material" (link enviado) ───
-- Troca a check de tipo pelo conteúdo (não pelo nome), como na 045.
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
                  'tarefa', 'ganho', 'perdido', 'visita', 'resposta', 'material'));

-- ── Storage: bucket privado, 50 MB, só os tipos aceitos ──────
-- Se o SQL Editor não tiver permissão no schema storage, siga o passo
-- manual em migrations/README.md (seção 051).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'comercial-materiais', 'comercial-materiais', false, 52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png', 'image/jpeg', 'image/webp',
    'video/mp4'
  ]
)
on conflict (id) do update
  set public             = false,   -- nunca público, mesmo se alguém mudou no painel
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Policies do storage.objects só para este bucket. Sem leitura pública:
-- quem não tem login só abre por URL assinada, até ela vencer.
drop policy if exists "nexla_materiais_select" on storage.objects;
drop policy if exists "nexla_materiais_insert" on storage.objects;
drop policy if exists "nexla_materiais_update" on storage.objects;
drop policy if exists "nexla_materiais_delete" on storage.objects;

create policy "nexla_materiais_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'comercial-materiais' and public.nexla_is_member());
create policy "nexla_materiais_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'comercial-materiais' and public.nexla_is_admin());
create policy "nexla_materiais_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'comercial-materiais' and public.nexla_is_admin())
  with check (bucket_id = 'comercial-materiais' and public.nexla_is_admin());
create policy "nexla_materiais_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'comercial-materiais' and public.nexla_is_admin());
