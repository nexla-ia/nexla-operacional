// Fluxos de resultado do lead (seção 5.4 do plano): toque feito, não atendeu,
// respondeu, marcar reunião, agora não e pediu para parar.
// Cada função grava no banco e devolve o que mudou, para a tela atualizar o
// estado local sem recarregar tudo.

import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmStage, CrmTask, CrmInteractionType, CrmResultado } from '../../lib/types'
import {
  CANAL_INTERACAO, MOTIVO_PEDIU_PARAR, addDias, canalOf, fmtDataBR, hojeISO,
} from '../crm/constants'
import { ETAPA, DIAS_RETOMAR } from './constants'
import { cancelarToquesPendentes } from './dados'

export interface ContextoResultado {
  /** Todas as etapas (o fluxo procura a etapa pelo nome no funil do lead). */
  stages: CrmStage[]
  autor:  string | null
}

export interface Mudancas {
  lead:  Partial<CrmLead>
  /** Toques que mudaram (o atual e os cancelados). */
  tasks: { id: string; changes: Partial<CrmTask> }[]
  /** Tarefas novas (reunião e confirmações). */
  novas: CrmTask[]
  erro:  string | null
}

async function registrar(leadId: string, tipo: CrmInteractionType, conteudo: string, autor: string | null) {
  await supabase.from('crm_interactions').insert({ lead_id: leadId, tipo, conteudo, autor_nome: autor })
}

function etapaDoFunil(stages: CrmStage[], funilId: string | null, nome: string): CrmStage | null {
  const alvo = nome.toLowerCase()
  return stages.find(s => s.funil_id === funilId && s.nome.toLowerCase() === alvo) ?? null
}

/** Move o lead para a etapa com esse nome no funil dele (se existir). */
async function moverPara(lead: CrmLead, ctx: ContextoResultado, nome: string, patch: Partial<CrmLead>) {
  const destino = etapaDoFunil(ctx.stages, lead.funil_id, nome)
  if (destino && destino.id !== lead.stage_id) {
    const origem = ctx.stages.find(s => s.id === lead.stage_id)
    patch.stage_id = destino.id
    patch.data_entrada_etapa = new Date().toISOString()
    await registrar(lead.id, 'etapa', `${origem?.nome ?? 'Sem etapa'} → ${destino.nome}`, ctx.autor)
  }
}

/** Ids dos toques pendentes da régua do lead (os que serão cancelados). */
async function pendentesDaRegua(leadId: string): Promise<string[]> {
  const { data } = await supabase.from('crm_tasks').select('id')
    .eq('lead_id', leadId).eq('concluida', false).not('cadence_id', 'is', null)
  return (data ?? []).map(r => r.id as string)
}

async function tirarDaCadencia(leadId: string, m: Mudancas) {
  const ids = await pendentesDaRegua(leadId)
  if (ids.length === 0) return
  const erro = await cancelarToquesPendentes([leadId])
  if (erro) { m.erro = erro; return }
  for (const id of ids) m.tasks.push({ id, changes: { concluida: true, resultado: 'cancelado' } })
}

/** Conclui o toque com o resultado e registra no histórico. */
export async function concluirToque(task: CrmTask, resultado: CrmResultado, autor: string | null, nota = ''): Promise<Mudancas> {
  const agora = new Date().toISOString()
  const m: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  const { error } = await supabase.from('crm_tasks')
    .update({ concluida: true, concluida_em: agora, resultado }).eq('id', task.id)
  if (error) { m.erro = error.message; return m }
  m.tasks.push({ id: task.id, changes: { concluida: true, concluida_em: agora, resultado } })

  const canal = canalOf(task.canal)
  const temCanal = !!task.canal && task.canal !== 'outro'
  const texto = temCanal
    ? `${canal.label} — ${task.titulo}${resultado === 'nao_atendeu' ? ' · não atendeu' : ''}`
    : `Tarefa concluída: ${task.titulo}`
  await registrar(task.lead_id, task.canal ? CANAL_INTERACAO[task.canal] : 'tarefa',
    nota.trim() ? `${texto}\n${nota.trim()}` : texto, autor)

  if (temCanal) {
    m.lead.data_ult_contato = agora
    await supabase.from('crm_leads').update({ data_ult_contato: agora }).eq('id', task.lead_id)
  }
  return m
}

function juntar(a: Mudancas, b: Mudancas): Mudancas {
  return {
    lead:  { ...a.lead, ...b.lead },
    tasks: [...a.tasks, ...b.tasks],
    novas: [...a.novas, ...b.novas],
    erro:  a.erro ?? b.erro,
  }
}

/** Respondeu: grava respondeu_em, sai da cadência e vai para "Respondeu". */
export async function marcarRespondeu(lead: CrmLead, ctx: ContextoResultado, opts: { texto?: string; task?: CrmTask } = {}): Promise<Mudancas> {
  let m: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'respondeu', ctx.autor)
  if (m.erro) return m

  const agora = new Date().toISOString()
  const patch: Partial<CrmLead> = {
    respondeu_em: lead.respondeu_em ?? agora,
    data_ult_contato: agora,
    status: 'aberto',
  }
  await moverPara(lead, ctx, ETAPA.respondeu, patch)
  const sai: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'resposta',
    `Respondeu${opts.texto?.trim() ? `: ${opts.texto.trim()}` : ''} — saiu da cadência`, ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Marca a reunião: tarefa da reunião + confirmações D-1 e 2h antes, etapa "Reunião marcada".
    (A tabela de reuniões com status entra na Fase 2.) */
export async function marcarReuniao(
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: { id: string | null; nome: string | null } },
  opts: { data: string; hora: string; formato: 'presencial' | 'video' | 'telefone'; mensagemConfirmacao: string },
): Promise<Mudancas> {
  const m: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  const formatoLabel = opts.formato === 'video' ? 'por vídeo' : opts.formato === 'telefone' ? 'por telefone' : 'presencial'
  const [h, min] = opts.hora.split(':').map(Number)
  const duasAntes = `${String(Math.max(0, (h || 0) - 2)).padStart(2, '0')}:${String(min || 0).padStart(2, '0')}`
  const hoje = hojeISO()
  const base = {
    lead_id:          lead.id,
    responsavel_id:   ctx.responsavel.id,
    responsavel_nome: ctx.responsavel.nome,
  }
  const linhas = [
    { ...base, titulo: `Reunião ${formatoLabel} às ${opts.hora}`, descricao: null, canal: 'reuniao', due_date: opts.data },
    ...(addDias(opts.data, -1) >= hoje
      ? [{ ...base, titulo: 'Confirmar reunião (D-1)', descricao: opts.mensagemConfirmacao || null, canal: 'whatsapp', due_date: addDias(opts.data, -1) }]
      : []),
    { ...base, titulo: `Confirmar reunião (2h antes · ${duasAntes})`, descricao: opts.mensagemConfirmacao || null, canal: 'whatsapp', due_date: opts.data },
  ]
  const { data, error } = await supabase.from('crm_tasks').insert(linhas).select()
  if (error) { m.erro = error.message; return m }
  m.novas = (data ?? []) as CrmTask[]

  const patch: Partial<CrmLead> = { status: 'aberto' }
  await moverPara(lead, ctx, ETAPA.reuniaoMarcada, patch)
  if (Object.keys(patch).length > 1) await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  m.lead = patch
  await registrar(lead.id, 'reuniao', `Reunião marcada para ${fmtDataBR(opts.data)} às ${opts.hora} (${formatoLabel})`, ctx.autor)
  return m
}

/** Agora não: volta em 30 dias, etapa "Nutrição", sai da cadência. */
export async function agoraNao(lead: CrmLead, ctx: ContextoResultado, opts: { task?: CrmTask } = {}): Promise<Mudancas> {
  let m: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'feito', ctx.autor)
  if (m.erro) return m

  const retomar = addDias(hojeISO(), DIAS_RETOMAR)
  const patch: Partial<CrmLead> = { retomar_em: retomar, status: 'aberto' }
  await moverPara(lead, ctx, ETAPA.nutricao, patch)
  const sai: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'nota', `Agora não — pode voltar a um lote a partir de ${fmtDataBR(retomar)}`, ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Pediu para parar (LGPD): nunca mais contatar, perdido, sai da cadência. */
export async function pediuParar(lead: CrmLead, ctx: ContextoResultado, opts: { task?: CrmTask } = {}): Promise<Mudancas> {
  let m: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'feito', ctx.autor)
  if (m.erro) return m

  const agora = new Date().toISOString()
  const patch: Partial<CrmLead> = {
    nao_contatar: true, status: 'perdido', motivo_perda: MOTIVO_PEDIU_PARAR,
    data_fechamento: agora, retomar_em: null,
  }
  const perdido = ctx.stages.find(s => s.funil_id === lead.funil_id && s.tipo === 'perdido')
  if (perdido) await moverPara(lead, ctx, perdido.nome, patch)
  const sai: Mudancas = { lead: {}, tasks: [], novas: [], erro: null }
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'perdido', 'Pediu para parar — não contatar mais (LGPD)', ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Fluxo completo do "Respondeu" (com reunião opcional), usado pela tela Hoje e pelo painel do lead. */
export async function responder(
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: { id: string | null; nome: string | null } },
  form: { texto: string; reuniao: { data: string; hora: string; formato: 'presencial' | 'video' | 'telefone' } | null },
  opts: { task?: CrmTask; mensagemConfirmacao: (dia: string, hora: string) => string },
): Promise<Mudancas> {
  const m = await marcarRespondeu(lead, ctx, { texto: form.texto, task: opts.task })
  if (m.erro || !form.reuniao) return m
  const r = form.reuniao
  const leadAtual = { ...lead, ...m.lead } as CrmLead
  const reuniao = await marcarReuniao(leadAtual, ctx, {
    ...r, mensagemConfirmacao: opts.mensagemConfirmacao(fmtDataBR(r.data), r.hora),
  })
  return juntar(m, reuniao)
}
