# Painel comercial com gráficos

> Para o Claude Code implementar no `nexla-operacional`. **Só interface e leitura**: nenhuma tarefa, lead, régua ou meta é alterada. Sem migration nova: tudo sai das funções que já existem (`crm_desempenho`, `crm_realizado_semana`, `crm_metas_semana`, `crm_metas_mes`) e das tabelas do CRM.

## Como usar

Salve como `docs/PAINEL_GRAFICOS.md` e cole no Claude Code:

```
Leia docs/PAINEL_GRAFICOS.md e implemente no Painel do Comercial.
Não altere nenhum dado e não crie migration. Antes de codar, me mostre os arquivos que vai mexer.
No final, rode npm run build e npm run lint e corrija tudo.
```

---

## Objetivo

Bater o olho no Painel e saber em 5 segundos:

1. **Estou no ritmo da meta da semana?** Quanto falta, e se o que foi feito até hoje está à frente ou atrás do esperado para o dia.
2. **O mês vai fechar na meta?** A projeção aparece desenhada, não só em texto.
3. **Onde o funil está travando?**
4. **Qual lote e qual abordagem estão funcionando melhor?** Por exemplo, o teste A/B dos lotes #1A e #1B.

Os números que já existem continuam disponíveis, mas descem para um "Ver números" recolhível. O primeiro nível da tela passa a ser visual.

---

## Regras gerais

- **Sem biblioteca nova.** Os gráficos são componentes SVG próprios em `src/components/comercial/graficos.tsx`. Eles são simples e uma lib pesaria no bundle.
- **Tema:** o mesmo do resto da tela, com fundo `slate-900`, texto `slate-300`, destaque `indigo`. Status por cor:
  - **No ritmo:** `emerald-400`, realizado ≥ esperado até hoje.
  - **Atenção:** `amber-400`, entre 70% e 99% do esperado.
  - **Atrasado:** `rose-400`, abaixo de 70% do esperado.
  - **Sem meta:** `slate-500`.
- A cor nunca é o único sinal: o percentual e o texto aparecem junto, por exemplo "62% · atrasado".
- **Ritmo esperado da semana:** dias úteis passados ÷ 5, contando o dia de hoje. A semana vai de segunda a domingo no fuso `America/Porto_Velho`, igual a `crm_realizado_semana`. Sábado e domingo contam como 100%.
- **Ritmo esperado do mês:** dias corridos passados ÷ dias do mês. Já existe `projetarMes` em `metas.ts`, reaproveite.
- Tudo segue o seletor **Equipe / Davi / Nexla** do topo e as setas de semana.
- Todo gráfico tem `title` (tooltip) com o número exato e uma linha explicando o que conta. Os textos ficam em `guias.ts`.
- **Celular:** os anéis ficam em grade de 2 colunas e os demais gráficos empilham. Nada pode ter rolagem horizontal.
- **Metas faltando:** se uma métrica não tiver meta, o anel aparece cinza com "sem meta" e o realizado no centro, nunca 0%.

---

## 1. Semana em um olhar (topo, substitui a primeira dobra do bloco "Meta da semana × realizado")

**Seis anéis de progresso** (componente `AnelMeta`), um por métrica principal:

| Anel | Realizado | Meta |
| --- | --- | --- |
| Toques feitos | `toques` | `crm_metas_semana.toques` |
| Ligações | `ligacoes` | `ligacoes` |
| Respostas | `respostas` | `respostas` |
| Reuniões marcadas | `reunioes_marcadas` | `reunioes_marcadas` |
| Fechamentos | `fechamentos` | `fechamentos` |
| Faturamento de implantação | `faturamento` | `faturamento_implant` |

O que cada anel mostra:
- **Arco cheio:** realizado ÷ meta, com teto visual de 100%. Acima de 100%, um selo "+23%" ao lado.
- **Marcador fino no anel:** a posição esperada para hoje, pelo ritmo da semana. Arco antes do marcador é atraso, depois é adiantado.
- **Centro:** o percentual em fonte grande e, embaixo, "23 de 39".
- **Abaixo:** o nome da métrica e o status em texto ("no ritmo", "atenção", "atrasado").
- **Cor:** pelo status, conforme as regras gerais.

Ao lado dos anéis vai uma **frase-resumo** gerada pelos números:
- "Semana no ritmo em 4 de 6 metas. Atrasado em ligações (12 de 39, esperado 23 até hoje)."
- Escolha a métrica mais atrasada em relação ao esperado.

---

## 2. Evolução da semana (dia a dia)

**Barras por dia, de segunda a sexta** (componente `BarrasDaSemana`):

- **Barra cheia:** toques feitos no dia.
- **Barra vazada (só contorno):** toques previstos para o dia, com `due_date` no dia e não cancelados.
- **Linha por cima:** o acumulado da semana contra uma linha tracejada da meta acumulada, que é a meta da semana distribuída igualmente pelos 5 dias.
- **Dia de hoje:** destacado em indigo. Dias futuros mostram só a barra prevista.

**Dados:** chame `crm_desempenho(dia, dia, 'responsavel')` para cada dia da semana, 7 chamadas em `Promise.all`, e filtre pela pessoa selecionada. Os toques previstos por dia vêm de `crm_tasks`, contando `due_date` e excluindo os cancelados, com `buscarTodos`.

---

## 3. Mês: meta, realizado e projeção

**Três barras de meta** (componente `BarraMeta`): clientes novos, faturamento de projetos e MRR novo.

- **Barra cheia:** o realizado.
- **Faixa em tom mais claro:** a projeção até o fim do mês, a partir de `projetarMes`.
- **Traço vertical:** a meta do mês, de `crm_metas_mes`.
- **Marcador pequeno:** onde o realizado deveria estar hoje, pelo ritmo do mês.
- **Texto à direita:** "1 de 3 · projeção 2 (67%)". A cor segue a projeção contra a meta.

Mantenha o aviso de que "Faturamento de projetos = implantação dos ganhos, sem mensalidades".

---

## 4. Funil do mês

Troque os 5 cartões por um **funil horizontal** (componente `Funil`):

- Cada etapa é uma barra: Abordados, Responderam, Reuniões, Realizadas, Ganhos.
- A largura de cada barra é proporcional a Abordados, para a queda ficar visível.
- Entre as barras vai a taxa de passagem, por exemplo "↓ 18% responderam". Ao lado, a referência que já existe em `TAXAS_FUNIL` (ex.: "ref. 25%"), em verde se a taxa ficou acima e vermelho se ficou abaixo.
- A pior etapa, a de maior distância abaixo da referência, ganha um selo "gargalo".
- Etapas com zero mostram o número fora da barra.

---

## 5. Dois gráficos de rosca (partes de um todo)

Use rosca **só** para partes que somam 100%, com no máximo 5 fatias. O componente é `Rosca`. Legenda ao lado com número e percentual, e o total no centro.

1. **Toques da semana por canal:** WhatsApp, ligação, Instagram, visita e outros. Vem de `crm_tasks` concluídas na semana, agrupadas por `canal`. Serve para ver se a semana está pesada demais em um canal.
2. **Situação dos leads em cadência:** Sem resposta ainda, Respondeu, Agora não, Pediu para parar e Ganho. Vem de `crm_leads` com `lote_id` de lotes ativos. Serve para ver quanto da base ainda está "fria".

Não use rosca para comparar metas, lotes ou semanas. Para isso servem os anéis e as barras.

---

## 6. Lotes ativos lado a lado (comparar abordagens)

**Barras agrupadas** (componente `ComparaLotes`), uma linha por lote ativo (status diferente de `encerrado`):

- **Três barras por lote:** taxa de resposta, taxa de reunião e aderência, em %.
- **Lote:** nome e régua embaixo, por exemplo "#1B · Mensagem primeiro".
- **Destaque:** a melhor taxa de resposta ganha um selo.
- **Amostra pequena:** abaixo de 30 leads abordados por lote, mostrar "amostra pequena: não conclua ainda".
- **Dados:** reaproveite `metricasLote` de `metricas.ts`.

É aqui que o teste A/B dos lotes Advocacia #1A e #1B aparece.

---

## 7. Tendência de 8 semanas

**Colunas por semana** (componente `Tendencia`) para as 8 últimas semanas:

- **Duas colunas por semana:** reuniões marcadas e fechamentos.
- **Linha de pontos:** a meta de cada semana, quando existir.
- **Semana atual:** em destaque.
- **Dados:** `crm_desempenho(segunda, domingo, 'responsavel')` por semana, 8 chamadas, e `crm_metas_semana` dessas semanas.
- **Pouco histórico:** se houver menos de 2 semanas com dados, mostrar "a tendência aparece a partir da 2ª semana".

---

## 8. Ordem final da tela

1. Briefing do gestor (como está)
2. Guia da tela (como está)
3. **Semana em um olhar:** anéis e frase-resumo
4. **Evolução da semana** e **Mês** lado a lado, empilhados no celular
5. **Funil do mês** e **Toques por canal** (rosca) lado a lado
6. **Lotes ativos lado a lado** e **Situação dos leads** (rosca)
7. **Tendência de 8 semanas**
8. Por pessoa nesta semana (a tabela que existe hoje)
9. Reuniões da semana (como está)
10. "Ver números": o bloco atual de barras e números, recolhido por padrão. A preferência fica salva em `localStorage` com `try/catch`.

Atualize o texto do `GuiaDaTela` do Painel em `guias.ts`:

- **Para que serve:** "Bater o olho e saber se a semana e o mês estão no ritmo da meta, e onde o funil trava."
- **Passos:**
    1. Anéis: o marcador mostra onde você deveria estar hoje.
    2. Mês: a faixa clara é a projeção. Se não passa do traço, ajuste agora.
    3. Funil: o selo "gargalo" mostra a etapa a atacar.
    4. Lotes: compare as abordagens antes de criar o próximo lote.

---

## 9. Detalhes técnicos

- **Componentes:** `AnelMeta`, `BarrasDaSemana`, `BarraMeta`, `Funil`, `Rosca`, `ComparaLotes` e `Tendencia`, todos em `graficos.tsx`, recebendo dados prontos por props, sem buscar nada.
- **Busca de dados:** fica no `Painel.tsx` ou em `dados.ts`, com `Promise.all` e um único estado de carregamento por bloco, usando o esqueleto que o app já usa.
- **SVG:** use `viewBox` com largura 100%. Fontes, cores e espaçamentos seguem o Tailwind do projeto. Nada de cor hex solta: use as classes `fill-emerald-400`, `stroke-slate-700` etc.
- **Acessibilidade:** cada gráfico tem `role="img"` e `aria-label` com a frase do que mostra, por exemplo "Toques feitos: 23 de 39, 59%, esperado 62% até hoje".
- **Migration pendente:** se `crm_metas_semana` ou `crm_desempenho` não existir, mostre o `MigrationPendente` que já existe em `ui.tsx`, sem quebrar a tela.
- **Funções puras:** ritmo esperado, status por cor e escolha do gargalo ficam em `metas.ts`.

---

## 10. Critérios de aceite

- Ao abrir o Painel, os 6 anéis mostram percentual, marcador do esperado para hoje e status em texto e cor.
- O mesmo seletor Equipe / Davi / Nexla muda todos os gráficos.
- As setas de semana mudam anéis, evolução e roscas. O mês acompanha o mês da semana escolhida.
- Funil com larguras proporcionais e selo "gargalo" na pior etapa contra a referência.
- Com 2 lotes ativos, o comparativo mostra as duas linhas com as três taxas e o aviso de amostra pequena.
- Métrica sem meta nunca aparece como "0%".
- Nada é escrito no banco. `npm run build` e `npm run lint` sem erro.
- No celular (390 px) não há rolagem horizontal.
