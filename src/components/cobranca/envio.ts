// Envio de cobrança pelo WhatsApp: chama a Edge Function nexla-whatsapp-enviar
// (instância Nexla Tech) e lê o histórico em whatsapp_envios (migration 052).

import { supabase } from '../../lib/supabase'

export const NOME_INSTANCIA = 'Nexla Tech'

export interface WhatsappEnvio {
  id:          string
  criado_em:   string
  enviado_por: string | null
  telefone:    string
  texto:       string
  contexto:    string
  ref_id:      string | null
  mes:         string | null
  variante:    number | null
  instancia:   string | null
  status:      'enviado' | 'erro'
  erro:        string | null
}

export interface RespostaEnvio {
  ok:       boolean
  erro?:    string
  /** Quando já houve envio do mesmo ref_id + mes há menos de 12 h. */
  recente?: string
  envio?:   WhatsappEnvio | null
  aviso?:   string
}

export async function enviarCobranca(body: {
  telefone: string
  texto:    string
  ref_id:   string
  mes:      string
  variante: number
  forcar?:  boolean
}): Promise<RespostaEnvio> {
  const { data, error } = await supabase.functions.invoke('nexla-whatsapp-enviar', {
    body: { ...body, contexto: 'cobranca' },
  })
  if (error) {
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      const corpo = await ctx.json().catch(() => null) as RespostaEnvio | null
      if (corpo?.erro) return { ok: false, erro: corpo.erro }
    }
    const msg = (error as Error).message ?? ''
    return {
      ok: false,
      erro: /not found|404|failed to send/i.test(msg)
        ? 'A função nexla-whatsapp-enviar não está publicada no Supabase.'
        : msg || 'Erro ao enviar.',
    }
  }
  return data as RespostaEnvio
}

/** Envios de cobrança desde o início do mês anterior. null = migration 052 pendente. */
export async function enviosRecentes(desde: string): Promise<WhatsappEnvio[] | null> {
  const { data, error } = await supabase.from('whatsapp_envios').select('*')
    .eq('contexto', 'cobranca').gte('criado_em', desde)
    .order('criado_em', { ascending: false }).limit(1000)
  if (error) return null
  return (data ?? []) as WhatsappEnvio[]
}

/** "cobrado hoje às 10:32" / "cobrado ontem às 09:10" / "cobrado em 03/12 às 15:40" */
export function rotuloCobrado(iso: string, agora = new Date()): string {
  const d = new Date(iso)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((dia(agora) - dia(d)) / 86_400_000)
  if (diff === 0) return `cobrado hoje às ${hora}`
  if (diff === 1) return `cobrado ontem às ${hora}`
  return `cobrado em ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${hora}`
}
