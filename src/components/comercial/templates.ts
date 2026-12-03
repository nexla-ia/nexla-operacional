// Mensagens prontas: escolha do template do toque e troca das {{variáveis}}.

import type { CrmLead, CrmSegment, CrmTask, CrmTemplate } from '../../lib/types'
import { waLink } from '../crm/constants'

const RE_TRATAMENTO = /^(dra?|sra?)\.?\s+/i

/** "Dra. Ana Souza" → { tratamento: 'Dra.', nome: 'Ana Souza' }. */
export function separarTratamento(nome: string): { tratamento: string; nome: string } {
  const m = nome.trim().match(RE_TRATAMENTO)
  if (!m) return { tratamento: '', nome: nome.trim() }
  const t = m[1].toLowerCase()
  return { tratamento: t.charAt(0).toUpperCase() + t.slice(1) + '.', nome: nome.trim().slice(m[0].length).trim() }
}

/** Normaliza o que vier da planilha: "dra" → "Dra.", "DR." → "Dr.". */
export function normalizarTratamento(v: string): string {
  const t = v.trim().toLowerCase().replace(/\.$/, '')
  return ['dr', 'dra', 'sr', 'sra'].includes(t) ? t.charAt(0).toUpperCase() + t.slice(1) + '.' : v.trim()
}

export interface ContextoMensagem {
  lead:      Pick<CrmLead, 'nome' | 'empresa' | 'tratamento' | 'area_atuacao' | 'cidade'>
  segmento?: Pick<CrmSegment, 'demo_url'> | null
  vendedor:  string
  dia?:      string
  hora?:     string
  /** Links dos materiais do segmento, já assinados: { 'material:apresentacao': 'https://…' } (ver materiaisApi.ts). */
  materiais?: Record<string, string>
}

export function variaveisDoLead({ lead, segmento, vendedor, dia, hora, materiais }: ContextoMensagem): Record<string, string> {
  const sep = separarTratamento(lead.nome || '')
  return {
    tratamento:    (lead.tratamento || sep.tratamento || '').trim(),
    nome:          sep.nome.split(/\s+/)[0] ?? '',
    nome_completo: sep.nome,
    empresa:       lead.empresa?.trim() ?? '',
    area:          lead.area_atuacao?.trim() ?? '',
    cidade:        lead.cidade?.trim() ?? '',
    demo_url:      segmento?.demo_url?.trim() ?? '',
    vendedor:      vendedor.trim(),
    dia:           dia ?? '',
    hora:          hora ?? '',
    ...materiais,
  }
}

/** {{nome}}, {{demo_url}} e {{material:apresentacao}}. */
const RE_VAR = /\{\{\s*([a-z_]+(?::[a-z0-9_]+)?)\s*\}\}/gi
const RE_MATERIAL = /\{\{\s*material:([a-z0-9_]+)\s*\}\}/gi

/** Chaves de material citadas nos textos: "{{material:apresentacao}}" → ['apresentacao']. */
export function chavesDeMaterial(...textos: (string | null | undefined)[]): string[] {
  const out = new Set<string>()
  for (const t of textos) for (const m of (t ?? '').matchAll(RE_MATERIAL)) out.add(m[1].toLowerCase())
  return [...out].sort()
}

/** Nome da variável para o aviso amarelo: "material:apresentacao" → "material: apresentacao". */
export function rotuloVariavel(v: string): string {
  return v.startsWith('material:') ? `material: ${v.slice(9)}` : v.replace(/_/g, ' ')
}

/** Troca as variáveis e limpa o que sobrar de variável vazia
    ("Bom dia,  Ana!" → "Bom dia, Ana!"; "Bom dia, !" → "Bom dia!"). */
export function renderizar(corpo: string, vars: Record<string, string>): string {
  return corpo
    .replace(RE_VAR, (_, k: string) => vars[k.toLowerCase()] ?? '')
    .split('\n')
    .map(l => l
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ +([,.!?;:])/g, '$1')
      .replace(/,([!?.])/g, '$1')
      .trim())
    .join('\n')
}

/** Variáveis usadas no texto que estão vazias para este lead (tratamento pode ficar vazio). */
export function variaveisVazias(corpo: string, vars: Record<string, string>): string[] {
  const out = new Set<string>()
  for (const m of corpo.matchAll(RE_VAR)) {
    const k = m[1].toLowerCase()
    if (k !== 'tratamento' && !vars[k]) out.add(k)
  }
  return [...out]
}

export function templatesDoPasso(templates: CrmTemplate[], stepId: string | null | undefined): CrmTemplate[] {
  if (!stepId) return []
  return templates.filter(t => t.step_id === stepId).sort((a, b) => a.posicao - b.posicao)
}

/** O template do toque: o do mesmo canal primeiro. */
export function templatePrincipal(templates: CrmTemplate[], task: Pick<CrmTask, 'step_id' | 'canal'>): CrmTemplate | null {
  const doPasso = templatesDoPasso(templates, task.step_id)
  return doPasso.find(t => t.canal === task.canal) ?? doPasso[0] ?? null
}

/** Plano B do toque (ex.: áudio no WhatsApp quando a ligação não é atendida). */
export function templateAlternativo(templates: CrmTemplate[], task: Pick<CrmTask, 'step_id' | 'canal'>): CrmTemplate | null {
  const principal = templatePrincipal(templates, task)
  return templatesDoPasso(templates, task.step_id).find(t => t.id !== principal?.id) ?? null
}

/** Template avulso de confirmação de reunião do segmento. */
export function templateConfirmacao(templates: CrmTemplate[], segmentoId: string | null | undefined): CrmTemplate | null {
  const avulsos = templates.filter(t => !t.step_id && /confirma/i.test(t.titulo))
  return avulsos.find(t => t.segmento_id === segmentoId) ?? avulsos[0] ?? null
}

/** wa.me com o texto já preenchido. */
export function waLinkTexto(telefone: string | null | undefined, texto: string): string {
  const base = waLink(telefone)
  if (!base) return ''
  return texto.trim() ? `${base}?text=${encodeURIComponent(texto)}` : base
}

/** "@escritorio", "escritorio" ou a URL inteira → URL do perfil. */
export function instagramUrl(v: string | null | undefined): string {
  const s = (v || '').trim()
  if (!s) return ''
  if (/^https?:\/\//i.test(s)) return s
  const handle = s.replace(/^@/, '').replace(/^(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '')
  return handle ? `https://instagram.com/${handle}` : ''
}

/** Mensagem de confirmação de reunião do lead, pronta para receber dia e hora. Vazia se não houver template. */
export function confirmacaoDoLead(
  templates: CrmTemplate[],
  segmentos: CrmSegment[],
  lead: CrmLead,
  vendedor: string,
): (dia: string, hora: string) => string {
  const tpl = templateConfirmacao(templates, lead.segmento_id)
  const segmento = segmentos.find(s => s.id === lead.segmento_id) ?? null
  return (dia, hora) => (tpl ? renderizar(tpl.corpo, variaveisDoLead({ lead, segmento, vendedor, dia, hora })) : '')
}
