// Textos dos guias das telas do Comercial (GuiaDaTela) e do modal "Como funciona".
// Ficam aqui, separados dos componentes, para serem reaproveitados nos dois lugares.

import { useCallback, useState } from 'react'

export type GuiaId = 'com-painel' | 'com-hoje' | 'com-lotes' | 'crm' | 'com-segmentos' | 'com-desempenho' | 'com-buscador'

export interface Guia {
  titulo:   string
  paraQue:  string
  passos:   string[]
  quando:   string
  /** Frase extra para o operador (ex.: Segmentos em modo consulta). */
  operador?: string
}

export const GUIAS: Record<GuiaId, Guia> = {
  'com-painel': {
    titulo: 'Painel',
    paraQue: 'Bater o olho e saber se a semana e o mês estão no ritmo da meta, e onde o funil trava.',
    passos: [
      'Anéis: o marcador mostra onde você deveria estar hoje.',
      'Mês: a faixa clara é a projeção. Se não passa do traço, ajuste agora.',
      'Funil: o selo "gargalo" mostra a etapa a atacar.',
      'Lotes: compare as abordagens antes de criar o próximo lote.',
    ],
    quando: 'Segunda de manhã para planejar e sexta à tarde para revisar.',
  },
  'com-hoje': {
    titulo: 'Hoje',
    paraQue: 'Executar os toques do dia em blocos, sem abrir lead por lead.',
    passos: [
      'Comece pelos blocos de lote, do primeiro ao último.',
      'Clique em "Executar em sequência": a mensagem já vem pronta e o WhatsApp abre com o texto.',
      'Registre o resultado de cada lead: feito, respondeu, agora não ou pediu para parar.',
      'Quem respondeu sai da régua: marque a reunião na hora.',
    ],
    quando: 'Todo dia útil, de manhã. A tela só zera quando todos os blocos do dia estiverem feitos.',
  },
  'com-lotes': {
    titulo: 'Lotes',
    paraQue: 'Colocar um grupo de empresas na régua de uma vez, com todos os toques caindo nos mesmos dias da semana.',
    passos: [
      'Busque leads no Buscador ou importe uma planilha.',
      'Crie o lote: segmento, cidade e a terça do disparo (até 60 empresas).',
      'Na segunda antes, prepare: classifique A/B/C e aqueça no Instagram.',
      'Acompanhe aqui as taxas de resposta e reunião de cada lote.',
    ],
    quando: 'Um lote novo por semana, criado até segunda.',
  },
  crm: {
    titulo: 'Pipeline',
    paraQue: 'Acompanhar cada negócio depois que o lead responde, da reunião até o fechamento.',
    passos: [
      'Mova o card quando a etapa mudar.',
      'Abra o lead para ver o histórico, o playbook do segmento e registrar contatos.',
      'Fique de olho nos alertas de lead parado.',
    ],
    quando: 'Sempre que um lead responder, tiver reunião ou receber proposta.',
  },
  'com-segmentos': {
    titulo: 'Segmentos',
    paraQue: 'Configurar cada nicho, com o que dizer, para quem e por quanto. É daqui que a tela Hoje puxa as mensagens.',
    passos: [
      'Playbook: dores do nicho, perguntas de diagnóstico e respostas às objeções. Consulte antes de ligar ou de uma reunião.',
      'Mensagens: o texto de cada toque da régua, com variáveis como {{nome}} e {{area}}.',
      'Planos: Essencial, Profissional e Completo, com preço e o que inclui.',
      'Régua: os toques e os dias de cada um.',
      'Materiais: a apresentação, propostas e depoimentos do segmento. Abra na reunião ou use nas mensagens com {{material:chave}}.',
    ],
    quando: 'Na criação de um segmento e quando os números mostrarem que a mensagem precisa mudar.',
    operador: 'Use esta tela como consulta: o playbook ajuda na ligação e na reunião.',
  },
  'com-desempenho': {
    titulo: 'Desempenho',
    paraQue: 'Descobrir o que está funcionando: qual segmento, qual lote e qual toque trazem resultado.',
    passos: [
      'Compare segmentos pela taxa de resposta, de reunião e de fechamento e pelo ticket médio.',
      'Compare lotes para ver qual mensagem ou cidade respondeu melhor.',
      'Veja em qual toque da régua as pessoas mais respondem.',
    ],
    quando: 'Toda sexta, na revisão da semana.',
  },
  'com-buscador': {
    titulo: 'Buscador',
    paraQue: 'Encontrar empresas no Google, ver quem tem WhatsApp e trazer para a base sem duplicar.',
    passos: [
      'Escolha o segmento e a cidade; as buscas já vêm preenchidas.',
      'Clique em Buscar e filtre por WhatsApp e classe.',
      'Selecione e adicione à base ou crie um lote direto.',
    ],
    quando: 'Na segunda, preparando o lote da semana.',
  },
}

/** Ordem do ciclo, para o modal "Como funciona". */
export const CICLO: GuiaId[] = ['com-buscador', 'com-lotes', 'com-hoje', 'crm', 'com-desempenho']

/** O que cada número das telas conta (vai no `title`, como tooltip). */
export const DICAS: Record<string, string> = {
  toquesDia:   'Toques do dia: pendentes até hoje (inclui atrasados) mais os feitos hoje.',
  feitos:      'Feitos: toques concluídos hoje, sem contar os cancelados.',
  pendentes:   'Pendentes: toques com data até hoje e ainda não feitos.',
  atrasados:   'Atrasados: toques com data anterior a hoje e ainda não feitos.',
  abordados:   'Abordados: leads com pelo menos um toque feito no período.',
  respostas:   'Respostas: leads que responderam no período.',
  reunioesMarcadas:   'Reuniões marcadas no período.',
  reunioesRealizadas: 'Reuniões que aconteceram no período (não conta no-show).',
  ganhos:      'Ganhos: negócios fechados no período.',
  aderencia:   'Aderência: dos toques previstos no período, quantos foram feitos no dia certo.',
  ticket:      'Ticket médio: faturamento de implantação ÷ ganhos.',
  faturamento: 'Faturamento: valor de implantação dos ganhos, sem mensalidades.',
  mrr:         'MRR: mensalidades novas dos ganhos do período.',
  diasAteGanho: 'Dias até ganho: média de dias entre o primeiro toque e o fechamento.',
  rendimento:  'R$/abordado: faturamento ÷ leads abordados. É a medida de qual segmento ou lote rende mais.',
  encontrados: 'Encontrados: empresas abertas, na cidade buscada, sem as descartadas antes.',
  jaNoCrm:     'Já no CRM: o mesmo lugar do Google ou o mesmo telefone já existe na base.',
  novos:       'Novos: ainda não estão no CRM.',
  comWhatsapp: 'Com WhatsApp: número conferido na Evolution.',
  classeA:     'Classe A: empresas com avaliações acima do mínimo escolhido.',
  ritmo:       'A linha branca mostra onde a barra deveria estar hoje para bater a meta na sexta.',
  tarefasGestor: 'Tarefas do gestor feitas ÷ criadas para o dia.',
  // Painel com gráficos
  anel:        'O arco é o realizado ÷ meta. O traço branco marca onde deveria estar hoje (dias úteis passados ÷ 5). No ritmo: igual ou acima do esperado; atenção: 70–99%; atrasado: abaixo de 70%.',
  evolucao:    'Barras: toques feitos em cada dia (cheia) e previstos para o dia (contorno, sem os cancelados). Linha verde: acumulado da semana; tracejada: meta da semana dividida pelos 5 dias úteis.',
  mesBarra:    'Barra cheia: realizado. Faixa clara: projeção até o fim do mês no ritmo atual. Traço branco: meta do mês. Marcador pequeno: onde deveria estar hoje.',
  funil:       'Largura proporcional aos abordados. Entre as etapas, a taxa de passagem e a referência. Gargalo: a etapa mais abaixo da referência (com base de pelo menos 5).',
  porCanal:    'Toques concluídos na semana por canal, sem os pulados e cancelados.',
  situacao:    'Leads dos lotes ativos: ganho, pediu para parar, agora não (com data para retomar), respondeu ou ainda sem resposta.',
  lotes:       'Resposta: responderam ÷ abordados. Reunião: chegaram à reunião ÷ responderam. Aderência: toques feitos no dia previsto. O traço é a referência.',
  tendencia:   'Reuniões marcadas e fechamentos por semana (segunda a domingo). Pontilhado: a meta de cada semana, quando existe.',
}

/** Tooltip de cada métrica da meta da semana (campo de crm_metas_semana). */
export const DICAS_META: Record<string, string> = {
  novos_em_cadencia:   'Leads de lotes com disparo nesta semana.',
  toques:              'Toques concluídos na semana, sem contar os pulados e cancelados.',
  ligacoes:            'Ligações concluídas na semana.',
  visitas:             'Visitas concluídas na semana.',
  respostas:           'Leads que responderam na semana.',
  reunioes_marcadas:   'Reuniões criadas na semana.',
  reunioes_realizadas: 'Reuniões que aconteceram na semana (não conta no-show).',
  fechamentos:         'Negócios ganhos com data de fechamento na semana.',
  faturamento_implant: 'Soma da implantação dos ganhos da semana, sem mensalidades.',
  ticket_medio_min:    'Faturamento de implantação ÷ ganhos. A meta é um valor mínimo.',
}

// ── Guia aberto/oculto ────────────────────────────────────────────────────────

export interface GuiaEstado {
  visivel:     boolean
  podeOcultar: boolean
  ocultar:     () => void
  mostrar:     () => void
}

const chaveGuia = (id: GuiaId) => `guia-comercial:${id}`

function lerOculto(id: GuiaId): boolean {
  try { return localStorage.getItem(chaveGuia(id)) === 'oculto' } catch { return false }
}

/**
 * Estado do guia de uma tela. A escolha "Entendi, ocultar" fica no localStorage.
 * `sempre` = tela vazia: o guia aparece mesmo que tenha sido ocultado.
 */
export function useGuia(id: GuiaId, sempre = false): GuiaEstado {
  const [oculto, setOculto] = useState(() => lerOculto(id))
  const ocultar = useCallback(() => {
    try { localStorage.setItem(chaveGuia(id), 'oculto') } catch { /* modo privado: só nesta sessão */ }
    setOculto(true)
  }, [id])
  const mostrar = useCallback(() => {
    try { localStorage.removeItem(chaveGuia(id)) } catch { /* idem */ }
    setOculto(false)
  }, [id])
  return { visivel: sempre || !oculto, podeOcultar: !sempre, ocultar, mostrar }
}

// ── Preferências simples da tela Hoje ─────────────────────────────────────────

export function lerPreferencia(chave: string): string | null {
  try { return localStorage.getItem(chave) } catch { return null }
}

export function salvarPreferencia(chave: string, valor: string) {
  try { localStorage.setItem(chave, valor) } catch { /* sem localStorage: vale só nesta sessão */ }
}
