// Edge Function: nexla-buscador-leads
// Busca lugares no Google Places (Text Search, API nova), descarta fechados,
// fora da cidade, descartados e quem já está no CRM, confere o WhatsApp na
// Evolution e grava em crm_buscas / crm_busca_resultados.
//
// Chamada pelo front (supabase.functions.invoke) com o JWT do usuário.
// Só passa quem crm_pode_buscar() libera (admin ou tela 'com-buscador').
// Corpo: { segmento_id, cidade, uf, termos: ["termo | área", ...], min_avaliacoes_a }
//
// Segredos (Supabase › Edge Functions › Secrets), nunca no código:
//   GOOGLE_PLACES_API_KEY, EVOLUTION_URL, EVOLUTION_APIKEY, EVOLUTION_INSTANCE
// A instância da Evolution é usada só para verificar números, nunca para enviar.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  areaDoNome, classeDe, com55, mesmaCidade, numerosComWhatsapp, parseTermo, telefone, variantes,
  type TipoTelefone,
} from './normalizar.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PLACES_URL = 'https://places.googleapis.com/v1/places:searchText'
const FIELD_MASK = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber',
  'places.internationalPhoneNumber', 'places.rating', 'places.userRatingCount', 'places.websiteUri',
  'places.googleMapsUri', 'places.businessStatus', 'nextPageToken',
].join(',')
const MAX_PAGINAS        = 3        // por termo (até 60 lugares)
const CHAMADAS_POR_TERMO = MAX_PAGINAS
const PAUSA_PAGINA_MS    = 2_000    // o nextPageToken demora a valer
const ORCAMENTO_MS       = 100_000  // para de iniciar chamadas ao Google depois disso (limite da Edge Function)
const MAX_TERMOS         = 20
const BLOCO_WHATSAPP     = 50

const pausa = (ms: number) => new Promise(r => setTimeout(r, ms))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

interface Place {
  id: string
  displayName?: { text?: string }
  formattedAddress?: string
  nationalPhoneNumber?: string
  internationalPhoneNumber?: string
  rating?: number
  userRatingCount?: number
  websiteUri?: string
  googleMapsUri?: string
  businessStatus?: string
}

interface Resultado {
  busca_id: string
  place_id: string
  nome: string
  telefone: string | null
  telefone_tipo: TipoTelefone | null
  whatsapp: boolean | null
  area_atuacao: string | null
  classe: 'A' | 'B'
  nota: number | null
  avaliacoes: number
  endereco: string | null
  site: string | null
  maps_url: string | null
  status: 'novo' | 'ja_no_crm'
  lead_id: string | null
}

/** Repete em 429 / 5xx (até 3 tentativas, espera crescente). Cada tentativa conta como chamada. */
async function comRetentativa(fazer: () => Promise<Response>, contar: () => void): Promise<Response> {
  let resp: Response | null = null
  for (let i = 0; i < 3; i++) {
    contar()
    resp = await fazer()
    if (resp.status !== 429 && resp.status < 500) return resp
    await pausa(1_000 * 2 ** i)
  }
  return resp!
}

/** Início do dia de hoje em Rondônia (UTC-4, sem horário de verão), em UTC. */
function inicioDoDiaRO(): string {
  const dia = new Date(Date.now() - 4 * 3_600_000).toISOString().slice(0, 10)
  return `${dia}T04:00:00.000Z`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const inicio = Date.now()

  // ── Quem está chamando ────────────────────────────────────────────────────
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'Não autorizado.' }, 401)
  const url = Deno.env.get('SUPABASE_URL')!
  const usuario = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: { user } } = await usuario.auth.getUser()
  if (!user) return json({ error: 'Sessão inválida. Entre de novo.' }, 401)
  const { data: pode, error: errPode } = await usuario.rpc('crm_pode_buscar')
  if (errPode) return json({ error: 'Configuração pendente: rode a migration 049 no Supabase.' }, 500)
  if (!pode) return json({ error: 'Você não tem acesso ao Buscador de Leads.' }, 403)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // ── Entrada ───────────────────────────────────────────────────────────────
  const body = await req.json().catch(() => ({}))
  const cidade = String(body.cidade ?? '').trim()
  const uf = String(body.uf ?? '').trim().toUpperCase()
  const segmentoId = typeof body.segmento_id === 'string' && body.segmento_id ? body.segmento_id : null
  const minA = Number.isFinite(Number(body.min_avaliacoes_a)) ? Math.max(0, Math.round(Number(body.min_avaliacoes_a))) : 50
  const termos: string[] = Array.isArray(body.termos)
    ? [...new Set((body.termos as unknown[]).map(t => String(t ?? '').trim()).filter(t => parseTermo(t).termo))]
    : []
  if (!cidade || !/^[A-Z]{2}$/.test(uf)) return json({ error: 'Informe a cidade e a UF (ex.: Vilhena / RO).' }, 400)
  if (termos.length === 0) return json({ error: 'Informe pelo menos uma busca.' }, 400)
  if (termos.length > MAX_TERMOS) return json({ error: `No máximo ${MAX_TERMOS} buscas por vez.` }, 400)

  const googleKey = Deno.env.get('GOOGLE_PLACES_API_KEY')
  if (!googleKey) return json({ error: 'A chave do Google (GOOGLE_PLACES_API_KEY) não está configurada nas Secrets da Edge Function.' }, 500)

  // ── Limite de custo do dia ────────────────────────────────────────────────
  const [{ data: cfg }, { data: hoje }] = await Promise.all([
    admin.from('app_settings').select('buscador_limite_diario').eq('id', 1).maybeSingle(),
    admin.from('crm_buscas').select('chamadas_google').gte('iniciado_em', inicioDoDiaRO()),
  ])
  const limite = Number(cfg?.buscador_limite_diario ?? 200)
  const usado = (hoje ?? []).reduce((s: number, b: { chamadas_google: number }) => s + Number(b.chamadas_google || 0), 0)
  const maximo = termos.length * CHAMADAS_POR_TERMO
  if (usado + maximo > limite) {
    return json({
      error: `Limite diário do Google atingido (${limite}). Tente amanhã ou aumente em Configurações.`,
      detalhe: `Esta busca usa até ${maximo} chamadas e hoje já foram usadas ${usado} de ${limite}.`,
      limite, usado,
    }, 429)
  }

  // ── Registro da execução ──────────────────────────────────────────────────
  const { data: busca, error: errBusca } = await admin.from('crm_buscas').insert({
    user_id: user.id, segmento_id: segmentoId, cidade, uf, termos, min_avaliacoes_a: minA, status: 'rodando',
  }).select('id').single()
  if (errBusca || !busca) return json({ error: 'Não foi possível registrar a busca: ' + (errBusca?.message ?? '') }, 500)
  const buscaId = busca.id as string

  let chamadas = 0
  const avisos: string[] = []
  const salvarChamadas = () => admin.from('crm_buscas').update({ chamadas_google: chamadas }).eq('id', buscaId)

  try {
    // Descartados e leads do CRM (paginado: o PostgREST corta em 1000)
    const descartados = new Set<string>()
    for (let de = 0; ; de += 1000) {
      const { data, error } = await admin.from('crm_busca_descartados').select('place_id').order('place_id').range(de, de + 999)
      if (error) throw new Error('lendo descartados: ' + error.message)
      for (const r of data ?? []) descartados.add(r.place_id as string)
      if ((data ?? []).length < 1000) break
    }
    const leadPorPlace = new Map<string, string>()
    const leadPorTelefone = new Map<string, string>()
    for (let de = 0; ; de += 1000) {
      const { data, error } = await admin.from('crm_leads').select('id, telefone, google_place_id').order('id').range(de, de + 999)
      if (error) throw new Error('lendo leads: ' + error.message)
      for (const l of data ?? []) {
        if (l.google_place_id) leadPorPlace.set(l.google_place_id as string, l.id as string)
        for (const v of variantes(com55(l.telefone as string | null))) if (!leadPorTelefone.has(v)) leadPorTelefone.set(v, l.id as string)
      }
      if ((data ?? []).length < 1000) break
    }

    // ── Google Places ───────────────────────────────────────────────────────
    const prazo = inicio + ORCAMENTO_MS
    const achados = new Map<string, Resultado>()
    let foraDaCidade = 0
    let fechados = 0

    for (const linha of termos) {
      if (Date.now() > prazo) { avisos.push(`tempo esgotado antes de "${linha}"`); break }
      const { termo, area } = parseTermo(linha)
      let pageToken: string | undefined
      for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        if (pagina > 0) {
          if (Date.now() + PAUSA_PAGINA_MS > prazo) { avisos.push(`tempo esgotado na página ${pagina + 1} de "${termo}"`); break }
          await pausa(PAUSA_PAGINA_MS)
        }
        const resp = await comRetentativa(() => fetch(PLACES_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': FIELD_MASK },
          body: JSON.stringify({
            textQuery: `${termo} em ${cidade} ${uf}`, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20,
            ...(pageToken ? { pageToken } : {}),
          }),
        }), () => { chamadas++ })

        if (!resp.ok) {
          const erroGoogle = await resp.json().catch(() => null) as { error?: { message?: string; status?: string } } | null
          const msg = erroGoogle?.error?.message ?? `HTTP ${resp.status}`
          // Chave inválida / API desligada / sem cota: não adianta seguir com os outros termos
          if (resp.status === 400 || resp.status === 401 || resp.status === 403) throw new Error(`Google recusou a busca (${resp.status}): ${msg}`)
          avisos.push(`"${termo}" página ${pagina + 1}: ${msg}`)
          break
        }
        const dados = await resp.json() as { places?: Place[]; nextPageToken?: string }

        for (const p of dados.places ?? []) {
          if (!p.id || achados.has(p.id)) continue
          if (p.businessStatus && p.businessStatus !== 'OPERATIONAL') { fechados++; continue }
          if (!mesmaCidade(p.formattedAddress, cidade)) { foraDaCidade++; continue }
          if (descartados.has(p.id)) continue
          const nome = p.displayName?.text?.trim() || 'Sem nome'
          const tel = telefone(p.nationalPhoneNumber, p.internationalPhoneNumber)
          const avaliacoes = Number(p.userRatingCount ?? 0)
          const leadExistente = leadPorPlace.get(p.id)
            ?? (tel.numero ? variantes(tel.numero).map(v => leadPorTelefone.get(v)).find(Boolean) : undefined)
            ?? null
          achados.set(p.id, {
            busca_id: buscaId,
            place_id: p.id,
            nome,
            telefone: tel.numero,
            telefone_tipo: tel.tipo,
            whatsapp: null,
            area_atuacao: areaDoNome(nome, area),
            classe: classeDe(avaliacoes, minA),
            nota: typeof p.rating === 'number' ? Math.round(p.rating * 10) / 10 : null,
            avaliacoes,
            endereco: p.formattedAddress ?? null,
            site: p.websiteUri ?? null,
            maps_url: p.googleMapsUri ?? null,
            status: leadExistente ? 'ja_no_crm' : 'novo',
            lead_id: leadExistente,
          })
        }
        pageToken = dados.nextPageToken
        if (!pageToken) break
      }
      await salvarChamadas()
    }

    // ── WhatsApp (Evolution) — só os novos com celular ou fixo ──────────────
    const evoUrl = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, '')
    const evoKey = Deno.env.get('EVOLUTION_APIKEY')
    const evoInst = Deno.env.get('EVOLUTION_INSTANCE')
    const conferir = [...achados.values()].filter(r => r.status === 'novo' && r.telefone && (r.telefone_tipo === 'celular' || r.telefone_tipo === 'fixo'))
    if (conferir.length && (!evoUrl || !evoKey || !evoInst)) {
      avisos.push('WhatsApp não verificado: Evolution não configurada nas Secrets')
    } else {
      for (let i = 0; i < conferir.length; i += BLOCO_WHATSAPP) {
        const bloco = conferir.slice(i, i + BLOCO_WHATSAPP)
        try {
          const resp = await fetch(`${evoUrl}/chat/whatsappNumbers/${encodeURIComponent(evoInst!)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: evoKey! },
            body: JSON.stringify({ numbers: bloco.map(r => r.telefone) }),
            signal: AbortSignal.timeout(20_000),
          })
          if (!resp.ok) { avisos.push(`WhatsApp não verificado em ${bloco.length} número(s): Evolution respondeu ${resp.status}`); continue }
          const comWhats = numerosComWhatsapp(await resp.json())
          for (const r of bloco) r.whatsapp = variantes(r.telefone!).some(v => comWhats.has(v))
        } catch (e) {
          avisos.push(`WhatsApp não verificado em ${bloco.length} número(s): ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    // ── Gravação ────────────────────────────────────────────────────────────
    const linhas = [...achados.values()]
    for (let i = 0; i < linhas.length; i += 500) {
      const { error } = await admin.from('crm_busca_resultados').insert(linhas.slice(i, i + 500))
      if (error) throw new Error('gravando resultados: ' + error.message)
    }
    const jaNoCrm = linhas.filter(r => r.status === 'ja_no_crm').length
    const comWhatsapp = linhas.filter(r => r.whatsapp === true).length
    if (fechados) avisos.push(`${fechados} fechado(s) ignorado(s)`)
    if (foraDaCidade) avisos.push(`${foraDaCidade} de outras cidades ignorado(s)`)

    await admin.from('crm_buscas').update({
      status: 'ok', terminado_em: new Date().toISOString(), chamadas_google: chamadas,
      encontrados: linhas.length, ja_no_crm: jaNoCrm, com_whatsapp: comWhatsapp, avisos,
    }).eq('id', buscaId)

    return json({
      busca_id: buscaId, encontrados: linhas.length, ja_no_crm: jaNoCrm, novos: linhas.length - jaNoCrm,
      com_whatsapp: comWhatsapp, chamadas_google: chamadas, avisos, duracao_ms: Date.now() - inicio,
    })
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e)
    await admin.from('crm_buscas').update({
      status: 'erro', erro, avisos, chamadas_google: chamadas, terminado_em: new Date().toISOString(),
    }).eq('id', buscaId)
    return json({ error: erro, busca_id: buscaId }, 500)
  }
})
