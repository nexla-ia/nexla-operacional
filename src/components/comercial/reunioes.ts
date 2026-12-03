// Reuniões do lead (Fase 2, migration 047): marcar, confirmar (D-1 e 2h),
// realizada, no-show, remarcar e cancelar. Cada função grava no banco e
// devolve as Mudancas para a tela atualizar o estado local.

import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmReuniao, CrmReuniaoFormato, CrmReuniaoStatus, CrmTask } from '../../lib/types'
import { addDias, fmtDataBR, hojeISO } from '../crm/constants'
import { ETAPA } from './constants'
import { moverPara, registrar, vazio, juntar, type ContextoResultado, type Mudancas, type Responsavel } from './fluxo'

export type ReuniaoComLead = CrmReuniao & { lead: CrmLead | null }

export const FORMATOS: { key: CrmReuniaoFormato; label: string; frase: string }[] = [
  { key: 'presencial', label: 'Presencial', frase: 'presencial' },
  { key: 'video',      label: 'Vídeo',      frase: 'por vídeo' },
  { key: 'telefone',   label: 'Telefone',   frase: 'por telefone' },
]
const fraseFormato = (f: CrmReuniaoFormato) => FORMATOS.find(x => x.key === f)?.frase ?? f

export const STATUS_REUNIAO: Record<CrmReuniaoStatus, { label: string; chip: string }> = {
  agendada:  { label: 'Agendada',  chip: 'bg-indigo-500/15 text-indigo-300 ring-indigo-500/25' },
  realizada: { label: 'Realizada', chip: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/25' },
  no_show:   { label: 'No-show',   chip: 'bg-red-500/15 text-red-300 ring-red-500/25' },
  remarcada: { label: 'Remarcada', chip: 'bg-slate-500/15 text-slate-300 ring-slate-500/25' },
  cancelada: { label: 'Cancelada', chip: 'bg-slate-500/15 text-slate-400 ring-slate-500/25' },
}

/** Títulos das tarefas de confirmação — concluir a tarefa marca a confirmação na reunião. */
export const TITULO_CONFIRMAR_D1 = 'Confirmar reunião (D-1)'
const PREFIXO_CONFIRMAR_2H = 'Confirmar reunião (2h'

let checagem: Promise<boolean> | null = null
/** A migration 047 já rodou? (não guarda o "não": a migration pode rodar com a tela aberta) */
export function reunioesDisponivel(): Promise<boolean> {
  if (!checagem) {
    checagem = Promise.resolve(supabase.from('crm_reunioes').select('id').limit(1)).then(r => !r.error)
  }
  return checagem.then(ok => { if (!ok) checagem = null; return ok })
}

/** Data e hora locais ("2026-12-08", "09:30") → ISO. */
export function dataHoraISO(data: string, hora: string): string {
  return new Date(`${data}T${hora || '09:00'}:00`).toISOString()
}

/** ISO → data e hora locais. */
export function partesDataHora(iso: string): { data: string; hora: string } {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return { data: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, hora: `${p(d.getHours())}:${p(d.getMinutes())}` }
}

export interface NovaReuniao {
  data:    string
  hora:    string
  formato: CrmReuniaoFormato
  /** Texto do template "Confirmação de reunião" já renderizado. */
  mensagemConfirmacao: string
}

/** Marca a reunião: grava em crm_reunioes, cria as confirmações D-1 e 2h antes e move para "Reunião marcada". */
export async function criarReuniao(
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: Responsavel },
  opts: NovaReuniao & { anteriorId?: string | null },
): Promise<Mudancas> {
  const m = vazio()
  const { data: nova, error } = await supabase.from('crm_reunioes').insert({
    lead_id:             lead.id,
    data_hora:           dataHoraISO(opts.data, opts.hora),
    formato:             opts.formato,
    responsavel_id:      ctx.responsavel.id,
    reuniao_anterior_id: opts.anteriorId ?? null,
  }).select().single()
  if (error || !nova) { m.erro = error?.message ?? 'Não foi possível criar a reunião.'; return m }
  m.reuniao = nova as CrmReuniao

  const [h, min] = opts.hora.split(':').map(Number)
  const duasAntes = `${String(Math.max(0, (h || 0) - 2)).padStart(2, '0')}:${String(min || 0).padStart(2, '0')}`
  const base = {
    lead_id:          lead.id,
    reuniao_id:       nova.id as string,
    canal:            'whatsapp',
    descricao:        opts.mensagemConfirmacao || null,
    responsavel_id:   ctx.responsavel.id,
    responsavel_nome: ctx.responsavel.nome,
  }
  const linhas = [
    ...(addDias(opts.data, -1) >= hojeISO()
      ? [{ ...base, titulo: TITULO_CONFIRMAR_D1, due_date: addDias(opts.data, -1) }]
      : []),
    { ...base, titulo: `${PREFIXO_CONFIRMAR_2H} antes · ${duasAntes})`, due_date: opts.data },
  ]
  const { data: tarefas, error: errTarefas } = await supabase.from('crm_tasks').insert(linhas).select()
  if (errTarefas) m.erro = 'Reunião criada, mas as confirmações não: ' + errTarefas.message
  m.novas = (tarefas ?? []) as CrmTask[]

  const patch: Partial<CrmLead> = { status: 'aberto' }
  await moverPara(lead, ctx, ETAPA.reuniaoMarcada, patch)
  if (Object.keys(patch).length > 1) await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  m.lead = patch
  await registrar(lead.id, 'reuniao',
    `Reunião ${opts.anteriorId ? 'remarcada' : 'marcada'} para ${fmtDataBR(opts.data)} às ${opts.hora} (${fraseFormato(opts.formato)})`,
    ctx.autor)
  return m
}

/** Fecha as tarefas pendentes ligadas à reunião (confirmações, reagendar) como canceladas. */
async function fecharTarefasDaReuniao(reuniaoId: string): Promise<Mudancas> {
  const m = vazio()
  const { data, error } = await supabase.from('crm_tasks')
    .update({ concluida: true, resultado: 'cancelado' })
    .eq('reuniao_id', reuniaoId).eq('concluida', false).select('id')
  if (error) { m.erro = error.message; return m }
  for (const r of data ?? []) m.tasks.push({ id: r.id as string, changes: { concluida: true, resultado: 'cancelado' } })
  return m
}

async function mudarStatus(reuniao: CrmReuniao, changes: Partial<CrmReuniao>): Promise<Mudancas> {
  const m = vazio()
  const { error } = await supabase.from('crm_reunioes').update(changes).eq('id', reuniao.id)
  if (error) { m.erro = error.message; return m }
  m.reuniao = { ...reuniao, ...changes }
  return m
}

const quando = (r: CrmReuniao) => {
  const { data, hora } = partesDataHora(r.data_hora)
  return `${fmtDataBR(data)} às ${hora}`
}

/** Realizada: etapa "Reunião realizada" e o resumo / próximos passos. */
export async function realizarReuniao(reuniao: CrmReuniao, lead: CrmLead, ctx: ContextoResultado, resultado: string): Promise<Mudancas> {
  const texto = resultado.trim() || null
  const m = await mudarStatus(reuniao, { status: 'realizada', resultado: texto })
  if (m.erro) return m
  const fechadas = await fecharTarefasDaReuniao(reuniao.id)

  const patch: Partial<CrmLead> = { status: 'aberto', data_ult_contato: new Date().toISOString() }
  await moverPara(lead, ctx, ETAPA.reuniaoRealizada, patch)
  await supabase.from('crm_leads').update(patch).eq('id', lead.id)
  await registrar(lead.id, 'reuniao', `Reunião realizada (${quando(reuniao)})${texto ? `: ${texto}` : ''}`, ctx.autor)
  return juntar(juntar(m, fechadas), { ...vazio(), lead: patch })
}

/** No-show: tarefa de reagendamento para amanhã. */
export async function noShowReuniao(reuniao: CrmReuniao, lead: CrmLead, ctx: ContextoResultado & { responsavel: Responsavel }): Promise<Mudancas> {
  const m = await mudarStatus(reuniao, { status: 'no_show' })
  if (m.erro) return m
  const fechadas = await fecharTarefasDaReuniao(reuniao.id)

  const { data: nova, error } = await supabase.from('crm_tasks').insert({
    lead_id:          lead.id,
    reuniao_id:       reuniao.id,
    titulo:           'Reagendar reunião (não compareceu)',
    canal:            'whatsapp',
    due_date:         addDias(hojeISO(), 1),
    responsavel_id:   ctx.responsavel.id,
    responsavel_nome: ctx.responsavel.nome,
  }).select().single()
  if (error) m.erro = 'No-show salvo, mas a tarefa de reagendar não: ' + error.message
  await registrar(lead.id, 'reuniao', `Não compareceu à reunião de ${quando(reuniao)} — reagendar`, ctx.autor)
  return juntar(juntar(m, fechadas), { ...vazio(), novas: nova ? [nova as CrmTask] : [] })
}

/** Remarcar: a antiga vira "remarcada" (no-show continua no-show) e nasce uma nova ligada a ela. */
export async function remarcarReuniao(
  reuniao: CrmReuniao,
  lead: CrmLead,
  ctx: ContextoResultado & { responsavel: Responsavel },
  opts: NovaReuniao,
): Promise<Mudancas> {
  let m = vazio()
  if (reuniao.status === 'agendada') m = await mudarStatus(reuniao, { status: 'remarcada' })
  if (m.erro) return m
  const fechadas = await fecharTarefasDaReuniao(reuniao.id)
  const nova = await criarReuniao(lead, ctx, { ...opts, anteriorId: reuniao.id })
  return juntar(juntar({ ...m, reuniao: undefined }, fechadas), nova)
}

export async function cancelarReuniao(reuniao: CrmReuniao, lead: CrmLead, ctx: ContextoResultado): Promise<Mudancas> {
  const m = await mudarStatus(reuniao, { status: 'cancelada' })
  if (m.erro) return m
  const fechadas = await fecharTarefasDaReuniao(reuniao.id)
  await registrar(lead.id, 'reuniao', `Reunião de ${quando(reuniao)} cancelada`, ctx.autor)
  return juntar(m, fechadas)
}

/** Marca / desmarca a confirmação. Ao marcar, conclui a tarefa de confirmação pendente correspondente. */
export async function confirmarReuniao(reuniao: CrmReuniao, qual: 'd1' | '2h', valor: boolean): Promise<Mudancas> {
  const campo = qual === 'd1' ? 'confirmada_d1' : 'confirmada_2h'
  const m = await mudarStatus(reuniao, { [campo]: valor })
  if (m.erro || !valor) return m
  const agora = new Date().toISOString()
  const { data } = await supabase.from('crm_tasks')
    .update({ concluida: true, concluida_em: agora, resultado: 'feito' })
    .eq('reuniao_id', reuniao.id).eq('concluida', false)
    .like('titulo', qual === 'd1' ? TITULO_CONFIRMAR_D1 : `${PREFIXO_CONFIRMAR_2H}%`)
    .select('id')
  for (const r of data ?? []) m.tasks.push({ id: r.id as string, changes: { concluida: true, concluida_em: agora, resultado: 'feito' } })
  return m
}

/** Tarefa de confirmação concluída (tela Hoje / painel do lead) → marca a confirmação na reunião. */
export async function aoConcluirTarefaDeReuniao(task: Pick<CrmTask, 'reuniao_id' | 'titulo'>): Promise<void> {
  if (!task.reuniao_id) return
  const campo = task.titulo === TITULO_CONFIRMAR_D1 ? 'confirmada_d1'
    : task.titulo.startsWith(PREFIXO_CONFIRMAR_2H) ? 'confirmada_2h' : null
  if (campo) await supabase.from('crm_reunioes').update({ [campo]: true }).eq('id', task.reuniao_id)
}

/** Reuniões com data_hora em [inicio, fim) — com o lead junto. */
export async function reunioesDoPeriodo(inicioISO: string, fimISO: string): Promise<{ data: ReuniaoComLead[]; erro: string | null }> {
  const { data, error } = await supabase.from('crm_reunioes').select('*, lead:crm_leads(*)')
    .gte('data_hora', inicioISO).lt('data_hora', fimISO).order('data_hora')
  return { data: (data ?? []) as ReuniaoComLead[], erro: error?.message ?? null }
}
