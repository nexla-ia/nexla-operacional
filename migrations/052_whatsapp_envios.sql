-- ============================================================
-- Migration 052 — Cobrança: envio pelo WhatsApp (instância Nexla Tech)
--
-- whatsapp_envios: registro de cada mensagem enviada pela Edge Function
-- nexla-whatsapp-enviar (um envio por clique, nunca em massa). Serve para:
--   • mostrar "cobrado hoje às 10:32 · Nexla Tech" no card;
--   • alternar a variação da mensagem (próxima depois da última enviada);
--   • recusar um segundo envio do mesmo ref_id + mes em menos de 12 h.
--
-- Leitura: membros da Nexla. Escrita: só a Edge Function (service role,
-- que ignora RLS). Nenhuma policy de insert/update/delete para o front.
--
-- clients.nome_contato (opcional): como chamar o cliente na mensagem.
-- Quando vazio, a tela usa o primeiro nome tirado do nome do cliente.
--
-- Não altera nenhum dado existente. Idempotente: pode rodar de novo.
-- ============================================================

create extension if not exists "uuid-ossp";

create table if not exists public.whatsapp_envios (
  id          uuid primary key default uuid_generate_v4(),
  criado_em   timestamptz not null default now(),
  enviado_por uuid references auth.users (id) on delete set null,
  telefone    text not null,
  texto       text not null,
  contexto    text not null check (contexto in ('cobranca')),
  ref_id      text,                 -- id da mensalidade / project_entry
  mes         text,                 -- '2026-12'
  variante    int,
  instancia   text,                 -- instância da Evolution usada no envio
  status      text not null check (status in ('enviado', 'erro')),
  erro        text
);

create index if not exists whatsapp_envios_ref_idx
  on public.whatsapp_envios (contexto, ref_id, criado_em desc);
create index if not exists whatsapp_envios_criado_idx
  on public.whatsapp_envios (criado_em desc);

alter table public.whatsapp_envios enable row level security;
revoke all on public.whatsapp_envios from anon;

drop policy if exists "whatsapp_envios_select" on public.whatsapp_envios;
create policy "whatsapp_envios_select" on public.whatsapp_envios
  for select to authenticated using (public.nexla_is_member());

-- ── Contato do cliente (opcional) ───────────────────────────
alter table public.clients add column if not exists nome_contato text;
