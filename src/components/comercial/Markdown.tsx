import type { ReactNode } from 'react'

// Markdown simples para os briefings do gestor IA: títulos (#, ##, ###),
// listas (- , * , 1.), negrito (**), itálico (_ ou *), `código` e parágrafos.
// Monta elementos React (sem dangerouslySetInnerHTML): texto do banco nunca vira HTML.

function inline(texto: string, chave: string): ReactNode[] {
  const partes: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_|\*[^*\s][^*]*\*)/g
  let ultimo = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index))
    const t = m[0]
    const k = `${chave}-${i++}`
    if (t.startsWith('**'))     partes.push(<strong key={k} className="text-white font-semibold">{t.slice(2, -2)}</strong>)
    else if (t.startsWith('`')) partes.push(<code key={k} className="px-1 rounded bg-white/[0.06] text-indigo-200 text-[0.9em]">{t.slice(1, -1)}</code>)
    else                        partes.push(<em key={k}>{t.slice(1, -1)}</em>)
    ultimo = m.index + t.length
  }
  if (ultimo < texto.length) partes.push(texto.slice(ultimo))
  return partes
}

type Bloco =
  | { tipo: 'titulo'; nivel: number; texto: string }
  | { tipo: 'lista'; ordenada: boolean; itens: string[] }
  | { tipo: 'paragrafo'; linhas: string[] }

function blocos(md: string): Bloco[] {
  const out: Bloco[] = []
  for (const bruta of md.replace(/\r\n/g, '\n').split('\n')) {
    const linha = bruta.trimEnd()
    const ult = out[out.length - 1]
    const titulo = /^(#{1,3})\s+(.*)$/.exec(linha)
    const item = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/.exec(linha)
    if (!linha.trim()) { out.push({ tipo: 'paragrafo', linhas: [] }); continue }
    if (titulo) { out.push({ tipo: 'titulo', nivel: titulo[1].length, texto: titulo[2] }); continue }
    if (item) {
      const ordenada = !!item[2]
      if (ult?.tipo === 'lista' && ult.ordenada === ordenada) ult.itens.push(item[3])
      else out.push({ tipo: 'lista', ordenada, itens: [item[3]] })
      continue
    }
    if (ult?.tipo === 'paragrafo' && ult.linhas.length) ult.linhas.push(linha.trim())
    else out.push({ tipo: 'paragrafo', linhas: [linha.trim()] })
  }
  return out.filter(b => b.tipo !== 'paragrafo' || b.linhas.length)
}

export default function Markdown({ texto }: { texto: string }) {
  return (
    <div className="space-y-2 text-slate-300 text-sm leading-relaxed break-words">
      {blocos(texto).map((b, i) => {
        const k = `b${i}`
        if (b.tipo === 'titulo') {
          const cls = b.nivel === 1 ? 'text-white text-base font-semibold'
            : b.nivel === 2 ? 'text-white text-sm font-semibold pt-1'
            : 'text-slate-200 text-sm font-semibold'
          return <p key={k} className={cls}>{inline(b.texto, k)}</p>
        }
        if (b.tipo === 'lista') {
          const Tag = b.ordenada ? 'ol' : 'ul'
          return (
            <Tag key={k} className={`${b.ordenada ? 'list-decimal' : 'list-disc'} pl-5 space-y-0.5 marker:text-slate-500`}>
              {b.itens.map((it, j) => <li key={j}>{inline(it, `${k}-${j}`)}</li>)}
            </Tag>
          )
        }
        return <p key={k}>{b.linhas.flatMap((l, j) => (j ? [<br key={`${k}-br${j}`} />, ...inline(l, `${k}-${j}`)] : inline(l, `${k}-${j}`)))}</p>
      })}
    </div>
  )
}
