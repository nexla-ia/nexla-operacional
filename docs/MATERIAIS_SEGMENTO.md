# Materiais do segmento (PDFs, apresentações e vídeos)

> Para o Claude Code implementar no `nexla-operacional`. Segue o `AGENTS.md`: migration numerada e idempotente, funções e políticas com prefixo `nexla_`, e a tela funcionando mesmo antes da migration rodar.
> **Não altera nenhum lead, tarefa, régua ou template existente.**

## Como usar

Salve como `docs/MATERIAIS_SEGMENTO.md` e cole no Claude Code:

```
Leia docs/MATERIAIS_SEGMENTO.md e implemente. Use o próximo número de migration livre.
Não altere nenhum dado existente. Antes de codar, me mostre os arquivos e a migration.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## Objetivo

Cada segmento (Advocacia, Clínicas…) passa a ter uma **biblioteca de materiais de venda**: a apresentação da reunião em PDF, propostas modelo, o depoimento em vídeo de cliente, prints da plataforma e a tabela de pacotes.

Com isso dá para:
1. **Guardar e achar rápido.** Na reunião ou na próxima campanha do segmento, o material está a um clique.
2. **Usar nas mensagens.** Um template da régua pode citar um material (`{{material:apresentacao}}`), e a mensagem sai com o link do arquivo.
3. **Ver o que está em uso.** Para cada material: qual é o principal, quem subiu, quando, e em quais templates ele aparece.

---

## 1. Banco (migration `NNN_comercial_materiais.sql`)

```sql
create table if not exists public.crm_segment_materials (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid references auth.users (id) on delete set null,
  segmento_id   uuid not null references public.crm_segments (id) on delete cascade,
  titulo        text not null,                    -- "Apresentação de reunião"
  descricao     text,                             -- quando usar
  tipo          text not null default 'pdf'
                  check (tipo in ('pdf', 'apresentacao', 'video', 'imagem', 'planilha', 'link', 'outro')),
  chave         text,                             -- apelido usado no template: apresentacao, depoimento, pacotes
  storage_path  text,                             -- caminho no bucket (nulo quando tipo = 'link')
  url_externa   text,                             -- quando for só um link (ex.: link do deck no Claude, reel do Instagram)
  nome_arquivo  text,
  mime          text,
  tamanho_bytes bigint,
  principal     boolean not null default false,   -- material principal do segmento (aparece em destaque)
  arquivado     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists crm_segment_materials_seg_idx on public.crm_segment_materials (segmento_id, arquivado);
create unique index if not exists crm_segment_materials_chave_uk
  on public.crm_segment_materials (segmento_id, chave) where chave is not null and not arquivado;
```

- Triggers `nexla_set_user_id()` e `nexla_set_updated_at()`.
- **RLS:** leitura para `nexla_is_member()`; inserir, alterar e arquivar só para `nexla_is_admin()`. Nada para `anon`.
- `chave`: só minúsculas, números e `_`. Uma chave por segmento entre os materiais ativos.

**Storage**
- Bucket **privado** `comercial-materiais`, com os arquivos em `segmentos/<segmento_id>/<uuid>-<nome-normalizado>.<ext>`.
- Policies do `storage.objects` para esse bucket: leitura para `nexla_is_member()` e escrita e remoção para `nexla_is_admin()`. Nenhuma leitura pública.
- Limite de **50 MB** por arquivo. Tipos aceitos:
    - documentos: pdf, pptx, docx, xlsx;
    - imagens: png, jpg, webp;
    - vídeo: mp4.
- Crie o bucket na migration com `insert into storage.buckets … on conflict do nothing`. Se a permissão não deixar, escreva em `migrations/README.md` o passo manual no painel.

---

## 2. Tela: aba "Materiais" em Segmentos

Uma aba nova depois de **Régua**, na ordem Playbook · Mensagens · Planos · Régua · **Materiais**.

**Lista**
- Um cartão por material: ícone do tipo, título, descrição curta, tamanho, quem subiu e quando, e o selo **Principal** quando for o caso.
- Ações em cada cartão:
    - **Abrir:** URL assinada de 10 minutos, em nova aba. PDF e vídeo abrem no navegador.
    - **Baixar.**
    - **Copiar link para enviar:** URL assinada com validade escolhida (7, 30 ou 90 dias; padrão 30).
    - **Editar:** título, descrição, chave e principal.
    - **Arquivar:** some da lista, mas não apaga o arquivo. Use o filtro "Mostrar arquivados" para ver de novo.
- Filtro por tipo e busca por título.
- **Estado vazio:** "Nenhum material ainda. Suba a apresentação da reunião, propostas e depoimentos para usar nas reuniões e nas mensagens."

**Subir material** (só admin)
- Arrastar e soltar ou escolher o arquivo, com barra de progresso.
- O título vem preenchido pelo nome do arquivo. O tipo é detectado pela extensão.
- Campo **chave** opcional, com sugestão automática pelo título: "Apresentação de reunião" vira `apresentacao_reuniao`.
- Opção **"É um link"**, para guardar só uma URL, como o link do deck no Claude ou um reel do Instagram, sem subir arquivo.
- Erros traduzidos: arquivo grande demais, tipo não aceito, sem permissão.

**Operador (não admin):** vê, abre, baixa e copia o link, mas não sobe, não edita e não arquiva.

Acrescente o texto da aba no `GuiaDaTela` de Segmentos (`guias.ts`): "Materiais: a apresentação, propostas e depoimentos do segmento. Abra na reunião ou use nas mensagens com {{material:chave}}."

---

## 3. Materiais nas mensagens

- **Nova variável de template:** `{{material:<chave>}}`. Ao montar a mensagem (`templates.ts`, em `renderizar` e `variaveisDoLead`), ela vira uma **URL assinada de 30 dias** do material ativo com essa chave no segmento do lead.
    - Se for `url_externa`, usa o link direto.
    - Se não houver material com essa chave, a mensagem mostra o aviso amarelo de variável vazia que já existe ("Sem material: apresentacao").
- **Na aba Mensagens:** a lista de variáveis clicáveis ganha os materiais ativos do segmento (`{{material:apresentacao}}`, `{{material:depoimento}}`…).
- **Na sequência da tela Hoje e no painel do lead:** botão **"Materiais"** com os materiais do segmento do lead. Clicar copia o link de envio para colar no WhatsApp.
- **Registro:** quando um link de material é copiado para um lead, grava uma linha em `crm_interactions` (tipo `material`, com o título e o id do material no `metadata`). Assim o histórico mostra "Apresentação de reunião enviada por Alisson".
- **Cuidado com o tempo:** a URL assinada é gerada na hora de copiar ou abrir a mensagem, nunca guardada no template. O template guarda só `{{material:chave}}`.

---

## 4. Primeiro uso (depois de implantar)

No segmento **Advocacia**, subir:

| Título | Tipo | Chave | Principal |
| --- | --- | --- | --- |
| Apresentação de reunião (AdvoSac) | pdf | `apresentacao` | sim |
| Depoimento Dra. Bruna | video | `depoimento` | não |
| Pacotes AdvoSac (Essencial, Profissional, Completo) | pdf | `pacotes` | não |

O PDF da apresentação se exporta pelo menu Compartilhar → Exportar do deck. Se preferir guardar o link do deck, use a opção "É um link".

---

## 5. Critérios de aceite

- Admin sobe um PDF de até 50 MB na aba Materiais da Advocacia, e ele aparece na lista com título, tamanho e autor.
- O operador vê, abre e copia o link, mas não consegue subir nem editar. A RLS e a policy do storage bloqueiam também pela API, não só na tela.
- Um link copiado abre o arquivo para quem não tem login até a validade escolhida e expira depois dela.
- Um template com `{{material:apresentacao}}` sai com o link na sequência da tela Hoje. Sem o material, aparece o aviso amarelo.
- Copiar o link para um lead registra no histórico dele.
- Sem a migration, a aba mostra "Configuração pendente" e o resto de Segmentos continua funcionando.
- Nenhum arquivo fica público no bucket. Nenhuma chave aparece no front.
- `npm run build` e `npm run lint` sem erro.
