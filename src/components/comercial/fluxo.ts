// Peças comuns dos fluxos do lead (resultados.ts e reunioes.ts): histórico,
// troca de etapa pelo nome e o pacote de mudanças que a tela aplica no estado.

import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmStage, CrmTask, CrmInteractionType, CrmReuniao } from '../../lib/types'

export interface ContextoResultado {
  /** Todas as etapas (o fluxo procura a etapa pelo nome no funil do lead). */
  stages: CrmStage[]
  autor:  string | null
}

export type Responsavel = { id: string | null; nome: string | null }

export interface Mudancas {
  lead:  Partial<CrmLead>
  /** Toques que mudaram (o atual e os cancelados). */
  tasks: { id: string; changes: Partial<CrmTask> }[]
  /** Tarefas novas (reunião, confirmações, reagendamento). */
  novas: CrmTask[]
  erro:  string | null
  /** Reunião criada ou alterada (Fase 2). */
  reuniao?: CrmReuniao
}

export const vazio = (): Mudancas => ({ lead: {}, tasks: [], novas: [], erro: null })

export function juntar(a: Mudancas, b: Mudancas): Mudancas {
  return {
    lead:    { ...a.lead, ...b.lead },
    tasks:   [...a.tasks, ...b.tasks],
    novas:   [...a.novas, ...b.novas],
    erro:    a.erro ?? b.erro,
    reuniao: b.reuniao ?? a.reuniao,
  }
}

export async function registrar(leadId: string, tipo: CrmInteractionType, conteudo: string, autor: string | null) {
  await supabase.from('crm_interactions').insert({ lead_id: leadId, tipo, conteudo, autor_nome: autor })
}

function etapaDoFunil(stages: CrmStage[], funilId: string | null, nome: string): CrmStage | null {
  const alvo = nome.toLowerCase()
  return stages.find(s => s.funil_id === funilId && s.nome.toLowerCase() === alvo) ?? null
}

/** Põe no patch a troca para a etapa com esse nome no funil do lead (se existir) e registra. */
export async function moverPara(lead: CrmLead, ctx: ContextoResultado, nome: string, patch: Partial<CrmLead>) {
  const destino = etapaDoFunil(ctx.stages, lead.funil_id, nome)
  if (destino && destino.id !== lead.stage_id) {
    const origem = ctx.stages.find(s => s.id === lead.stage_id)
    patch.stage_id = destino.id
    patch.data_entrada_etapa = new Date().toISOString()
    await registrar(lead.id, 'etapa', `${origem?.nome ?? 'Sem etapa'} → ${destino.nome}`, ctx.autor)
  }
}
