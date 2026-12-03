# Ajustes de UX · Módulo Comercial

> Para o Claude Code aplicar no `nexla-operacional` (commit `ca35ced` em diante). Só interface: **nenhuma tarefa, lead ou régua existente é alterada, cancelada ou reagendada**. As tarefas atrasadas da "Régua de Prospecção" são do comercial e continuam como estão.

## Como usar

```
Leia docs/AJUSTES_UX_COMERCIAL.md e implemente. Não altere nenhum dado existente (tarefas, leads, réguas).
Antes de codar, me mostre os arquivos que vai mexer.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## 1. Componente novo: `GuiaDaTela`

Um cartão no topo de cada tela do Comercial, logo abaixo do `Cabecalho`, que responde em 10 segundos: **para que serve esta tela, o que fazer aqui e quando**.

- Em `comercial/ui.tsx`: `GuiaDaTela({ id, titulo, paraQue, passos, quando, acoes? })`.
  - `paraQue`: uma frase.
  - `passos`: 3 ou 4 itens numerados, curtos, com verbo no começo.
  - `quando`: uma linha ("Todo dia útil, de manhã").
  - `acoes`: até 2 botões opcionais que levam ao próximo passo (ex.: "Criar lote").
- Visual: borda `indigo-500/25`, fundo `indigo-500/5`, ícone `Lightbulb`, texto `slate-300`, números dos passos em bolinhas indigo. Mesmo tema do resto.
- Botão **"Entendi, ocultar"** que recolhe o cartão; a preferência fica salva por usuário e por tela em `localStorage` (`guia-comercial:<id>`, com `try/catch`).
- Quando oculto, aparece um botão discreto **"?"** no `Cabecalho` que reabre o guia.
- Telas vazias (sem lote, sem segmento) mostram o guia sempre, ignorando o "ocultar".

### Textos de cada tela

**Painel** (`com-painel`)
- Para que serve: ver se a semana está no ritmo da meta, antes que seja tarde para corrigir.
- Passos:
  1. Compare a meta da semana com o realizado até agora.
  2. Olhe a aderência: quanto dos toques foi feito no dia certo.
  3. Veja no funil do mês em qual etapa as pessoas estão parando.
  4. Confirme as reuniões da semana (D-1 e 2 horas antes).
- Quando: segunda de manhã para planejar e sexta à tarde para revisar.

**Hoje** (`com-hoje`)
- Para que serve: executar os toques do dia em blocos, sem abrir lead por lead.
- Passos:
  1. Comece pelos blocos de lote, do primeiro ao último.
  2. Clique em "Executar em sequência": a mensagem já vem pronta e o WhatsApp abre com o texto.
  3. Registre o resultado de cada lead: feito, respondeu, agora não ou pediu para parar.
  4. Quem respondeu sai da régua: marque a reunião na hora.
- Quando: todo dia útil, de manhã. A tela só zera quando todos os blocos do dia estiverem feitos.

**Lotes** (`com-lotes`)
- Para que serve: colocar um grupo de empresas na régua de uma vez, com todos os toques caindo nos mesmos dias da semana.
- Passos:
  1. Busque leads no Buscador ou importe uma planilha.
  2. Crie o lote: segmento, cidade e a terça do disparo (até 60 empresas).
  3. Na segunda antes, prepare: classifique A/B/C e aqueça no Instagram.
  4. Acompanhe aqui as taxas de resposta e reunião de cada lote.
- Quando: um lote novo por semana, criado até segunda.
- Ações: "Novo lote" · "Ir para o Buscador" (quando a Fase 5 existir).

**Pipeline** (`crm`)
- Para que serve: acompanhar cada negócio depois que o lead responde, da reunião até o fechamento.
- Passos:
  1. Mova o card quando a etapa mudar.
  2. Abra o lead para ver o histórico, o playbook do segmento e registrar contatos.
  3. Fique de olho nos alertas de lead parado.
- Quando: sempre que um lead responder, tiver reunião ou receber proposta.

**Segmentos** (`com-segmentos`)
- Para que serve: configurar cada nicho, com o que dizer, para quem e por quanto. É daqui que a tela Hoje puxa as mensagens.
- Passos:
  1. **Playbook**: dores do nicho, perguntas de diagnóstico e respostas às objeções. Consulte antes de ligar ou de uma reunião.
  2. **Mensagens**: o texto de cada toque da régua, com variáveis como {{nome}} e {{area}}.
  3. **Planos**: Essencial, Profissional e Completo, com preço e o que inclui.
  4. **Régua**: os toques e os dias de cada um.
- Quando: na criação de um segmento e quando os números mostrarem que a mensagem precisa mudar.
- Para o operador (só leitura): "Use esta tela como consulta: o playbook ajuda na ligação e na reunião."

**Desempenho** (`com-desempenho`)
- Para que serve: descobrir o que está funcionando: qual segmento, qual lote e qual toque trazem resultado.
- Passos:
  1. Compare segmentos pela taxa de resposta, de reunião e de fechamento e pelo ticket médio.
  2. Compare lotes para ver qual mensagem ou cidade respondeu melhor.
  3. Veja em qual toque da régua as pessoas mais respondem.
- Quando: toda sexta, na revisão da semana.

**Buscador** (`com-buscador`, quando a Fase 5 existir)
- Para que serve: encontrar empresas no Google, ver quem tem WhatsApp e trazer para a base sem duplicar.
- Passos:
  1. Escolha o segmento e a cidade; as buscas já vêm preenchidas.
  2. Clique em Buscar e filtre por WhatsApp e classe.
  3. Selecione e adicione à base ou crie um lote direto.
- Quando: na segunda, preparando o lote da semana.

---

## 2. Tela Hoje

1. **Filtro padrão = usuário logado.** O select de responsável abre em "Meus toques" (o `me.id`), para admin e para operador. "Todos os responsáveis" continua disponível no select. Guardar a última escolha em `localStorage`.
2. **Números do topo seguem o filtro** (já seguem): com "Meus toques", o Alisson vê só os dele.
3. **Separar em duas seções**, com títulos:
   - **"Lotes de prospecção"**: blocos com `lote_id` (como hoje).
   - **"Fora de lote"**: o resto. Agrupar por **régua + passo** (ex.: "Régua de Prospecção · Dia 2 · WhatsApp de follow-up"), não só por canal. Tarefa sem régua fica em "Tarefas avulsas e reuniões", por canal.
4. **Atrasados mais antigos que 7 dias** ficam numa linha recolhida dentro de cada bloco: "+ 236 atrasados há mais de 7 dias", que abre ao clicar. Só visual: não muda data nem status de nada.
5. **Nenhuma ação em massa** sobre tarefas de outro responsável. "Executar em sequência" de um bloco com tarefas de outra pessoa mostra o aviso "Estes toques são de [nome]" e pede confirmação.
6. **Estado vazio** (nenhum toque do usuário hoje): "Nenhum toque para você hoje." + botão "Criar lote" e, se houver, "Ver toques da equipe".
7. **Ordem sugerida do dia**, uma linha discreta acima dos blocos: "Ordem do dia: prioridades do gestor → respostas e reuniões → blocos de lote → fora de lote".

---

## 3. Tela Lotes (estado vazio)

Trocar o texto atual por um passo a passo visual de 3 etapas, em cards lado a lado (empilhados no celular):

1. **Junte os leads**: "Busque no Buscador ou importe uma planilha." Botão: "Importar planilha" (e "Buscador" quando existir).
2. **Crie o lote**: "Segmento, cidade e a terça do disparo. Até 60 empresas." Botão: "Novo lote".
3. **Execute na tela Hoje**: "Cada toque cai no mesmo dia da semana para todo o lote." Botão: "Ir para Hoje".

Abaixo, a semana do lote como lembrete: Seg preparação · Ter mensagem 1 · Qui demo · Seg ligação · Qua case · Sex visita (classe A) · Qui sim ou não · Seg ligação final · Qua encerramento. Gerar a partir dos passos da régua padrão do segmento ativo, não fixo no código.

---

## 4. Tela Segmentos

1. **Layout das objeções e das dores**: hoje a coluna da direita é cortada na borda da tela. Usar grid com `minmax(0,1fr)` e quebra de linha; abaixo de `lg`, empilhar a objeção sobre a resposta.
2. **Rótulo de configuração**: abaixo do título, um selo "Configuração · só admin edita" (para o operador: "Modo consulta").
3. **Aba Mensagens**: pré-visualização ao lado de cada template, renderizada com um lead de exemplo do segmento (ou dados fictícios: "Dr. Carlos", "Previdenciário"), e a lista de variáveis clicáveis que inserem no texto.
4. **Link do vídeo de demo vazio**: mostrar aviso amarelo "Sem vídeo de demo: o toque D2 vai sair sem o link" quando `demo_url` estiver vazio.

---

## 5. Geral

- Item de menu **"Como funciona"** no fim do grupo Comercial (ou um botão no Painel) que abre um modal com o ciclo completo: Buscador → Lotes → Hoje → Pipeline → Desempenho, cada um com uma linha, e a semana-tipo do lote. Reaproveitar os textos da seção 1.
- Todos os números das telas com `title` (tooltip) explicando o que contam. Ex.: "Atrasados: toques com data anterior a hoje e ainda não feitos".

---

## Critérios de aceite

- Cada tela do Comercial abre com o guia na primeira vez; "Entendi, ocultar" esconde e o "?" reabre.
- A tela Hoje abre filtrada pelo usuário logado; o Alisson não vê os toques do comercial a menos que escolha "Todos".
- Nenhuma tarefa, lead ou régua teve data, status ou responsável alterado por este ajuste.
- Segmentos não corta texto em telas de 1280 px nem no celular.
- `npm run build` e `npm run lint` sem erro.
