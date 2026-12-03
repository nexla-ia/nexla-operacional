// Contas do Painel (Fase 2): meta × realizado da semana, meta da equipe,
// funil do mês com as taxas de referência e projeção do mês.
// O realizado vem pronto do banco (crm_desempenho / crm_realizado_semana).

import type { CrmDesempenhoLinha, CrmMetaSemana } from '../../lib/types'
import { addDias } from '../crm/constants'

// ── Semana e mês (segunda a domingo, datas locais) ──────────────────────────

/** Segunda-feira da semana de uma data (YYYY-MM-DD). */
export function segundaDaSemana(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  const dow = (d.getDay() + 6) % 7 // seg = 0 … dom = 6
  return addDias(iso.slice(0, 10), -dow)
}

export function inicioDoMes(iso: string): string {
  return `${iso.slice(0, 7)}-01`
}

export function proximoMes(iso: string): string {
  const [a, m] = iso.slice(0, 7).split('-').map(Number)
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`
}

export function diasNoMes(iso: string): number {
  const [a, m] = iso.slice(0, 7).split('-').map(Number)
  return new Date(a, m, 0).getDate()
}

/** Projeção do mês pelo ritmo atual: realizado ÷ dias passados × dias do mês. */
export function projetarMes(realizado: number, hoje: string): number {
  const dia = Number(hoje.slice(8, 10))
  return dia > 0 ? Math.round((realizado / dia) * diasNoMes(hoje) * 100) / 100 : realizado
}

// ── Meta × realizado ─────────────────────────────────────────────────────────

export type CampoMeta = Exclude<keyof CrmMetaSemana, 'id' | 'semana_inicio' | 'responsavel_id' | 'segmento_id'>

export interface MetricaMeta {
  campo:   CampoMeta
  label:   string
  moeda?:  boolean
  /** ticket médio: a meta é um mínimo por venda, não um total. */
  minimo?: boolean
  realizado: (l: CrmDesempenhoLinha) => number
}

export const ticketMedio = (l: Pick<CrmDesempenhoLinha, 'faturamento' | 'fechamentos'>) =>
  l.fechamentos ? Number(l.faturamento) / l.fechamentos : 0

export const METRICAS_META: MetricaMeta[] = [
  { campo: 'novos_em_cadencia',   label: 'Novos em cadência',   realizado: l => l.novos_em_cadencia },
  { campo: 'toques',              label: 'Toques feitos',       realizado: l => l.toques },
  { campo: 'ligacoes',            label: 'Ligações',            realizado: l => l.ligacoes },
  { campo: 'visitas',             label: 'Visitas',             realizado: l => l.visitas },
  { campo: 'respostas',           label: 'Respostas',           realizado: l => l.respostas },
  { campo: 'reunioes_marcadas',   label: 'Reuniões marcadas',   realizado: l => l.reunioes_marcadas },
  { campo: 'reunioes_realizadas', label: 'Reuniões realizadas', realizado: l => l.reunioes_realizadas },
  { campo: 'fechamentos',         label: 'Fechamentos',         realizado: l => l.fechamentos },
  { campo: 'faturamento_implant', label: 'Faturamento de implantação', moeda: true, realizado: l => Number(l.faturamento) },
  { campo: 'ticket_medio_min',    label: 'Ticket médio',        moeda: true, minimo: true, realizado: ticketMedio },
]

export const CAMPOS_META: CampoMeta[] = METRICAS_META.map(m => m.campo)

export const TICKET_MIN_PADRAO = 1500

export function metaZerada(): Record<CampoMeta, number> {
  return Object.fromEntries(CAMPOS_META.map(c => [c, c === 'ticket_medio_min' ? TICKET_MIN_PADRAO : 0])) as Record<CampoMeta, number>
}

export function linhaZerada(): CrmDesempenhoLinha {
  return {
    chave: null, total: false, novos_em_cadencia: 0, abordados: 0, toques: 0, ligacoes: 0, visitas: 0,
    respostas: 0, reunioes_marcadas: 0, reunioes_realizadas: 0, no_show: 0, fechamentos: 0,
    faturamento: 0, mrr: 0, toques_previstos: 0, toques_no_dia: 0, dias_ate_ganho: null,
  }
}

/** Meta da equipe: a linha "equipe" (sem responsável) se existir; senão a soma das individuais.
    Só metas gerais (sem segmento). */
export function metaDaEquipe(metas: CrmMetaSemana[]): { meta: Record<CampoMeta, number>; origem: 'equipe' | 'soma' | 'nenhuma' } {
  const gerais = metas.filter(m => !m.segmento_id)
  const equipe = gerais.find(m => !m.responsavel_id)
  if (equipe) return { meta: pegarCampos(equipe), origem: 'equipe' }
  const pessoas = gerais.filter(m => m.responsavel_id)
  if (pessoas.length === 0) return { meta: metaZerada(), origem: 'nenhuma' }
  const soma = metaZerada()
  for (const c of CAMPOS_META) {
    if (c === 'ticket_medio_min') continue
    soma[c] = pessoas.reduce((s, p) => s + Number(p[c] || 0), 0)
  }
  // Ticket mínimo não soma: vale o maior pedido entre as pessoas
  soma.ticket_medio_min = Math.max(...pessoas.map(p => Number(p.ticket_medio_min || 0)))
  return { meta: soma, origem: 'soma' }
}

export function metaDaPessoa(metas: CrmMetaSemana[], pessoaId: string): Record<CampoMeta, number> | null {
  const m = metas.find(x => !x.segmento_id && x.responsavel_id === pessoaId)
  return m ? pegarCampos(m) : null
}

function pegarCampos(m: CrmMetaSemana): Record<CampoMeta, number> {
  return Object.fromEntries(CAMPOS_META.map(c => [c, Number(m[c] || 0)])) as Record<CampoMeta, number>
}

/** % da meta (0–∞). Meta zero → null (sem meta). */
export function progresso(realizado: number, meta: number): number | null {
  if (!meta) return null
  return Math.round((realizado / meta) * 100)
}

/** Aderência à régua: % dos toques previstos feitos no próprio dia. null se não havia toque previsto. */
export function aderencia(l: Pick<CrmDesempenhoLinha, 'toques_previstos' | 'toques_no_dia'>): number | null {
  return l.toques_previstos ? Math.round((l.toques_no_dia / l.toques_previstos) * 100) : null
}

// ── Funil e taxas de referência ─────────────────────────────────────────────

export interface TaxaFunil {
  key:    'resposta' | 'reuniao' | 'comparecimento' | 'fechamento'
  label:  string
  de:     string
  para:   string
  ref:    number
  dica:   string
  num:    (l: CrmDesempenhoLinha) => number
  den:    (l: CrmDesempenhoLinha) => number
}

export const TAXAS_FUNIL: TaxaFunil[] = [
  {
    key: 'resposta', label: 'Resposta', de: 'abordados', para: 'responderam', ref: 25,
    dica: 'Taxa de resposta baixa → troque a mensagem 1 ou o segmento.',
    num: l => l.respostas, den: l => l.abordados,
  },
  {
    key: 'reuniao', label: 'Reunião', de: 'responderam', para: 'marcaram reunião', ref: 40,
    dica: 'Pouca resposta vira reunião → responda em minutos e ofereça dois horários fechados.',
    num: l => l.reunioes_marcadas, den: l => l.respostas,
  },
  {
    key: 'comparecimento', label: 'Comparecimento', de: 'reuniões no período', para: 'realizadas', ref: 80,
    dica: 'Muito no-show → confirme na véspera e 2 horas antes; prefira ir até o escritório.',
    num: l => l.reunioes_realizadas, den: l => l.reunioes_realizadas + l.no_show,
  },
  {
    key: 'fechamento', label: 'Fechamento', de: 'reuniões realizadas', para: 'fecharam', ref: 25,
    dica: 'Pouco fechamento → mostre a demo com os dados do lead e saia da reunião com o próximo passo marcado.',
    num: l => l.fechamentos, den: l => l.reunioes_realizadas,
  },
]

/** Taxa em % (inteiro) ou null quando não há base. */
export function taxa(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 100) : null
}
