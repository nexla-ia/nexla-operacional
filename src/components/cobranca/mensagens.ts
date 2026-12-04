// Mensagens de cobrança: 3 variações por tipo e o rodízio entre elas.
// A variação escolhida é a próxima depois da última enviada para o mesmo
// ref_id (whatsapp_envios); sem envio anterior, hash(ref_id) % 3.

import { numToMask } from '../../lib/utils'

export const PIX_CNPJ = '59.838.572/0001-97'
export const VARIACOES = 3

export type TipoMensagem = 'lembrete' | 'vence_hoje' | 'atrasado' | 'duas_parcelas'

const LEMBRETE = [
  `Olá, {nome}! Tudo bem?

Passando para lembrar que sua {descricao} no valor de R$ {valor} vence {quando} ({data}).

Para sua comodidade, segue nossa chave PIX:

🔹 CNPJ: {pix}

Após o pagamento, basta nos enviar o comprovante. Qualquer dúvida, estou à disposição!`,
  `Oi, {nome}! Tudo certo por aí? Só um lembrete rápido: a {descricao} de R$ {valor} vence {quando} ({data}).

PIX (CNPJ): {pix}

Quando pagar, me manda o comprovante que eu já dou baixa aqui. Obrigado!`,
  `{saudacao}, {nome}! 😊 Passando pra avisar que a {descricao} (R$ {valor}) vence {quando}, dia {data}.

Chave PIX: CNPJ {pix}

Qualquer coisa, é só me chamar.`,
]

const TEXTOS: Record<TipoMensagem, string[]> = {
  lembrete:   LEMBRETE,
  vence_hoje: LEMBRETE,
  atrasado: [
    `Olá, {nome}! Tudo bem?

Passando para te lembrar de um pagamento que ficou em aberto: a {descricao} de R$ {valor}, com vencimento em {data} ({dias} atrás).

Imagino que possa ter passado batido, acontece! Se já fez o pagamento, é só me enviar o comprovante que eu confirmo por aqui.

Caso ainda não tenha pago, segue nossa chave PIX:

🔹 CNPJ: {pix}

Se precisar de mais tempo ou reagendar pra outra data, é só me falar. Qualquer dúvida estou à disposição!`,
    `Oi, {nome}, tudo bem? Vi aqui que a {descricao} de R$ {valor}, que venceu em {data}, ainda está em aberto no nosso sistema.

Se já pagou, me manda o comprovante que eu atualizo. Se não, segue o PIX (CNPJ): {pix}

Se precisar combinar outra data, é só me falar.`,
    `{saudacao}, {nome}! Tudo certo? Ficou pendente a {descricao} de {data}, no valor de R$ {valor}. Consegue dar uma olhada pra mim?

PIX: CNPJ {pix}

Se for melhor reagendar, a gente acerta uma data que funcione pra você.`,
  ],
  duas_parcelas: [
    `{saudacao}, {nome}! Tudo bem?

Passando pra organizar as mensalidades com você. Ficaram duas em aberto:

• {descricao} de {data1}: R$ {valor1}
• {descricao} de {data2} (vence {quando2}): R$ {valor2}

Total: R$ {total}

PIX (CNPJ): {pix}

Se ficar melhor acertar uma agora e a outra mais pra frente, me fala que a gente combina. Qualquer dúvida, estou à disposição!`,
    `Oi, {nome}, tudo certo? Vi aqui que a mensalidade de {data1} (R$ {valor1}) ficou em aberto, e a de {data2} (R$ {valor2}) vence {quando2}.

Se preferir, pode acertar as duas juntas, R$ {total}, no PIX (CNPJ): {pix}

Se já pagou alguma, me manda o comprovante que eu atualizo aqui. E se precisar dividir em datas diferentes, é só me falar.`,
    `{saudacao}, {nome}! Tudo bem por aí? Estou fechando as cobranças do mês e vi duas mensalidades suas em aberto: a de {data1} e a de {data2}, R$ {total} no total.

PIX: CNPJ {pix}

Consegue verificar pra mim? Se for melhor combinar outra data pra uma delas, sem problema.`,
  ],
}

// ── Variáveis ─────────────────────────────────────────────────────────────────

/** "53.902.431 SIDNEI DAL BELLO" → "Sidnei"; "maria" → "Maria". */
export function primeiroNome(nome: string | null | undefined): string {
  const limpo = (nome ?? '').replace(/^[\d\s./\\-]+/, '').trim()
  const palavra = limpo.split(/\s+/)[0] ?? ''
  if (!palavra) return ''
  return palavra.charAt(0).toLocaleUpperCase('pt-BR') + palavra.slice(1).toLocaleLowerCase('pt-BR')
}

/** Bom dia / Boa tarde / Boa noite pela hora de Manaus. */
export function saudacao(agora = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Manaus' }).format(agora))
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'
}

/** "05/12" */
export function dataCurta(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** "hoje" / "amanhã" / "dia 05" */
export function quandoVence(d: Date, hoje = new Date()): string {
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((dia(d) - dia(hoje)) / 86_400_000)
  if (diff === 0) return 'hoje'
  if (diff === 1) return 'amanhã'
  return `dia ${String(d.getDate()).padStart(2, '0')}`
}

export interface ParcelaMsg { data: Date; valor: number }

export interface DadosMensagem {
  nome:       string
  descricao:  string
  /** Uma parcela (lembrete, vence_hoje, atrasado) ou duas (duas_parcelas), em ordem de data. */
  parcelas:   ParcelaMsg[]
  diasAtraso?: number
}

export function variaveis(d: DadosMensagem, agora = new Date()): Record<string, string> {
  const [p1, p2] = d.parcelas
  const dias = d.diasAtraso ?? 0
  const total = d.parcelas.reduce((s, p) => s + p.valor, 0)
  return {
    saudacao:  saudacao(agora),
    nome:      d.nome.trim(),
    descricao: d.descricao.trim() || 'mensalidade',
    valor:     numToMask(p1?.valor ?? 0),
    data:      p1 ? dataCurta(p1.data) : '',
    quando:    p1 ? quandoVence(p1.data, agora) : '',
    dias:      dias === 1 ? '1 dia' : `${dias} dias`,
    pix:       PIX_CNPJ,
    data1:     p1 ? dataCurta(p1.data) : '',
    valor1:    numToMask(p1?.valor ?? 0),
    data2:     p2 ? dataCurta(p2.data) : '',
    valor2:    numToMask(p2?.valor ?? 0),
    quando2:   p2 ? quandoVence(p2.data, agora) : '',
    total:     numToMask(total),
  }
}

/** Troca as {variáveis} e limpa a pontuação que sobra quando o nome está vazio ("Oi, !" → "Oi!"). */
export function renderizarCobranca(texto: string, vars: Record<string, string>): string {
  return texto
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m))
    .split('\n')
    .map(l => l.replace(/,\s*([!?])/g, '$1').replace(/,\s*,/g, ',').replace(/[ \t]{2,}/g, ' ').trimEnd())
    .join('\n')
}

export function mensagemCobranca(tipo: TipoMensagem, variante: number, dados: DadosMensagem, agora = new Date()): string {
  const lista = TEXTOS[tipo]
  const tpl = lista[((variante % lista.length) + lista.length) % lista.length]
  return renderizarCobranca(tpl, variaveis(dados, agora))
}

// ── Rodízio ───────────────────────────────────────────────────────────────────

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

/** Próxima variação para o ref_id: depois da última enviada, ou hash(ref_id) % 3. */
export function proximaVariante(refId: string, ultimaEnviada: number | null | undefined): number {
  if (ultimaEnviada == null) return hash(refId) % VARIACOES
  return (ultimaEnviada + 1) % VARIACOES
}
