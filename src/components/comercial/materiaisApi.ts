// Materiais do segmento (migration 051): tipos, envio do arquivo, links
// assinados e a variável {{material:chave}} das mensagens.
// O bucket é privado: o link só existe na hora de abrir ou copiar, nunca é
// guardado no template nem no banco.

import { useEffect, useState } from 'react'
import { supabase, supabaseUrl, supabaseAnonKey } from '../../lib/supabase'
import type { CrmMaterialTipo, CrmSegmentMaterial } from '../../lib/types'
import { normalizarTexto } from '../crm/planilha'
import { chavesDeMaterial } from './templates'

export const BUCKET_MATERIAIS = 'comercial-materiais'
export const LIMITE_BYTES = 50 * 1024 * 1024

/** Validade do link de envio (dias). */
export const VALIDADES = [7, 30, 90] as const
export const VALIDADE_PADRAO = 30
const DIA = 86_400

/** Extensões aceitas → tipo do material e mime (o bucket também confere o mime). */
const EXTENSOES: Record<string, { tipo: CrmMaterialTipo; mime: string }> = {
  pdf:  { tipo: 'pdf',          mime: 'application/pdf' },
  pptx: { tipo: 'apresentacao', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  docx: { tipo: 'outro',        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { tipo: 'planilha',     mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  png:  { tipo: 'imagem',       mime: 'image/png' },
  jpg:  { tipo: 'imagem',       mime: 'image/jpeg' },
  jpeg: { tipo: 'imagem',       mime: 'image/jpeg' },
  webp: { tipo: 'imagem',       mime: 'image/webp' },
  mp4:  { tipo: 'video',        mime: 'video/mp4' },
}
export const ACCEPT = Object.keys(EXTENSOES).map(e => `.${e}`).join(',')

export const TIPOS_MATERIAL: { key: CrmMaterialTipo; label: string }[] = [
  { key: 'pdf',          label: 'PDF' },
  { key: 'apresentacao', label: 'Apresentação' },
  { key: 'video',        label: 'Vídeo' },
  { key: 'imagem',       label: 'Imagem' },
  { key: 'planilha',     label: 'Planilha' },
  { key: 'link',         label: 'Link' },
  { key: 'outro',        label: 'Outro' },
]

export function extensao(nome: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(nome.trim())
  return m ? m[1].toLowerCase() : ''
}

/** Confere o arquivo antes de subir. Devolve a mensagem de erro ou null. */
export function validarArquivo(f: File): string | null {
  const ext = extensao(f.name)
  if (!EXTENSOES[ext]) return `Tipo não aceito (.${ext || '?'}). Use PDF, PPTX, DOCX, XLSX, PNG, JPG, WEBP ou MP4.`
  if (f.size > LIMITE_BYTES) return `Arquivo grande demais (${fmtTamanho(f.size)}). O limite é 50 MB.`
  return null
}

export function tipoDoArquivo(nome: string): CrmMaterialTipo {
  return EXTENSOES[extensao(nome)]?.tipo ?? 'outro'
}

/** "Apresentacao_Reuniao-v2.pdf" → "Apresentacao Reuniao v2" */
export function tituloDoArquivo(nome: string): string {
  return nome.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

const PALAVRAS_VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os', 'para', 'com', 'em', 'no', 'na'])

/** "Apresentação de reunião" → "apresentacao_reuniao" */
export function sugerirChave(titulo: string): string {
  return normalizarTexto(titulo)
    .replace(/\(.*?\)/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter(p => p && !PALAVRAS_VAZIAS.has(p))
    .join('_')
    .slice(0, 40)
    .replace(/_+$/, '')
}

export function chaveValida(chave: string): boolean {
  return /^[a-z0-9_]+$/.test(chave)
}

export function fmtTamanho(bytes: number | null | undefined): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} MB`
}

/** Erros do banco e do storage em português. */
export function traduzirErro(msg: string): string {
  const m = msg.toLowerCase()
  if (m.includes('row-level security') || m.includes('unauthorized') || m.includes('403') || m.includes('permission')) {
    return 'Sem permissão: só admin sobe, edita e arquiva materiais.'
  }
  if (m.includes('payload too large') || m.includes('exceeded the maximum') || m.includes('413')) return 'Arquivo grande demais: o limite é 50 MB.'
  if (m.includes('mime type') || m.includes('invalid_mime')) return 'Tipo de arquivo não aceito.'
  if (m.includes('crm_segment_materials_chave_uk') || m.includes('duplicate key')) return 'Já existe um material ativo com essa chave neste segmento.'
  if (m.includes('chave') && m.includes('check')) return 'Chave inválida: use só letras minúsculas, números e _.'
  if (m.includes('bucket not found')) return 'O bucket comercial-materiais não existe. Rode a migration 051 (ou o passo manual do README).'
  return msg
}

// ── Disponibilidade (antes da migration a tela não quebra) ───────────────────

let disponivel: Promise<boolean> | null = null
export function materiaisDisponivel(): Promise<boolean> {
  disponivel ??= Promise.resolve(supabase.from('crm_segment_materials').select('id').limit(1))
    .then(({ error }) => !error, () => false)
  return disponivel
}

// ── Lista por segmento (cache curto, para a Sequência não consultar a cada lead) ─

const cacheLista = new Map<string, { em: number; lista: Promise<CrmSegmentMaterial[]> }>()
const CACHE_LISTA_MS = 60_000

export function materiaisAtivos(segmentoId: string, forcar = false): Promise<CrmSegmentMaterial[]> {
  const c = cacheLista.get(segmentoId)
  if (c && !forcar && Date.now() - c.em < CACHE_LISTA_MS) return c.lista
  const lista = materiaisDisponivel().then(async ok => {
    if (!ok) return []
    const { data, error } = await supabase.from('crm_segment_materials').select('*')
      .eq('segmento_id', segmentoId).eq('arquivado', false)
      .order('principal', { ascending: false }).order('titulo')
    return error ? [] : (data ?? []) as CrmSegmentMaterial[]
  })
  cacheLista.set(segmentoId, { em: Date.now(), lista })
  return lista
}

/** Depois de subir, editar ou arquivar: a próxima leitura busca de novo. */
export function limparCacheMateriais() {
  cacheLista.clear()
  cacheLinks.clear()
}

// ── Links assinados ──────────────────────────────────────────────────────────

/** Link para abrir agora (10 min) ou baixar. Link externo volta como está. */
export async function linkParaAbrir(m: CrmSegmentMaterial, baixar = false): Promise<string> {
  if (!m.storage_path) return m.url_externa ?? ''
  const { data, error } = await supabase.storage.from(BUCKET_MATERIAIS)
    .createSignedUrl(m.storage_path, 600, baixar ? { download: m.nome_arquivo || true } : undefined)
  if (error || !data) throw new Error(traduzirErro(error?.message ?? 'Não consegui gerar o link.'))
  return data.signedUrl
}

/** Link para mandar ao lead: assinado com a validade escolhida (padrão 30 dias). */
export async function linkDeEnvio(m: CrmSegmentMaterial, dias: number = VALIDADE_PADRAO): Promise<string> {
  if (!m.storage_path) return m.url_externa ?? ''
  const { data, error } = await supabase.storage.from(BUCKET_MATERIAIS).createSignedUrl(m.storage_path, dias * DIA)
  if (error || !data) throw new Error(traduzirErro(error?.message ?? 'Não consegui gerar o link.'))
  return data.signedUrl
}

// Link de 30 dias reaproveitado por 1 hora na mesma sessão (a Sequência passa por vários leads do mesmo segmento)
const cacheLinks = new Map<string, { em: number; url: string }>()
const CACHE_LINK_MS = 60 * 60_000

/** { 'material:apresentacao': url } para as chaves pedidas. Chave sem material ativo fica de fora (vira aviso amarelo). */
export async function linksDeMateriais(segmentoId: string, chaves: string[]): Promise<Record<string, string>> {
  if (chaves.length === 0) return {}
  const lista = await materiaisAtivos(segmentoId)
  const out: Record<string, string> = {}
  await Promise.all(chaves.map(async chave => {
    const m = lista.find(x => x.chave === chave)
    if (!m) return
    const k = `${segmentoId}:${chave}:${m.id}`
    const c = cacheLinks.get(k)
    if (c && Date.now() - c.em < CACHE_LINK_MS) { out[`material:${chave}`] = c.url; return }
    try {
      const url = await linkDeEnvio(m, VALIDADE_PADRAO)
      if (url) { cacheLinks.set(k, { em: Date.now(), url }); out[`material:${chave}`] = url }
    } catch { /* sem link: aparece o aviso de variável vazia */ }
  }))
  return out
}

/** Hook: links dos materiais citados nos textos (ex.: o corpo do template), para o segmento do lead. */
export function useLinksMateriais(segmentoId: string | null | undefined, ...textos: (string | null | undefined)[]) {
  const chaves = chavesDeMaterial(...textos)
  const pedido = segmentoId && chaves.length ? `${segmentoId}|${chaves.join(',')}` : ''
  const [estado, setEstado] = useState<{ pedido: string; links: Record<string, string> }>({ pedido: '', links: {} })

  useEffect(() => {
    if (!pedido) return
    let vivo = true
    const [seg, lista] = pedido.split('|')
    linksDeMateriais(seg, lista.split(',')).then(links => { if (vivo) setEstado({ pedido, links }) })
    return () => { vivo = false }
  }, [pedido])

  const pronto = !pedido || estado.pedido === pedido
  return { links: pronto && pedido ? estado.links : {}, carregando: !pronto }
}

// ── Registro no histórico do lead ────────────────────────────────────────────

export async function registrarEnvioMaterial(leadId: string, m: CrmSegmentMaterial, autor: string | null, dias: number) {
  await supabase.from('crm_interactions').insert({
    lead_id: leadId, tipo: 'material', autor_nome: autor,
    conteudo: `Material enviado: ${m.titulo}${m.storage_path ? ` (link de ${dias} dias)` : ''}`,
    metadata: { material_id: m.id, titulo: m.titulo, chave: m.chave, validade_dias: m.storage_path ? dias : null },
  })
}

// ── Subir arquivo com progresso ──────────────────────────────────────────────
// O supabase-js não informa progresso; o envio vai direto para a API do storage
// com o token da sessão do usuário (a policy do bucket confere se é admin).

function nomeNormalizado(nome: string): string {
  const base = normalizarTexto(nome.replace(/\.[^.]+$/, '')).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return base || 'arquivo'
}

export function caminhoDoArquivo(segmentoId: string, nome: string): string {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return `segmentos/${segmentoId}/${id}-${nomeNormalizado(nome)}.${extensao(nome)}`
}

export async function subirArquivo(path: string, f: File, onProgresso: (pct: number) => void): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sessão expirada: entre de novo.')
  const mime = EXTENSOES[extensao(f.name)]?.mime ?? f.type
  const url = `${supabaseUrl}/storage/v1/object/${BUCKET_MATERIAIS}/${path.split('/').map(encodeURIComponent).join('/')}`

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('apikey', supabaseAnonKey)
    xhr.setRequestHeader('x-upsert', 'false')
    xhr.setRequestHeader('Content-Type', mime)
    xhr.setRequestHeader('cache-control', 'max-age=3600')
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgresso(Math.round((e.loaded / e.total) * 100)) }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { onProgresso(100); resolve(); return }
      let msg = `${xhr.status}`
      try { const j = JSON.parse(xhr.responseText); msg = `${j.statusCode ?? xhr.status} ${j.error ?? ''} ${j.message ?? ''}` } catch { /* texto cru */ }
      reject(new Error(traduzirErro(msg)))
    }
    xhr.onerror = () => reject(new Error('Falha de rede ao subir o arquivo.'))
    xhr.send(f)
  })
}

export async function removerArquivo(path: string) {
  await supabase.storage.from(BUCKET_MATERIAIS).remove([path])
}
