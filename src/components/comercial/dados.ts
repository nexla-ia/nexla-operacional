// Acesso a dados do módulo Comercial. Supabase direto, sem estado global —
// cada tela carrega o que precisa com estas funções.

import { supabase } from '../../lib/supabase'
import type {
  CrmProfile, CrmFunnel, CrmStage, CrmLead, CrmLote, CrmLoteStatus, CrmCadenceStep, CrmTask,
  CrmDesempenhoLinha, CrmMetaSemana,
} from '../../lib/types'
import { addDias, hojeISO } from '../crm/constants'
import { FUNIL_PROSPECCAO, ETAPAS_PROSPECCAO, CLASSE_PADRAO, DIAS_SEMANA, ETAPA } from './constants'

type Resposta = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

/** Busca todas as linhas, de 1000 em 1000 (o Supabase corta em 1000 por padrão).
    A consulta precisa ter ordem estável — inclua `.order('id')` no fim. */
export async function buscarTodos<T>(montar: (de: number, ate: number) => Resposta, pagina = 1000): Promise<{ data: T[]; error: string | null }> {
  const todas: T[] = []
  for (let de = 0; ; de += pagina) {
    const { data, error } = await montar(de, de + pagina - 1)
    if (error) return { data: todas, error: error.message }
    const lote = (data ?? []) as T[]
    todas.push(...lote)
    if (lote.length < pagina) break
  }
  return { data: todas, error: null }
}

export interface Eu {
  id:           string
  nome:         string
  primeiroNome: string
}

export async function carregarEu(): Promise<{ me: Eu | null; profiles: CrmProfile[] }> {
  const [{ data: auth }, { data: pf }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('nexla_profiles').select('id, full_name, role'),
  ])
  const profiles = (pf ?? []) as CrmProfile[]
  const u = auth.user
  if (!u) return { me: null, profiles }
  const nome = profiles.find(p => p.id === u.id)?.full_name?.trim() || u.email || 'Usuário'
  return { me: { id: u.id, nome, primeiroNome: nome.split(/[\s@]+/)[0] }, profiles }
}

/** As migrations do Comercial já rodaram? (044 segmentos, 045 lotes, 046 mensagens) */
export async function comercialDisponivel(): Promise<{ segmentos: boolean; lotes: boolean; templates: boolean }> {
  const [s, l, t] = await Promise.all([
    supabase.from('crm_segments').select('id').limit(1),
    supabase.from('crm_lotes').select('id').limit(1),
    supabase.from('crm_templates').select('id').limit(1),
  ])
  return { segmentos: !s.error, lotes: !l.error, templates: !t.error }
}

/** Funil Prospecção com as etapas da operação em lote — cria o que faltar. */
export async function garantirFunilProspeccao(): Promise<{ funil: CrmFunnel; stages: CrmStage[] } | null> {
  const { data: fns } = await supabase.from('crm_funnels').select('*').eq('nome', FUNIL_PROSPECCAO).order('posicao').limit(1)
  let funil = (fns ?? [])[0] as CrmFunnel | undefined
  if (!funil) {
    const { count } = await supabase.from('crm_funnels').select('id', { count: 'exact', head: true })
    const { data: nf, error } = await supabase.from('crm_funnels')
      .insert({ nome: FUNIL_PROSPECCAO, posicao: count ?? 0 }).select().single()
    if (error || !nf) return null
    funil = nf as CrmFunnel
  }
  const { data: st } = await supabase.from('crm_stages').select('*').eq('funil_id', funil.id).order('posicao')
  let stages = (st ?? []) as CrmStage[]
  const faltam = ETAPAS_PROSPECCAO.filter(e => !stages.some(s => s.nome === e.nome))
  if (faltam.length) {
    const { data: ns } = await supabase.from('crm_stages')
      .insert(faltam.map(e => ({ ...e, funil_id: funil!.id }))).select()
    stages = [...stages, ...((ns ?? []) as CrmStage[])].sort((a, b) => a.posicao - b.posicao)
  }
  return { funil, stages }
}

/** 'preparando' antes do disparo, 'em_cadencia' a partir dele; 'encerrado' vem do banco. */
export function statusLote(lote: Pick<CrmLote, 'status' | 'data_disparo'>, hoje = hojeISO()): CrmLoteStatus {
  if (lote.status === 'encerrado') return 'encerrado'
  return lote.data_disparo > hoje ? 'preparando' : 'em_cadencia'
}

export const STATUS_LOTE: Record<CrmLoteStatus, { label: string; chip: string }> = {
  preparando:  { label: 'Preparando',   chip: 'bg-sky-500/15 text-sky-300 ring-sky-500/25' },
  em_cadencia: { label: 'Em cadência',  chip: 'bg-indigo-500/15 text-indigo-300 ring-indigo-500/25' },
  encerrado:   { label: 'Encerrado',    chip: 'bg-slate-500/15 text-slate-300 ring-slate-500/25' },
}

/** Próxima terça (se hoje é terça, a da semana que vem — o D-1 é na segunda). */
export function proximaTerca(base = hojeISO()): string {
  const d = new Date(`${base}T00:00:00`)
  const faltam = (2 - d.getDay() + 7) % 7 || 7
  return addDias(base, faltam)
}

export function diaSemana(iso: string): string {
  return DIAS_SEMANA[new Date(`${iso.slice(0, 10)}T00:00:00`).getDay()]
}

/** Passo vale para a classe do lead? Sem classe = B. */
export function passoValeParaClasse(passo: Pick<CrmCadenceStep, 'somente_classes'>, classe?: string | null): boolean {
  const so = passo.somente_classes
  return !so || so.length === 0 || so.includes((classe || CLASSE_PADRAO) as 'A' | 'B' | 'C')
}

/** Linhas de crm_tasks de um lote: data_disparo + dia_offset, respeitando a classe. */
export function montarTarefasLote(
  lote: Pick<CrmLote, 'id' | 'data_disparo' | 'cadence_id'>,
  leads: CrmLead[],
  passos: CrmCadenceStep[],
  resp: { id: string | null; nome: string | null },
) {
  return leads.flatMap(lead => passos
    .filter(p => passoValeParaClasse(p, lead.classe))
    .map(p => ({
      lead_id:          lead.id,
      lote_id:          lote.id,
      titulo:           p.titulo,
      descricao:        p.descricao,
      canal:            p.canal,
      due_date:         addDias(lote.data_disparo, p.dia_offset),
      cadence_id:       lote.cadence_id,
      step_id:          p.id,
      dia_offset:       p.dia_offset,
      responsavel_id:   resp.id,
      responsavel_nome: resp.nome,
    })))
}

function emPedacos<T>(itens: T[], tamanho: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) out.push(itens.slice(i, i + tamanho))
  return out
}

/** Tira os leads da cadência: os toques pendentes da régua viram 'cancelado'
    (fechados, mas não contam como feitos). */
export async function cancelarToquesPendentes(leadIds: string[]): Promise<string | null> {
  for (const ids of emPedacos(leadIds, 100)) {
    const { error } = await supabase.from('crm_tasks')
      .update({ concluida: true, resultado: 'cancelado' })
      .in('lead_id', ids).eq('concluida', false).not('cadence_id', 'is', null)
    if (error) return error.message
  }
  return null
}

/** Onde a régua começa para quem entra num lote já criado: no D0 do lote, ou, se ele já passou,
    o mais cedo possível sem gerar toque atrasado (o primeiro toque cai hoje). */
export function inicioParaNovos(lote: Pick<CrmLote, 'data_disparo'>, passos: Pick<CrmCadenceStep, 'dia_offset'>[], hoje = hojeISO()): string {
  const menor = Math.min(0, ...passos.map(p => p.dia_offset))
  const semAtraso = addDias(hoje, -menor)
  return lote.data_disparo >= semAtraso ? lote.data_disparo : semAtraso
}

/** Coloca leads num lote: tira de réguas antigas, move para "Na cadência" do funil Prospecção,
    gera os toques (a partir de `inicio`, padrão o D0 do lote) e registra no histórico. */
export async function colocarNoLote(opts: {
  lote:     Pick<CrmLote, 'id' | 'data_disparo' | 'cadence_id' | 'segmento_id'>
  leads:    CrmLead[]
  passos:   CrmCadenceStep[]
  prosp:    { funil: CrmFunnel; stages: CrmStage[] }
  resp:     { id: string | null; nome: string | null }
  autor:    string | null
  historico: string
  inicio?:  string
}): Promise<{ erro: string | null; tarefas: CrmTask[] }> {
  const { lote, leads, passos, prosp, resp, autor, historico } = opts
  const ids = leads.map(l => l.id)
  const naCadencia = prosp.stages.find(s => s.nome === ETAPA.naCadencia) ?? prosp.stages[0]

  // Quem estava numa régua do CRM sai dela antes de entrar no lote
  const erroCancel = await cancelarToquesPendentes(ids)
  if (erroCancel) return { erro: 'falhou ao limpar réguas antigas: ' + erroCancel, tarefas: [] }

  const agora = new Date().toISOString()
  for (const pedaco of emPedacos(ids, 100)) {
    const { error } = await supabase.from('crm_leads').update({
      lote_id: lote.id, funil_id: prosp.funil.id, stage_id: naCadencia?.id ?? null,
      data_entrada_etapa: agora, status: 'aberto', retomar_em: null,
      responsavel_id: resp.id, responsavel_nome: resp.nome,
    }).in('id', pedaco)
    if (error) return { erro: 'falhou ao mover os leads: ' + error.message, tarefas: [] }
    if (lote.segmento_id) {
      await supabase.from('crm_leads').update({ segmento_id: lote.segmento_id }).in('id', pedaco).is('segmento_id', null)
    }
  }

  // Todos os toques de uma vez: início + dia_offset, respeitando a classe
  const linhas = montarTarefasLote({ ...lote, data_disparo: opts.inicio ?? lote.data_disparo }, leads, passos, resp)
  const tarefas: CrmTask[] = []
  for (const pedaco of emPedacos(linhas, 1000)) {
    const { data, error } = await supabase.from('crm_tasks').insert(pedaco).select()
    if (error) return { erro: 'falhou ao gerar os toques: ' + error.message, tarefas }
    tarefas.push(...((data ?? []) as CrmTask[]))
  }

  for (const pedaco of emPedacos(ids, 200)) {
    await supabase.from('crm_interactions').insert(pedaco.map(id => ({
      lead_id: id, tipo: 'tarefa', conteudo: historico, autor_nome: autor,
    })))
  }
  return { erro: null, tarefas }
}

/** Tira os leads do lote: cancela os toques pendentes da régua e deixa o lead na base (lote_id nulo). */
export async function tirarDoLote(leadIds: string[], loteNome: string, autor: string | null): Promise<string | null> {
  const erro = await cancelarToquesPendentes(leadIds)
  if (erro) return erro
  for (const ids of emPedacos(leadIds, 100)) {
    const { error } = await supabase.from('crm_leads').update({ lote_id: null }).in('id', ids)
    if (error) return error.message
    await supabase.from('crm_interactions').insert(ids.map(id => ({
      lead_id: id, tipo: 'nota', conteudo: `Tirado do lote ${loteNome} — toques pendentes cancelados`, autor_nome: autor,
    })))
  }
  return null
}

/** Troca a classe dos leads. Não cria nem apaga toques: vale para os próximos lotes. */
export async function mudarClasse(leadIds: string[], classe: 'A' | 'B' | 'C'): Promise<string | null> {
  for (const ids of emPedacos(leadIds, 100)) {
    const { error } = await supabase.from('crm_leads').update({ classe }).in('id', ids)
    if (error) return error.message
  }
  return null
}

/** Acrescenta a etiqueta em cada lead que ainda não a tem. Devolve as novas listas de tags. */
export async function adicionarEtiqueta(leads: Pick<CrmLead, 'id' | 'tags'>[], etiqueta: string): Promise<{ tags: Map<string, string[]>; erro: string | null }> {
  const tags = new Map<string, string[]>()
  const faltam = leads.filter(l => !(l.tags ?? []).includes(etiqueta))
  for (const grupo of emPedacos(faltam, 20)) {
    const res = await Promise.all(grupo.map(l => {
      const novas = [...(l.tags ?? []), etiqueta]
      tags.set(l.id, novas)
      return supabase.from('crm_leads').update({ tags: novas }).eq('id', l.id)
    }))
    const falha = res.find(r => r.error)
    if (falha?.error) return { tags, erro: falha.error.message }
  }
  return { tags, erro: null }
}

/** Busca as tarefas de um conjunto de leads (em pedaços, para não estourar a URL). */
export async function tarefasDosLeads(leadIds: string[]): Promise<CrmTask[]> {
  const out: CrmTask[] = []
  for (const ids of emPedacos(leadIds, 100)) {
    const { data } = await supabase.from('crm_tasks').select('*').in('lead_id', ids)
    out.push(...((data ?? []) as CrmTask[]))
  }
  return out
}

/** Lote sem nenhum toque pendente, depois do disparo, vira 'encerrado'. */
export async function encerrarLotesConcluidos(lotes: CrmLote[], tarefas: Pick<CrmTask, 'lote_id' | 'concluida'>[]): Promise<string[]> {
  const hoje = hojeISO()
  const encerrar = lotes.filter(l => {
    if (l.status === 'encerrado' || l.data_disparo > hoje) return false
    const doLote = tarefas.filter(t => t.lote_id === l.id)
    return doLote.length > 0 && doLote.every(t => t.concluida)
  }).map(l => l.id)
  if (encerrar.length) await supabase.from('crm_lotes').update({ status: 'encerrado' }).in('id', encerrar)
  return encerrar
}

// ── Painel com gráficos (só leitura) ─────────────────────────────────────────

/** Início do dia local em ISO, para filtrar timestamps (concluida_em). */
const inicioDoDiaISO = (dia: string) => new Date(`${dia}T00:00:00`).toISOString()

/** crm_desempenho de cada um dos 7 dias da semana (fim exclusivo: dia + 1). */
export async function desempenhoPorDia(semana: string): Promise<{ dias: CrmDesempenhoLinha[][]; error: string | null }> {
  const res = await Promise.all(Array.from({ length: 7 }, (_, i) => {
    const dia = addDias(semana, i)
    return supabase.rpc('crm_desempenho', { p_inicio: dia, p_fim: addDias(dia, 1), p_por: 'responsavel' })
  }))
  const erro = res.find(r => r.error)?.error
  return { dias: res.map(r => (r.data ?? []) as CrmDesempenhoLinha[]), error: erro?.message ?? null }
}

/** crm_desempenho de várias semanas (segunda a domingo) e as metas dessas semanas. */
export async function desempenhoPorSemana(semanas: string[]): Promise<{ linhas: CrmDesempenhoLinha[][]; metas: CrmMetaSemana[]; error: string | null }> {
  const [res, mt] = await Promise.all([
    Promise.all(semanas.map(s => supabase.rpc('crm_desempenho', { p_inicio: s, p_fim: addDias(s, 7), p_por: 'responsavel' }))),
    supabase.from('crm_metas_semana').select('*').in('semana_inicio', semanas),
  ])
  const erro = res.find(r => r.error)?.error ?? mt.error
  return {
    linhas: res.map(r => (r.data ?? []) as CrmDesempenhoLinha[]),
    metas: (mt.data ?? []) as CrmMetaSemana[],
    error: erro?.message ?? null,
  }
}

export type TarefaResumo = Pick<CrmTask, 'id' | 'due_date' | 'concluida' | 'concluida_em' | 'resultado' | 'canal' | 'responsavel_id'>

/** Tarefas da semana: as previstas (due_date na semana) e as feitas (concluídas na semana). */
export async function tarefasDaSemana(semana: string): Promise<{ previstas: TarefaResumo[]; feitas: TarefaResumo[]; error: string | null }> {
  const campos = 'id, due_date, concluida, concluida_em, resultado, canal, responsavel_id'
  const [pr, ft] = await Promise.all([
    buscarTodos<TarefaResumo>((de, ate) => supabase.from('crm_tasks').select(campos)
      .gte('due_date', semana).lte('due_date', addDias(semana, 6)).order('id').range(de, ate)),
    buscarTodos<TarefaResumo>((de, ate) => supabase.from('crm_tasks').select(campos)
      .eq('concluida', true).gte('concluida_em', inicioDoDiaISO(semana)).lt('concluida_em', inicioDoDiaISO(addDias(semana, 7)))
      .order('id').range(de, ate)),
  ])
  return { previstas: pr.data, feitas: ft.data, error: pr.error ?? ft.error }
}

/** Lotes ainda não encerrados, com os leads e as tarefas deles e o nome da régua. */
export async function lotesAtivos(): Promise<{
  lotes: CrmLote[]; reguas: Map<string, string>; leads: CrmLead[]; tarefas: CrmTask[]; error: string | null
}> {
  const [lt, cd] = await Promise.all([
    supabase.from('crm_lotes').select('*').order('data_disparo'),
    supabase.from('crm_cadences').select('id, nome'),
  ])
  if (lt.error) return { lotes: [], reguas: new Map(), leads: [], tarefas: [], error: lt.error.message }
  const lotes = ((lt.data ?? []) as CrmLote[]).filter(l => statusLote(l) !== 'encerrado')
  const reguas = new Map(((cd.data ?? []) as { id: string; nome: string }[]).map(c => [c.id, c.nome]))
  if (lotes.length === 0) return { lotes, reguas, leads: [], tarefas: [], error: null }
  const ids = lotes.map(l => l.id)
  const [ld, tk] = await Promise.all([
    buscarTodos<CrmLead>((de, ate) => supabase.from('crm_leads').select('*').in('lote_id', ids).order('id').range(de, ate)),
    buscarTodos<CrmTask>((de, ate) => supabase.from('crm_tasks').select('*').in('lote_id', ids).order('id').range(de, ate)),
  ])
  return { lotes, reguas, leads: ld.data, tarefas: tk.data, error: ld.error ?? tk.error }
}
