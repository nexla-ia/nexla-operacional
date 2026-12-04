// Edge Function: nexla-whatsapp-enviar
// Envia UMA mensagem de WhatsApp pela instância Nexla Tech da Evolution API,
// a partir de um clique (com confirmação) na tela Cobranças. Sem envio em
// massa e sem envio automático: cada chamada manda para um único número.
//
// Chamada pelo front (supabase.functions.invoke) com o JWT do usuário.
// Só admin da Nexla (nexla_is_admin), como as telas do Financeiro.
// Corpo: { telefone, texto, contexto: 'cobranca', ref_id, mes, variante, forcar? }
// Resposta: { ok: true, envio } | { ok: false, erro, recente? }
//
// Segredos (Supabase › Edge Functions › Secrets), nunca no código:
//   EVOLUTION_URL, EVOLUTION_APIKEY e
//   EVOLUTION_INSTANCE_COBRANCA = nome da instância Nexla Tech.
// Sem EVOLUTION_INSTANCE_COBRANCA, usa EVOLUTION_INSTANCE só se o nome dela for
// "Nexla Tech" (a instância do Buscador não pode virar remetente por engano).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const JANELA_MS = 12 * 60 * 60 * 1000
const MAX_TEXTO = 4000

/** Só dígitos; 10 ou 11 dígitos (DDD + número) ganham o 55. */
function normalizarTelefone(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  return d.length >= 12 && d.length <= 13 ? d : null
}

function instanciaCobranca(): string | null {
  const propria = Deno.env.get('EVOLUTION_INSTANCE_COBRANCA')?.trim()
  if (propria) return propria
  const geral = Deno.env.get('EVOLUTION_INSTANCE')?.trim()
  return geral && /nexla[\s_-]*tech/i.test(geral) ? geral : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ok: false, erro: 'Use POST.' }, 405)

  // ── Quem está chamando ────────────────────────────────────────────────────
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ ok: false, erro: 'Não autorizado.' }, 401)
  const url = Deno.env.get('SUPABASE_URL')!
  const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user } } = await usuario.auth.getUser()
  if (!user) return json({ ok: false, erro: 'Sessão inválida. Entre de novo.' }, 401)
  const { data: ehAdmin } = await usuario.rpc('nexla_is_admin')
  if (!ehAdmin) return json({ ok: false, erro: 'Só administradores podem enviar cobranças pelo WhatsApp.' }, 403)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // ── Entrada ───────────────────────────────────────────────────────────────
  const body = await req.json().catch(() => ({}))
  const telefone = normalizarTelefone(body.telefone)
  const texto = String(body.texto ?? '').trim()
  const contexto = String(body.contexto ?? '')
  const refId = body.ref_id ? String(body.ref_id).slice(0, 100) : null
  const mes = /^\d{4}-\d{2}$/.test(String(body.mes ?? '')) ? String(body.mes) : null
  const variante = Number.isInteger(body.variante) ? Number(body.variante) : null
  const forcar = body.forcar === true

  if (contexto !== 'cobranca') return json({ ok: false, erro: 'Contexto inválido.' }, 400)
  if (!telefone) return json({ ok: false, erro: 'Telefone inválido: use DDD + número (ex.: 69 99999-1234).' }, 400)
  if (!texto) return json({ ok: false, erro: 'A mensagem está vazia.' }, 400)
  if (texto.length > MAX_TEXTO) return json({ ok: false, erro: `Mensagem longa demais (máx. ${MAX_TEXTO} caracteres).` }, 400)

  // ── Limite: o mesmo ref_id + mes não recebe outro envio em menos de 12 h ──
  if (refId && mes && !forcar) {
    const { data: recente, error: errRecente } = await admin.from('whatsapp_envios')
      .select('criado_em').eq('contexto', contexto).eq('ref_id', refId).eq('mes', mes).eq('status', 'enviado')
      .gte('criado_em', new Date(Date.now() - JANELA_MS).toISOString())
      .order('criado_em', { ascending: false }).limit(1).maybeSingle()
    if (errRecente) return json({ ok: false, erro: 'Configuração pendente: rode a migration 052 no Supabase.' }, 500)
    if (recente) return json({ ok: false, recente: recente.criado_em, erro: 'Esta cobrança já foi enviada há menos de 12 horas.' })
  }

  // ── Evolution ─────────────────────────────────────────────────────────────
  const evoUrl = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, '')
  const evoKey = Deno.env.get('EVOLUTION_APIKEY')
  const instancia = instanciaCobranca()
  if (!evoUrl || !evoKey) return json({ ok: false, erro: 'Evolution não configurada nas Secrets (EVOLUTION_URL / EVOLUTION_APIKEY).' }, 500)
  if (!instancia) {
    return json({ ok: false, erro: 'Defina a Secret EVOLUTION_INSTANCE_COBRANCA com o nome da instância Nexla Tech.' }, 500)
  }

  let erro: string | null = null
  try {
    const resp = await fetch(`${evoUrl}/message/sendText/${encodeURIComponent(instancia)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: evoKey },
      body: JSON.stringify({ number: telefone, text: texto, delay: 1500 }),
      signal: AbortSignal.timeout(25_000),
    })
    if (!resp.ok) {
      const corpo = await resp.text().catch(() => '')
      erro = traduzirErroEvolution(resp.status, corpo)
    }
  } catch (e) {
    erro = e instanceof Error && e.name === 'TimeoutError'
      ? 'A Evolution demorou demais para responder. Confira no WhatsApp se a mensagem saiu antes de tentar de novo.'
      : `Falha ao falar com a Evolution: ${e instanceof Error ? e.message : String(e)}`
  }

  // ── Registro (sucesso ou erro) ────────────────────────────────────────────
  const { data: envio, error: errGravar } = await admin.from('whatsapp_envios').insert({
    enviado_por: user.id, telefone, texto, contexto, ref_id: refId, mes, variante,
    instancia, status: erro ? 'erro' : 'enviado', erro,
  }).select().single()

  if (erro) return json({ ok: false, erro })
  if (errGravar) return json({ ok: true, envio: null, aviso: 'Mensagem enviada, mas não consegui registrar o envio: ' + errGravar.message })
  return json({ ok: true, envio })
})

function traduzirErroEvolution(status: number, corpo: string): string {
  const c = corpo.toLowerCase()
  if (c.includes('exists') && c.includes('false')) return 'Este número não tem WhatsApp.'
  if (status === 401 || status === 403) return 'A Evolution recusou a chave (EVOLUTION_APIKEY).'
  if (status === 404) return 'Instância não encontrada na Evolution. Confira EVOLUTION_INSTANCE_COBRANCA.'
  if (c.includes('connection closed') || c.includes('not connected') || c.includes('close')) {
    return 'A instância Nexla Tech está desconectada. Reconecte o WhatsApp na Evolution.'
  }
  return `A Evolution respondeu ${status}${corpo ? `: ${corpo.slice(0, 200)}` : ''}`
}
