# Migrations — Nexla Operacional

Cada arquivo `.sql` é uma migration numerada e sequencial.
Execute na ordem pelo **SQL Editor** do Supabase ou via `supabase db push`.

## Como aplicar no Supabase Dashboard

1. Acesse **SQL Editor** no painel do projeto
2. Cole o conteúdo do arquivo e clique em **Run**
3. Execute os arquivos na ordem numérica

## Como aplicar via CLI (supabase)

```bash
supabase db push
```

## Arquivos

| Arquivo | Descrição |
|---|---|
| `001_initial_schema.sql` | Tabela `profiles`, triggers e RLS |

## 051 — passo manual do Storage (só se o SQL Editor recusar o bloco do bucket)

A `051_comercial_materiais.sql` cria o bucket e as policies do `storage.objects`. Se o SQL Editor
der erro de permissão no schema `storage`, rode o arquivo até a seção "Storage" e faça o resto no painel:

1. **Storage → New bucket**: nome `comercial-materiais`, **Public bucket desligado**.
2. Em *Additional configuration*: limite de **50 MB** e tipos permitidos
   `application/pdf`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`,
   `application/vnd.openxmlformats-officedocument.wordprocessingml.document`,
   `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
   `image/png`, `image/jpeg`, `image/webp`, `video/mp4`.
3. **Storage → Policies → comercial-materiais**, quatro policies para `authenticated`:
   - SELECT: `bucket_id = 'comercial-materiais' and public.nexla_is_member()`
   - INSERT (with check), UPDATE e DELETE: `bucket_id = 'comercial-materiais' and public.nexla_is_admin()`
4. Nenhuma policy para `anon` e nunca marque o bucket como público: quem não tem login só abre por URL assinada.

## 052 — Edge Function de envio pelo WhatsApp (Cobranças)

Depois de rodar `052_whatsapp_envios.sql`:

1. **Edge Functions → Secrets**: crie `EVOLUTION_INSTANCE_COBRANCA` com o nome exato da instância **Nexla Tech**
   na Evolution. `EVOLUTION_URL` e `EVOLUTION_APIKEY` já existem (Buscador). Sem essa Secret a função só usa
   `EVOLUTION_INSTANCE` se o nome dela for "Nexla Tech"; senão recusa o envio.
2. Publique a função: `supabase functions deploy nexla-whatsapp-enviar` (com verificação de JWT ligada).
3. Teste mandando para o seu próprio número a partir de um card da tela Cobranças.

## Convenção de nomes

```
NNN_descricao_curta.sql
```
- `NNN` — número sequencial com 3 dígitos (`001`, `002`, …)
- Nunca edite uma migration já aplicada; crie uma nova
