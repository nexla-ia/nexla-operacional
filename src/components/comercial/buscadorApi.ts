// Buscador de Leads (Fase 5): chamadas da Edge Function e das funções SQL.
// O Google e a Evolution só são chamados pela Edge Function — nenhuma chave no front.

import { supabase } from '../../lib/supabase'
import type { CrmBusca, CrmBuscaResultado, CrmClasse } from '../../lib/types'
import { buscarTodos } from './dados'

/** Cada busca (termo) usa até 3 chamadas ao Google (3 páginas de 20). */
export const CHAMADAS_POR_TERMO = 3
export const MAX_TERMOS = 20

/** Textarea → buscas: uma por linha, sem vazias nem repetidas. */
export function linhasDeBusca(texto: string): string[] {
  return [...new Set(texto.split('\n').map(l => l.trim()).filter(l => l.split('|')[0].trim()))]
}

export async function buscadorDisponivel(): Promise<boolean> {
  const { error } = await supabase.from('crm_buscas').select('id').limit(1)
  return !error
}

export async function podeBuscar(): Promise<boolean> {
  const { data, error } = await supabase.rpc('crm_pode_buscar')
  return !error && data === true
}

export async function usoHoje(): Promise<{ limite: number; usado: number } | null> {
  const { data, error } = await supabase.rpc('crm_buscador_uso_hoje')
  if (error || !data) return null
  return { limite: Number(data.limite ?? 200), usado: Number(data.usado ?? 0) }
}

export interface RespostaBusca {
  busca_id:       string
  encontrados:    number
  ja_no_crm:      number
  novos:          number
  com_whatsapp:   number
  chamadas_google: number
  avisos:         string[]
}

/** Erro da Edge Function: a mensagem vem no corpo JSON da resposta. */
async function mensagemDeErro(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response })?.context
  if (ctx && typeof ctx.json === 'function') {
    const corpo = await ctx.json().catch(() => null) as { error?: string; detalhe?: string } | null
    if (corpo?.error) return corpo.detalhe ? `${corpo.error} ${corpo.detalhe}` : corpo.error
  }
  return (error as Error)?.message ?? 'Erro desconhecido na busca.'
}

export async function buscar(body: {
  segmento_id: string | null
  cidade: string
  uf: string
  termos: string[]
  min_avaliacoes_a: number
}): Promise<{ data: RespostaBusca | null; erro: string | null }> {
  const { data, error } = await supabase.functions.invoke('nexla-buscador-leads', { body })
  if (error) return { data: null, erro: await mensagemDeErro(error) }
  return { data: data as RespostaBusca, erro: null }
}

export async function resultadosDaBusca(buscaId: string): Promise<{ data: CrmBuscaResultado[]; erro: string | null }> {
  const r = await buscarTodos<CrmBuscaResultado>((de, ate) => supabase.from('crm_busca_resultados').select('*')
    .eq('busca_id', buscaId).order('id').range(de, ate))
  return { data: r.data, erro: r.error }
}

export async function historico(): Promise<CrmBusca[]> {
  const { data } = await supabase.from('crm_buscas').select('*').order('iniciado_em', { ascending: false }).limit(50)
  return (data ?? []) as CrmBusca[]
}

export async function adicionarABase(ids: string[], responsavelId: string | null):
  Promise<{ criados: number; existentes: number; leadIds: string[]; erro: string | null }> {
  const { data, error } = await supabase.rpc('crm_busca_adicionar', { p_resultado_ids: ids, p_responsavel: responsavelId })
  if (error) return { criados: 0, existentes: 0, leadIds: [], erro: error.message }
  return { criados: Number(data?.criados ?? 0), existentes: Number(data?.existentes ?? 0), leadIds: (data?.lead_ids ?? []) as string[], erro: null }
}

export async function descartar(ids: string[], motivo: string | null): Promise<string | null> {
  const { error } = await supabase.rpc('crm_busca_descartar', { p_resultado_ids: ids, p_motivo: motivo })
  return error?.message ?? null
}

export async function mudarClasse(ids: string[], classe: CrmClasse): Promise<string | null> {
  const { error } = await supabase.rpc('crm_busca_mudar_classe', { p_resultado_ids: ids, p_classe: classe })
  return error?.message ?? null
}

/** Ordem padrão: WhatsApp primeiro (✓, ?, ✗), depois mais avaliações. */
export function ordenarResultados(lista: CrmBuscaResultado[]): CrmBuscaResultado[] {
  const peso = (w: boolean | null) => (w === true ? 0 : w === null ? 1 : 2)
  return [...lista].sort((a, b) => peso(a.whatsapp) - peso(b.whatsapp) || b.avaliacoes - a.avaliacoes || a.nome.localeCompare(b.nome))
}
