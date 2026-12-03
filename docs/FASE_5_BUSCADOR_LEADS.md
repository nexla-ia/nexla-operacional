# Fase 5 · Buscador de Leads

> Complemento do `docs/PLANO_COMERCIAL.md`, para o Claude Code implementar no `nexla-operacional`.
> Substitui o fluxo do n8n "Comercial · Buscar leads no Google Maps": a busca passa a rodar dentro do próprio sistema.
> Siga o padrão já usado no **Radar de Editais** (`supabase/functions/nexla-radar-editais`, migrations 041–043): Edge Function que busca fora, grava no banco, histórico de execuções e controle de acesso por tela (`nexla_tem_tela`).

## Como usar

Salve como `docs/FASE_5_BUSCADOR_LEADS.md` e cole no Claude Code:

```
Leia docs/FASE_5_BUSCADOR_LEADS.md e implemente. Use o próximo número de migration livre.
Siga o padrão do Radar de Editais (Edge Function, histórico de execuções, nexla_tem_tela) e das telas do módulo Comercial.
Antes de codar, me mostre os arquivos e as migrations que vai criar.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## Objetivo

Nova tela **Comercial › Buscador**. Você:

1. escolhe o segmento, a cidade e a UF;
2. as buscas do segmento já vêm preenchidas (dá para editar);
3. clica em **Buscar**;
4. o sistema busca no Google Places, descarta fechados, fora da cidade e quem já está no CRM, e confere quem tem WhatsApp;
5. os resultados aparecem numa tabela, com filtros e seleção;
6. você escolhe o que fazer com os selecionados: **Adicionar à base**, **Criar lote** ou **Descartar**.

Nenhuma chave fica no front nem no repositório: o Google e a Evolution são chamados só pela Edge Function, com segredos do Supabase.

---

## 1. Segredos da Edge Function

Configurados no Supabase (Edge Functions › Secrets), **não** no código:

| Segredo | Valor |
|---|---|
| `GOOGLE_PLACES_API_KEY` | chave do projeto apis2-nexla, restrita à Places API (New) |
| `EVOLUTION_URL` | `https://evolutionapi.nexladesenvolvimento.com.br` |
| `EVOLUTION_APIKEY` | chave da Evolution |
| `EVOLUTION_INSTANCE` | `NEXLA` |

A instância é usada **só** para verificar se o número tem WhatsApp, nunca para enviar mensagem.

---

## 2. Migration `NNN_comercial_buscador_leads.sql`

```sql
-- Buscas padrão de cada segmento: uma por linha, "termo | área"
alter table public.crm_segments
  add column if not exists termos_busca text[] not null default '{}';

-- Limite diário de chamadas ao Google (controle de custo)
alter table public.app_settings
  add column if not exists buscador_limite_diario integer not null default 200;

-- Cada execução do buscador
create table if not exists public.crm_buscas (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid references auth.users (id) on delete set null,
  segmento_id    uuid references public.crm_segments (id) on delete set null,
  cidade         text not null,
  uf             text not null,
  termos         text[] not null,
  min_avaliacoes_a integer not null default 50,
  status         text not null default 'rodando' check (status in ('rodando', 'ok', 'erro')),
  chamadas_google integer not null default 0,
  encontrados    integer not null default 0,
  ja_no_crm      integer not null default 0,
  com_whatsapp   integer not null default 0,
  erro           text,
  iniciado_em    timestamptz not null default now(),
  terminado_em   timestamptz
);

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

-- Lugares descartados nunca mais aparecem nas próximas buscas
create table if not exists public.crm_busca_descartados (
  place_id     text primary key,
  motivo       text,
  descartado_por uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

-- Lead guarda o ID do Google, para deduplicar de verdade
alter table public.crm_leads
  add column if not exists google_place_id text;
create unique index if not exists crm_leads_google_place_uidx
  on public.crm_leads (google_place_id) where google_place_id is not null;

-- Backfill: leads que vieram do fluxo do n8n têm a tag 'gmaps:<place_id>'
update public.crm_leads l
   set google_place_id = substring(t from 7)
  from unnest(l.tags) t
 where t like 'gmaps:%' and l.google_place_id is null;
```

- RLS em `crm_buscas`, `crm_busca_resultados` e `crm_busca_descartados`: leitura para quem tem a tela do Buscador (`nexla_tem_tela('com-buscador')` ou o equivalente que vocês usam); escrita só pela Edge Function (service role) e pelas funções abaixo. `revoke all ... from anon`.
- Seed: preencher `termos_busca` do segmento Advocacia com:
  - `escritório de advocacia`
  - `advogado`
  - `advogado previdenciário INSS | Previdenciário`
  - `advogado trabalhista | Trabalhista`
  - `advogado divórcio inventário | Família`
  - `advogado criminal | Criminal`
  - `advogado tributário empresarial | Tributário`
  - `advogado agronegócio | Agronegócio`
  - `sociedade de advogados`
  - `advogado consumidor bancário | Consumidor`

---

## 3. Edge Function `nexla-buscador-leads`

Chamada pelo front com `supabase.functions.invoke('nexla-buscador-leads', { body })`, com o JWT do usuário. A função confere se o usuário tem acesso à tela do Buscador; se não tiver, responde 403.

**Entrada:**

```json
{ "segmento_id": "uuid", "cidade": "Vilhena", "uf": "RO",
  "termos": ["escritório de advocacia", "advogado previdenciário INSS | Previdenciário"],
  "min_avaliacoes_a": 50 }
```

**O que faz:**

1. **Limite de custo**: soma `chamadas_google` das buscas de hoje. Se esta busca pode passar de `buscador_limite_diario` (cada termo usa até 3 chamadas), responde erro claro: "Limite diário do Google atingido (200). Tente amanhã ou aumente em Configurações."
2. Cria a linha em `crm_buscas` com status `rodando`.
3. Para cada termo, chama `POST https://places.googleapis.com/v1/places:searchText`:
   - headers `X-Goog-Api-Key` (segredo) e `X-Goog-FieldMask: places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.internationalPhoneNumber,places.rating,places.userRatingCount,places.websiteUri,places.googleMapsUri,places.businessStatus,nextPageToken`;
   - body `{ textQuery: "<termo> em <cidade> <UF>", languageCode: "pt-BR", regionCode: "BR", pageSize: 20 }`;
   - paginação com `pageToken` até 3 páginas, com 2 s entre páginas;
   - retentativa em 429 ou 5xx; conta cada chamada em `chamadas_google`.
4. **Normaliza**, como o fluxo do n8n já faz:
   - descarta `businessStatus` diferente de `OPERATIONAL` e endereço fora da cidade (comparação sem acento e sem maiúsculas);
   - deduplica por `place_id` entre os termos;
   - telefone: só dígitos com 55; tipo `celular` (11 dígitos depois do 55, terceiro dígito 9), `fixo` (10 dígitos) ou `outro` (0800, 0300, 4004 etc.);
   - área: pelo nome do lugar (previd/inss/aposent/bpc/loas → Previdenciário; trabalh → Trabalhista; família/divórcio/inventário/pensão → Família; crimin/penal → Criminal; tribut/fiscal → Tributário; agro/agrári/rural → Agronegócio; consumidor/aéreo → Consumidor; bancári → Bancário; empresar → Empresarial); se não achar, a área do termo;
   - classe: `A` se `avaliacoes >= min_avaliacoes_a`, senão `B`.
5. **Já está no CRM?** Marca `status = 'ja_no_crm'` (e preenche `lead_id`) quando o `place_id` bate com `crm_leads.google_place_id` ou o telefone bate com algum lead (comparando só dígitos, com e sem o 9º dígito). Pula de vez os `place_id` em `crm_busca_descartados`.
6. **WhatsApp**: para os resultados novos com telefone `celular` ou `fixo`, chama `POST {EVOLUTION_URL}/chat/whatsappNumbers/{EVOLUTION_INSTANCE}` com header `apikey` e body `{ "numbers": [...] }`, em blocos de 50. Compara número com e sem o 9º dígito. Se a Evolution falhar, deixa `whatsapp = null` e segue.
7. Grava tudo em `crm_busca_resultados`, atualiza os totais e `status = 'ok'` em `crm_buscas`. Em erro: `status = 'erro'` e a mensagem em `erro`.
8. Responde `{ busca_id, encontrados, ja_no_crm, novos, com_whatsapp }`.

Respeitar o limite de tempo da Edge Function como o Radar faz (orçamento de tempo, parar de iniciar chamadas perto do limite e gravar o que já tem).

---

## 4. Funções SQL das ações

`security definer`, conferindo se o usuário tem a tela do Buscador:

- **`crm_busca_adicionar(p_resultado_ids uuid[], p_responsavel uuid default null) returns jsonb`**
  Cria os leads em `crm_leads` **sem lote**: `nome` e `empresa` = nome do lugar, `telefone`, `google_place_id`, `segmento_id` e `cidade` da busca, `area_atuacao`, `classe`, `origem = 'Prospecção ativa'`, `fonte_lead = 'Google Maps'`, `temperatura = 'frio'`, `responsavel_id`, tags `whatsapp-ok`/`sem-whatsapp`/`whatsapp-nao-verificado`, e `observacoes` com nota, avaliações, endereço, site, link do Maps e o aviso de fixo ou 0800. Usa `on conflict (google_place_id) do nothing`. Marca os resultados como `adicionado` com o `lead_id`. Devolve quantos criou e quantos já existiam.
- **`crm_busca_descartar(p_resultado_ids uuid[], p_motivo text default null)`**
  Marca como `descartado` e grava os `place_id` em `crm_busca_descartados`.

**Criar lote** não precisa de função nova: a tela chama `crm_busca_adicionar` e abre o fluxo de **criar lote** que já existe, com os leads recém-criados pré-selecionados (segmento e cidade já preenchidos).

---

## 5. Tela Comercial › Buscador

Novo item no menu Comercial, entre **Lotes** e **Pipeline**, ícone `Search` (lucide). Visível para admin e para quem tiver a tela liberada.

**Topo: formulário**

- Segmento (select dos `crm_segments` ativos): ao escolher, preenche o campo de buscas com `termos_busca` do segmento.
- Cidade e UF (padrão Vilhena / RO).
- Buscas (textarea, uma por linha, `termo | área`), com o botão "Salvar como padrão do segmento" (só admin), que grava em `termos_busca`.
- "Classe A a partir de N avaliações" (padrão 50).
- Linha de custo antes de buscar: "Até 30 chamadas ao Google · já usadas hoje: 42 de 200".
- Botão **Buscar** → loading com o texto "Buscando no Google e conferindo WhatsApp…" (pode levar 1–2 minutos).

**Resultados**

- Resumo em cards: encontrados, já no CRM, novos, com WhatsApp, classe A.
- Tabela: checkbox · nome · área · classe (editável inline: A/B/C) · telefone com selo do tipo · WhatsApp (✓ / ✗ / ?) · nota e avaliações · endereço · links do site e do Maps.
- Filtros: só com WhatsApp · classe · área · esconder "já no CRM" (ligado por padrão) · busca por nome.
- Ordenação padrão: WhatsApp primeiro, depois avaliações em ordem decrescente.
- Barra de ação com os selecionados: **Adicionar à base** (com select de responsável) · **Criar lote com selecionados** · **Descartar**.
- Linha `ja_no_crm` mostra o selo "No CRM" com link para abrir o lead.

**Histórico**

- Aba "Buscas anteriores": data, quem buscou, segmento, cidade, totais, chamadas ao Google, status. Clicar reabre os resultados, para adicionar os que ficaram pendentes.

---

## 6. Configurações

Em Configurações (admin): campo "Limite diário de chamadas ao Google Places" (`buscador_limite_diario`) e o total usado hoje.

---

## 7. Critérios de aceite

- Buscar "Advocacia · Vilhena · RO" com os termos padrão traz os escritórios do Google sem duplicados, sem fechados e sem os de outras cidades.
- Quem já está no CRM aparece marcado "No CRM" e não é criado de novo (nem pelo telefone, nem pelo `place_id`).
- O selo de WhatsApp vem preenchido; se a Evolution estiver fora, a busca termina mesmo assim com "?".
- "Adicionar à base" cria os leads sem lote, com segmento, cidade, área, classe, origem e observações; rodar de novo não duplica.
- "Criar lote com selecionados" abre o fluxo de lote com esses leads.
- "Descartar" some com o lugar nas próximas buscas.
- Passar do limite diário bloqueia a busca com mensagem clara.
- Nenhuma chave aparece no front, no repositório ou nos logs.
- `npm run build` e `npm run lint` sem erro.

---

## 8. Depois de pronto (fora do código)

1. Cadastrar os 4 segredos da seção 1 no Supabase.
2. Aplicar a migration e publicar a Edge Function.
3. Fazer uma busca de teste com um termo só.
4. Desativar o fluxo do n8n "Comercial · Buscar leads no Google Maps": a busca passa a ser só pelo sistema.
