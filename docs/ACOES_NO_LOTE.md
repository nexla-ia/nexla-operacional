# Ações dentro do lote + correções rápidas

> Para o Claude Code implementar no `nexla-operacional`. **Só interface.** Reaproveite o que já existe: `Sequencia.tsx`, `LeadPanel` (crm), `RespondeuModal`, os fluxos de `resultados.ts` (`concluirToque`, `marcarRespondeu`, `agoraNao`, `pediuParar`) e `templates.ts`. Sem migration nova. Não altera nenhuma tarefa, lead ou régua existente, a não ser pelas ações que o usuário clicar.

## Como usar

Salve como `docs/ACOES_NO_LOTE.md` e cole no Claude Code:

```
Leia docs/ACOES_NO_LOTE.md e implemente. Sem migration e sem alterar dados existentes.
Antes de codar, me mostre os arquivos que vai mexer.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## Objetivo

Hoje a tela do lote (`LoteDetalhe.tsx`), com a matriz de leads por toque, só serve para olhar. O objetivo é trabalhar o lote inteiro sem sair dela: ligar, mandar a mensagem, registrar o resultado e abrir o lead.

---

## 1. Clicar no lead abre o painel

- Clicar no nome do lead, na primeira coluna, abre o `LeadPanel` do CRM como gaveta lateral, igual ao Pipeline. Por ele dá para editar nome e tratamento, ver o histórico, ligar e abrir o WhatsApp.
- Fechar a gaveta recarrega só a linha daquele lead.

## 2. Ações rápidas na linha

Ao passar o mouse (no celular, sempre visíveis), aparecem ícones logo depois do nome:

| Ícone | Ação |
| --- | --- |
| `Phone` | Ligar: `tel:+55…`, ver o item 5 |
| `MessageCircle` | Abrir o WhatsApp com a mensagem do **próximo toque pendente** do lead já renderizada (`templatePrincipal` + `renderizar`) |
| `Instagram` | Abrir o perfil, se o lead tiver Instagram |
| `Play` | Executar o próximo toque pendente deste lead na `Sequencia`, com só esse lead na fila |

## 3. Clicar numa célula abre o toque

Clicar em qualquer célula com tarefa abre um popover (ou modal pequeno no celular) com:

- **Cabeçalho:** título do passo, canal, data e status (pendente, hoje, atrasado ou feito).
- **Mensagem:** a mensagem do template já renderizada para o lead, editável, com o botão **Copiar**. Se faltar alguma variável, mostrar o mesmo aviso amarelo da `Sequencia`.
- **Canal:**
    - Ligação: botão **Ligar**.
    - WhatsApp: **Abrir WhatsApp** com o texto. Quando a Fase 3 existir, entra também o **Enviar**.
    - Instagram: **Abrir Instagram**.
    - Visita: abre o endereço no Maps.
- **Resultado:** os mesmos botões da `Sequencia` (Feito, Não atendeu, Respondeu, Agora não, Pediu para parar), chamando as funções de `resultados.ts`. "Respondeu" abre o `RespondeuModal`.
- **Toque futuro:** vale fazer antes da data, com o aviso "Este toque estava previsto para qui 10/12".
- **Toque feito ou cancelado:** mostra quem fez, quando e o resultado, e dá para **desfazer** só o último resultado daquele toque, desde que tenha sido feito hoje.

Depois de qualquer ação, a célula e as métricas do topo (Abordados, Resposta, Reunião, Aderência) atualizam na hora, sem recarregar a tela.

## 4. Seleção em massa e topo do lote

- **Seleção:** um checkbox por linha e outro no cabeçalho, para selecionar todos os filtrados.
- **Barra que aparece com seleção:**
    - **Executar em sequência:** abre a `Sequencia` com os toques **de hoje e atrasados** dos selecionados.
    - **Mudar classe:** A, B ou C. Toques que só valem para uma classe, como a visita só para A, **não** são criados nem apagados por isso. Avise: "A mudança de classe vale para lotes novos".
    - **Adicionar etiqueta**, por exemplo `descobrir-decisor`.
    - **Tirar do lote:** pede confirmação, cancela os toques pendentes com `cancelarToquesPendentes` e deixa o lead na base com `lote_id` nulo.
- **Botões no topo do lote:**
    - **"Executar toques de hoje"**: abre a `Sequencia` com todos os toques de hoje e os atrasados deste lote, na ordem da tabela.
    - **Filtros rápidos** ao lado da busca: Hoje, Atrasados, Responderam, Sem resposta e "Etiqueta: descobrir-decisor".

## 5. Ligar pelo computador (o padrão vale para o sistema todo)

O Alisson liga pelo **Vincular ao Celular** do Windows, que está configurado como app padrão para links `tel:`.

- Crie `telLink(telefone)` em `crm/constants.ts`: só dígitos, sempre no formato `tel:+55DDDNUMERO`. Se já começar com 55, não repete o código.
- Troque todos os `tel:${tel}` por `telLink(...)`: em `Sequencia.tsx`, `crm/LeadPanel.tsx`, `crm/Agenda.tsx` e nas novas ações do lote.
- Ao clicar em **Ligar** num toque de ligação, mostre logo abaixo os botões de resultado da ligação:
    - **Falei com o decisor**: abre "Respondeu" ou "Reunião".
    - **Secretária**: pede o nome da secretária e o melhor horário, salva em `crm_interactions` e conclui o toque como `feito`.
    - **Não atendeu**: `nao_atendeu`. Mostrar a dica "mande o áudio de 20 s", que é o segundo template do passo, se houver.
    - **Caixa postal**: `nao_atendeu`, com nota.
- Toda ligação clicada grava em `crm_interactions` uma linha do tipo `ligacao`, com o conteúdo "Ligação iniciada pelo sistema" e o horário.

## 6. Bug: campo Nome no modal "Novo Lead"

Em `crm/CRM.tsx`, no modal "Novo Lead", o input do **Nome** está espremido ao lado do select de tratamento (Dr./Dra.). O select ocupa a largura toda e o input fica com poucos pixels, então quem usa digita o nome no campo Empresa sem perceber.

Corrija para:
- o select de tratamento ter largura fixa de uns 80 px;
- o input do nome ocupar o resto (`flex-1 min-w-0`).

Faça o mesmo onde houver esse par de campos, por exemplo na edição do lead.

O modal também deve mostrar um erro visível quando o Nome estiver vazio, em vez de não fazer nada.

---

## Critérios de aceite

- Na tela do lote:
  - clicar no nome abre o painel do lead;
  - clicar numa célula abre o toque com a mensagem pronta e os botões de resultado;
  - a matriz e as métricas atualizam sem recarregar.
- "Executar toques de hoje" abre a sequência só com os toques de hoje e os atrasados do lote.
- Selecionar leads e clicar em "Tirar do lote" pede confirmação e cancela só os toques pendentes deles.
- "Ligar" abre o Vincular ao Celular com o número em `+55…` em todas as telas, e a ligação fica registrada no histórico.
- No "Novo Lead", o campo Nome tem largura normal, e criar sem nome mostra um erro.
- `npm run build` e `npm run lint` sem erro.
