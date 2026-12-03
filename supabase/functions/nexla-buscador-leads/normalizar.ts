// Regras de normalização do Buscador de Leads (as mesmas do antigo fluxo do n8n).
// Sem dependências: roda no Deno (Edge Function) e no Node (testes).

export type TipoTelefone = 'celular' | 'fixo' | 'outro'

export const soDigitos = (v?: string | null) => (v ?? '').replace(/\D/g, '')

/** "São Paulo" → "sao paulo" (sem acento, minúsculas, espaços simples). */
export function semAcento(v?: string | null): string {
  return (v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** "advogado trabalhista | Trabalhista" → { termo: 'advogado trabalhista', area: 'Trabalhista' } */
export function parseTermo(linha: string): { termo: string; area: string | null } {
  const [termo, area] = linha.split('|').map(s => s.trim())
  return { termo: termo ?? '', area: area || null }
}

/** O endereço é da cidade buscada? (compara sem acento; a cidade precisa aparecer como palavra) */
export function mesmaCidade(endereco: string | null | undefined, cidade: string): boolean {
  const end = semAcento(endereco)
  const cid = semAcento(cidade)
  if (!end || !cid) return false
  const esc = cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`).test(end)
}

/**
 * Telefone do Google → só dígitos com 55 e o tipo:
 * celular = 11 dígitos depois do 55 com o 3º dígito 9; fixo = 10 dígitos; outro = 0800, 0300, 4004…
 */
export function telefone(nacional?: string | null, internacional?: string | null): { numero: string | null; tipo: TipoTelefone | null } {
  const nac = soDigitos(nacional)
  const int = soDigitos(internacional)
  if (!nac && !int) return { numero: null, tipo: null }

  // Números especiais (0800, 0300, 4004, 4003…) não têm DDD
  const especial = /^0?(800|300|303|500|900)/.test(nac) || /^(400[0-9]|300[0-9])\d{4}$/.test(nac)
    || /^55(800|300|303|500|900)/.test(int) || /^55(400[0-9]|300[0-9])\d{4}$/.test(int)
  let numero = int.startsWith('55') ? int : ''
  if (!numero && nac) numero = '55' + nac.replace(/^0+/, '')
  if (especial) return { numero: numero || nac, tipo: 'outro' }

  const resto = numero.slice(2)
  if (resto.length === 11 && resto[2] === '9') return { numero, tipo: 'celular' }
  if (resto.length === 10) return { numero, tipo: 'fixo' }
  return { numero, tipo: 'outro' }
}

/** Telefone de qualquer formato (lead do CRM, planilha) → só dígitos com 55, ou '' se não der. */
export function com55(v?: string | null): string {
  const d = soDigitos(v).replace(/^0+/, '')
  if (d.length === 10 || d.length === 11) return '55' + d
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d
  return ''
}

/** O número com e sem o 9º dígito: 5569999112233 ↔ 556999112233. */
export function variantes(numero55: string): string[] {
  if (!numero55.startsWith('55')) return numero55 ? [numero55] : []
  const ddd = numero55.slice(2, 4)
  const resto = numero55.slice(4)
  if (resto.length === 9 && resto[0] === '9') return [numero55, `55${ddd}${resto.slice(1)}`]
  if (resto.length === 8) return [numero55, `55${ddd}9${resto}`]
  return [numero55]
}

const AREAS: [RegExp, string][] = [
  [/previd|inss|aposent|\bbpc\b|loas/, 'Previdenciário'],
  [/trabalh/, 'Trabalhista'],
  [/familia|divorcio|inventario|pensao/, 'Família'],
  [/crimin|penal/, 'Criminal'],
  [/tribut|fiscal/, 'Tributário'],
  [/agro|agrari|rural/, 'Agronegócio'],
  [/consumidor|aereo/, 'Consumidor'],
  [/bancari/, 'Bancário'],
  [/empresar/, 'Empresarial'],
]

/** Área pelo nome do lugar; se não achar, a área do termo da busca. */
export function areaDoNome(nome: string, areaDoTermo: string | null): string | null {
  const n = semAcento(nome)
  for (const [re, area] of AREAS) if (re.test(n)) return area
  return areaDoTermo
}

export function classeDe(avaliacoes: number, minimoA: number): 'A' | 'B' {
  return avaliacoes >= minimoA ? 'A' : 'B'
}

/** Resposta da Evolution (/chat/whatsappNumbers) → conjunto de números (com variantes) que têm WhatsApp. */
export function numerosComWhatsapp(resposta: unknown): Set<string> {
  const ok = new Set<string>()
  if (!Array.isArray(resposta)) return ok
  for (const item of resposta) {
    if (!item || typeof item !== 'object') continue
    const r = item as { exists?: boolean; number?: string; jid?: string }
    if (!r.exists) continue
    for (const fonte of [r.number, r.jid?.split('@')[0]]) {
      const d = soDigitos(fonte)
      if (d) for (const v of variantes(d)) ok.add(v)
    }
  }
  return ok
}
