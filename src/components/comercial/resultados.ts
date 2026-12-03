// Fluxos de resultado do lead (seção 5.4 do plano): toque feito, não atendeu,
// respondeu, marcar reunião, agora não e pediu para parar.
// Cada função grava no banco e devolve o que mudou, para a tela atualizar o
// estado local sem recarregar tudo.

import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmTask, CrmResultado } from '../../lib/types'
import {
  CANAL_INTERACAO, MOTIVO_PEDIU_PARAR, addDias, canalOf, fmtDataBR, hojeISO,
} from '../crm/constants'
import { ETAPA, DIAS_RETOMAR } from './constants'
import { cancelarToquesPendentes } from './dados'
import { moverPara, registrar, juntar, vazio, type ContextoResultado, type Mudancas, type Responsavel } from './fluxo'
import { aoConcluirTarefaDeReuniao, criarReuniao, reunioesDisponivel } from './reunioes'

export type { ContextoResultado, Mudancas } from './fluxo'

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
  const m = vazio()
  const { error } = await supabase.from('crm_tasks')
    .update({ concluida: true, concluida_em: agora, resultado }).eq('id', task.id)
  if (error) { m.erro = error.message; return m }
  m.tasks.push({ id: task.id, changes: { concluida: true, concluida_em: agora, resultado } })
  await aoConcluirTarefaDeReuniao(task)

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

/** Toda ligação clicada no sistema fica no histórico do lead. */
export async function registrarLigacao(leadId: string, autor: string | null) {
  const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  await registrar(leadId, 'ligacao', `Ligação iniciada pelo sistema · ${hora}`, autor)
}

/** O resultado pode ser desfeito no mesmo dia (toque feito hoje, não cancelado). */
export function podeDesfazer(task: Pick<CrmTask, 'concluida' | 'concluida_em' | 'resultado'>): boolean {
  if (!task.concluida || task.resultado === 'cancelado' || !task.concluida_em) return false
  const d = new Date(task.concluida_em)
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return dia === hojeISO()
}

/** Desfaz só o resultado deste toque: volta a pendente. A situação do lead não muda. */
export async function desfazerToque(task: CrmTask, autor: string | null): Promise<Mudancas> {
  const m = vazio()
  if (!podeDesfazer(task)) { m.erro = 'Só dá para desfazer um toque feito hoje.'; return m }
  const changes = { concluida: false, concluida_em: null, resultado: null }
  const { error } = await supabase.from('crm_tasks').update(changes).eq('id', task.id)
  if (error) { m.erro = error.message; return m }
  m.tasks.push({ id: task.id, changes })
  await registrar(task.lead_id, 'nota', `Resultado desfeito: ${task.titulo}`, autor)
  return m
}

/** Respondeu: grava respondeu_em, sai da cadência e vai para "Respondeu". */
export async function marcarRespondeu(lead: CrmLead, ctx: ContextoResultado, opts: { texto?: string; task?: CrmTask } = {}): Promise<Mudancas> {
  let m = vazio()
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'respondeu', ctx.autor)
  if (m.erro) return m

  const agora = new Date().toISOString()
  const patch: Partial<CrmLead> = {
    respondeu_em: lead.respondeu_em ?? agora,
    data_ult_contato: agora,
    status: 'aberto',
  }
  await moverPara(lead, ctx, ETAPA.respondeu, patch)
  const sai = vazio()
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'resposta',
    `Respondeu${opts.texto?.trim() ? `: ${opts.texto.trim()}` : ''} — saiu da cadência`, ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Marca a reunião e move para "Reunião marcada". Com a migration 047 a reunião vai
    para crm_reunioes (reunioes.ts); antes dela, vira tarefa + confirmações D-1 e 2h. */
export async function marcarReuniao(
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: Responsavel },
  opts: { data: string; hora: string; formato: 'presencial' | 'video' | 'telefone'; mensagemConfirmacao: string },
): Promise<Mudancas> {
  if (await reunioesDisponivel()) return criarReuniao(lead, ctx, opts)
  const m = vazio()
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
  let m = vazio()
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'feito', ctx.autor)
  if (m.erro) return m

  const retomar = addDias(hojeISO(), DIAS_RETOMAR)
  const patch: Partial<CrmLead> = { retomar_em: retomar, status: 'aberto' }
  await moverPara(lead, ctx, ETAPA.nutricao, patch)
  const sai = vazio()
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'nota', `Agora não — pode voltar a um lote a partir de ${fmtDataBR(retomar)}`, ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Pediu para parar (LGPD): nunca mais contatar, perdido, sai da cadência. */
export async function pediuParar(lead: CrmLead, ctx: ContextoResultado, opts: { task?: CrmTask } = {}): Promise<Mudancas> {
  let m = vazio()
  if (opts.task && !opts.task.concluida) m = await concluirToque(opts.task, 'feito', ctx.autor)
  if (m.erro) return m

  const agora = new Date().toISOString()
  const patch: Partial<CrmLead> = {
    nao_contatar: true, status: 'perdido', motivo_perda: MOTIVO_PEDIU_PARAR,
    data_fechamento: agora, retomar_em: null,
  }
  const perdido = ctx.stages.find(s => s.funil_id === lead.funil_id && s.tipo === 'perdido')
  if (perdido) await moverPara(lead, ctx, perdido.nome, patch)
  const sai = vazio()
  await tirarDaCadencia(lead.id, sai)

  const { error } = await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  if (error) return { ...juntar(m, sai), erro: error.message }
  await registrar(lead.id, 'perdido', 'Pediu para parar — não contatar mais (LGPD)', ctx.autor)
  return juntar(juntar(m, sai), { lead: patch, tasks: [], novas: [], erro: null })
}

/** Fluxo completo do "Respondeu" (com reunião opcional), usado pela tela Hoje e pelo painel do lead. */
export async function responder(
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: Responsavel },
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
