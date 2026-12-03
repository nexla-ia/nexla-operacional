// Gestor Comercial IA (Fase 4, migration 050).
// O Claude publica briefings e tarefas pelas funções do banco; o front só lê,
// marca como lido e executa as tarefas. Tudo aqui some para quem não está em
// app_settings.gestor_ia_usuarios (o comercial não vê nada).

import { supabase } from '../../lib/supabase'
import type { CrmBriefing, CrmTask } from '../../lib/types'

/**
 * O usuário logado está no gestor IA? false também quando a migration 050
 * ainda não rodou (a função não existe): a tela só esconde o recurso.
 */
export async function souGestorIa(): Promise<boolean> {
  const { data, error } = await supabase.rpc('crm_sou_gestor_ia')
  return !error && data === true
}

/** Briefings mais recentes (diários e semanais), do mais novo para o mais antigo. */
export async function briefingsRecentes(limite = 30): Promise<CrmBriefing[]> {
  const { data } = await supabase.from('crm_briefings').select('*')
    .order('dia', { ascending: false }).order('tipo').limit(limite)
  return (data ?? []) as CrmBriefing[]
}

/** Botão "Li": grava a hora da primeira leitura. */
export async function marcarLido(id: string): Promise<{ lidoEm: string | null; erro: string | null }> {
  const { data, error } = await supabase.rpc('crm_briefing_marcar_lido', { p_id: id })
  return { lidoEm: (data as string | null) ?? null, erro: error?.message ?? null }
}

/** Tarefas do gestor IA com data entre `de` e `ate` (inclusive). */
export async function tarefasDoGestor(de: string, ate: string): Promise<Pick<CrmTask, 'id' | 'due_date' | 'concluida' | 'resultado'>[]> {
  const { data } = await supabase.from('crm_tasks').select('id, due_date, concluida, resultado')
    .eq('origem', 'gestor_ia').gte('due_date', de).lte('due_date', ate).limit(1000)
  return (data ?? []) as Pick<CrmTask, 'id' | 'due_date' | 'concluida' | 'resultado'>[]
}

/** Feitas ÷ criadas de um dia (canceladas não contam como feitas). */
export function feitasDoDia(tarefas: Pick<CrmTask, 'due_date' | 'concluida' | 'resultado'>[], dia: string) {
  const doDia = tarefas.filter(t => t.due_date === dia)
  const feitas = doDia.filter(t => t.concluida && t.resultado !== 'cancelado').length
  return { criadas: doDia.length, feitas, pct: doDia.length ? Math.round((feitas / doDia.length) * 100) : null }
}
