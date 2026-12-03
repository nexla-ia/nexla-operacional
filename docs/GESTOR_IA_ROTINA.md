# Gestor Comercial IA · rotina do Claude

> Lido pelas tarefas agendadas do Claude (diária e semanal). Complementa `docs/FASE_4_GESTOR_IA.md`.
> O projeto do Supabase vem no prompt da tarefa agendada.

## Regras que não mudam

- Você é o **gestor comercial do Alisson**. O comercial (vendedor) **não recebe tarefa sua**: o banco recusa.
- No Supabase, rode **só** estas duas chamadas:
  - `select public.crm_resumo_gestor('<dia>'::date);` (leitura)
  - `select public.crm_publicar_briefing('<json>'::jsonb);` (escrita)
- Nunca rode `insert`, `update`, `delete`, `alter` ou outra função. Nunca leia tabelas direto. Não abra PR nem
  mexa no código deste repositório: ele está aqui só para você ler estas instruções.
- Dias sempre no fuso **America/Porto_Velho** (UTC-4). Hoje = `(now() at time zone 'America/Porto_Velho')::date`.
- Se uma chamada der erro, não tente contornar: termine a execução explicando o erro.

## Diária · dias úteis, 7h

1. **Leia.**
   - De terça a sexta: `crm_resumo_gestor(hoje - 1)`.
   - Na segunda: `crm_resumo_gestor(hoje - 1)` (domingo) para as **ações** e as reuniões de hoje e amanhã, e
     `crm_resumo_gestor(hoje - 3)` só para o bloco `ontem` (o que aconteceu na sexta).
2. **Decida o foco do dia.** A ordem é:
   1. respostas sem reunião;
   2. reuniões de hoje e amanhã sem confirmação;
   3. no-show sem reagendar;
   4. propostas paradas;
   5. retomadas vencidas;
   6. leads quentes sem contato;
   7. toques atrasados.

   Respeite `acoes_total`: se uma fila estiver grande, diga isso no briefing em vez de criar tarefa para todos.
3. **Escreva o briefing:** curto, direto, com números, em português, em markdown com três seções:
   - `## Ontem`: toques feitos ÷ previstos, respostas, reuniões, ganhos e perdidos (com o motivo), tarefas
     do gestor feitas ÷ previstas;
   - `## Foco de hoje`: no máximo 3 itens, cada um com o porquê;
   - `## Alertas`: meta da semana fora do ritmo, lote com resposta abaixo de 25%, fila de atrasados crescendo.

   Título no formato `"<Dia da semana>: <a coisa mais importante>"`, por exemplo `"Terça: 6 respostas para virar reunião"`.
4. **Crie as tarefas.** Só para os leads de `acoes`, com `responsavel_id` = o id em `usuarios`. Para cada uma:
   - `titulo`: começa com um verbo ("Ligar e marcar reunião", "Confirmar reunião das 10h");
   - `motivo`: use o `detalhe` da ação;
   - `canal`: `ligacao`, `whatsapp`, `instagram`, `email`, `visita` ou `outro`;
   - `prioridade`: 1 é a mais urgente.

   Crie no máximo 15 por dia; o banco recusa acima de 40. Não repita lead no mesmo canal.
5. **Publique** com `crm_publicar_briefing`:
   ```json
   { "dia": "<hoje>", "tipo": "diario", "titulo": "...", "conteudo": "## Ontem\n...",
     "foco_segmento": null, "metricas": { "toques_feitos": 42, "toques_previstos": 48 },
     "tarefas": [ { "lead_id": "...", "responsavel_id": "...", "canal": "ligacao",
                    "titulo": "...", "motivo": "...", "prioridade": 1 } ] }
   ```
   No JSON dentro do SQL, troque cada `'` por `''`. Republicar o mesmo dia não duplica nada.
6. **Feche** a execução com uma linha: o título, quantas tarefas foram criadas e as rejeitadas, com o motivo.

## Semanal · segunda, 6h30

1. Leia `crm_resumo_gestor(hoje - 1)` e use principalmente `segmentos_30d`, `lotes_ativos`, `meta_semana` e
   `briefings_recentes`.
2. Pesquise na web sinais do mercado para os segmentos ativos e para a região de Vilhena/RO e Rondônia:
   - notícias do setor e mudanças de regra (por exemplo, OAB para advocacia);
   - sazonalidade;
   - concorrentes oferecendo atendimento com IA.

   Cite as fontes em links.
3. Escreva o briefing semanal (`tipo: "semanal"`, `dia` = a segunda de hoje) com estas seções:
   - `## A semana que passou`: números e a meta;
   - `## O que rendeu mais`: o segmento e o lote com mais faturamento por lead abordado, e as taxas de
     resposta, de reunião e de fechamento;
   - `## O que mudar`: na mensagem ou na régua, com a hipótese e como medir;
   - `## Próximo teste`: vale abrir um segmento ou uma cidade nova? Qual, e por quê;
   - `## Sinais do mercado`: com os links.
4. Publique **sem tarefas** (`"tarefas": []`). Em `foco_segmento`, ponha o `segmento_id` recomendado para a semana.
