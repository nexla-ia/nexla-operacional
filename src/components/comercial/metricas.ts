// Contas do lote (Fase 1). O painel com metas e o desempenho por segmento
// (Fase 2) devem migrar essas contas para uma função SQL.

import type { CrmLead, CrmStage, CrmTask } from '../../lib/types'
import { cancelada } from '../crm/constants'
import { ETAPA } from './constants'

const ETAPAS_REUNIAO: string[] = [ETAPA.reuniaoMarcada, ETAPA.reuniaoRealizada, ETAPA.proposta]

function dataLocal(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

export interface MetricasLote {
  leads: number
  abordados: number
  toquesPrevistos: number
  toquesFeitos: number
  responderam: number
  reunioes: number
  ganhos: number
  pararam: number
  taxaResposta: number
  taxaReuniao: number
  aderencia: number
}

export function metricasLote(leads: CrmLead[], tarefas: CrmTask[], stages: CrmStage[]): MetricasLote {
  const nomeEtapa = new Map(stages.map(s => [s.id, s.nome]))
  const validas   = tarefas.filter(t => !cancelada(t))
  const feitas    = validas.filter(t => t.concluida)
  const abordados = new Set(feitas.map(t => t.lead_id)).size
  const responderam = leads.filter(l => l.respondeu_em).length
  const reunioes  = leads.filter(l =>
    l.status === 'ganho' || ETAPAS_REUNIAO.includes(nomeEtapa.get(l.stage_id ?? '') ?? '')).length
  const noDia     = feitas.filter(t => t.concluida_em && t.due_date && dataLocal(t.concluida_em) === t.due_date).length

  return {
    leads: leads.length,
    abordados,
    toquesPrevistos: validas.length,
    toquesFeitos: feitas.length,
    responderam,
    reunioes,
    ganhos: leads.filter(l => l.status === 'ganho').length,
    pararam: leads.filter(l => l.nao_contatar).length,
    taxaResposta: pct(responderam, abordados),
    taxaReuniao: pct(reunioes, responderam),
    aderencia: pct(noDia, feitas.filter(t => t.concluida_em).length),
  }
}
