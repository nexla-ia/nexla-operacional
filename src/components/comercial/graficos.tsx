// Gráficos do Painel comercial: SVG próprio, sem biblioteca.
// Recebem os dados prontos por props e não buscam nada.
// Textos ficam em HTML por cima do SVG (não deformam quando o gráfico estica);
// cores só por classes do Tailwind (fill-*, stroke-*, bg-*).

import { useEffect, useState } from 'react'
import { fmtBRLCompact } from '../crm/constants'
import { STATUS_RITMO, type StatusRitmo } from './metas'

const fmtValor = (v: number, moeda?: boolean) => (moeda ? fmtBRLCompact(v) : String(Math.round(v * 10) / 10))

/** false no primeiro quadro e true logo depois: os arcos e barras crescem a partir do zero. */
function useEntrada(): boolean {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    const id = requestAnimationFrame(() => setOk(true))
    return () => cancelAnimationFrame(id)
  }, [])
  return ok
}

/** Bloco cinza pulsando no lugar do gráfico enquanto carrega. */
export function Esqueleto({ altura = 'h-40' }: { altura?: string }) {
  return <div className={`${altura} rounded-xl bg-white/[0.03] animate-pulse`} />
}

function Legenda({ itens }: { itens: { cor: string; label: string; contorno?: boolean; tracejado?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-500">
      {itens.map(i => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.tracejado
            ? <span className={`w-3 border-t border-dashed ${i.cor}`} />
            : <span className={`w-2.5 h-2.5 rounded-sm ${i.contorno ? `border ${i.cor}` : i.cor}`} />}
          {i.label}
        </span>
      ))}
    </div>
  )
}

// ── 1. Anel de meta ──────────────────────────────────────────────────────────

export function AnelMeta({ label, realizado, meta, ritmo, status, moeda, dica }: {
  label: string
  realizado: number
  meta: number
  /** fração da meta esperada até hoje (0–1) */
  ritmo: number
  status: StatusRitmo
  moeda?: boolean
  dica?: string
}) {
  const entrou = useEntrada()
  const semMeta = status === 'sem_meta'
  const pct = semMeta ? null : Math.round((realizado / meta) * 100)
  const arco = pct === null ? 0 : Math.min(100, pct)
  const excedente = pct !== null && pct > 100 ? pct - 100 : 0
  const st = STATUS_RITMO[status]
  const esperado = Math.ceil(meta * ritmo)
  const marcador = !semMeta && ritmo > 0 && ritmo < 1
  // ponto do marcador no anel (0 = topo, sentido horário)
  const ang = ritmo * 2 * Math.PI - Math.PI / 2
  const frase = semMeta
    ? `${label}: ${fmtValor(realizado, moeda)}, sem meta`
    : `${label}: ${fmtValor(realizado, moeda)} de ${fmtValor(meta, moeda)}, ${pct}%${marcador ? `, esperado ${Math.round(ritmo * 100)}% até hoje` : ''}, ${st.label}`

  return (
    <div role="img" aria-label={frase} title={`${frase}${marcador ? ` (${fmtValor(esperado, moeda)})` : ''}${dica ? `\n${dica}` : ''}`}
      className="flex flex-col items-center gap-2 min-w-0 cursor-help">
      <div className="relative w-full max-w-[124px] aspect-square">
        <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden>
          <circle cx="50" cy="50" r="42" className={`fill-none stroke-white/[0.06] ${semMeta ? '[stroke-dasharray:2_3]' : ''}`} strokeWidth="7" />
          {!semMeta && (
            <circle cx="50" cy="50" r="42" pathLength={100} transform="rotate(-90 50 50)"
              className={`fill-none ${st.stroke} transition-[stroke-dasharray] duration-1000 ease-out`}
              strokeWidth="7" strokeLinecap="round"
              strokeDasharray={`${entrou ? arco : 0} 100`} />
          )}
          {marcador && (
            <line x1={50 + 35 * Math.cos(ang)} y1={50 + 35 * Math.sin(ang)} x2={50 + 49 * Math.cos(ang)} y2={50 + 49 * Math.sin(ang)}
              className="stroke-white" strokeWidth="1.5" strokeLinecap="round" />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          {semMeta ? (
            <>
              <p className="text-white text-lg font-semibold tabular-nums leading-none">{fmtValor(realizado, moeda)}</p>
              <p className="text-slate-500 text-[10px] mt-1">sem meta</p>
            </>
          ) : (
            <>
              <p className={`text-2xl font-semibold tabular-nums leading-none ${st.texto}`}>{pct}<span className="text-sm">%</span></p>
              <p className="text-slate-400 text-[10px] tabular-nums mt-1 leading-tight">
                {fmtValor(realizado, moeda)} de {fmtValor(meta, moeda)}
              </p>
            </>
          )}
        </div>
        {excedente > 0 && (
          <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/30 text-emerald-300 text-[10px] font-semibold tabular-nums">
            +{excedente}%
          </span>
        )}
      </div>
      <div className="text-center leading-tight">
        <p className="text-slate-200 text-xs font-medium">{label}</p>
        <p className={`text-[10px] font-mono uppercase tracking-[0.14em] mt-0.5 ${st.texto}`}>{st.label}</p>
      </div>
    </div>
  )
}

// ── 2. Evolução da semana ───────────────────────────────────────────────────

export interface DiaDaSemana {
  dia:       string
  rotulo:    string
  feitos:    number
  previstos: number
  hoje:      boolean
  futuro:    boolean
}

export function BarrasDaSemana({ dias, metaSemana, diasUteis = 5 }: { dias: DiaDaSemana[]; metaSemana: number; diasUteis?: number }) {
  const entrou = useEntrada()
  const maxBarra = Math.max(1, ...dias.map(d => Math.max(d.feitos, d.previstos)))
  // acumulado e meta acumulada (meta da semana dividida pelos dias úteis)
  let soma = 0
  const acum = dias.map(d => (d.futuro ? null : (soma += d.feitos)))
  const metaAcum = dias.map((_, i) => (metaSemana ? (metaSemana * Math.min(i + 1, diasUteis)) / diasUteis : null))
  const maxLinha = Math.max(1, metaSemana, soma)
  const n = dias.length
  const W = n * 20
  const H = 100
  const x = (i: number) => i * 20 + 10
  const yLinha = (v: number) => 6 + (1 - v / maxLinha) * 52 // faixa de cima (6–58)
  const yBarra = (v: number) => H - (v / maxBarra) * 56 // barras ocupam os 56 de baixo
  const ptsAcum = acum.map((v, i) => (v === null ? null : `${x(i)},${yLinha(v)}`)).filter(Boolean).join(' ')
  const ptsMeta = metaAcum.map((v, i) => (v === null ? null : `${x(i)},${yLinha(v)}`)).filter(Boolean).join(' ')
  const ultimoAcum = acum.filter(v => v !== null).pop() ?? 0
  const frase = `Toques por dia nesta semana: ${dias.map(d => `${d.rotulo} ${d.feitos} de ${d.previstos} previstos`).join(', ')}. Acumulado ${ultimoAcum}${metaSemana ? ` de ${metaSemana} da meta` : ''}.`

  return (
    <div role="img" aria-label={frase} className="space-y-2">
      <div className="relative h-44">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden>
          {dias.map((d, i) => (
            <g key={d.dia}>
              {d.hoje && <rect x={i * 20 + 1} y={0} width={18} height={H} className="fill-indigo-500/[0.07]" />}
              {d.previstos > 0 && (
                <rect x={i * 20 + 4} y={yBarra(d.previstos)} width={12} height={H - yBarra(d.previstos)}
                  className="fill-none stroke-slate-500" strokeWidth="1" vectorEffect="non-scaling-stroke" strokeDasharray="2 2" />
              )}
              {!d.futuro && d.feitos > 0 && (
                <rect x={i * 20 + 5.5} y={entrou ? yBarra(d.feitos) : H} width={9} height={entrou ? H - yBarra(d.feitos) : 0}
                  className={`${d.hoje ? 'fill-indigo-400' : 'fill-indigo-400/55'} transition-all duration-700 ease-out`} />
              )}
            </g>
          ))}
          {ptsMeta && <polyline points={ptsMeta} className="fill-none stroke-slate-400" strokeWidth="1.25" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
          {ptsAcum && <polyline points={ptsAcum} className="fill-none stroke-emerald-400" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        {/* números das barras (HTML, não deforma) */}
        {dias.map((d, i) => {
          const topo = Math.max(d.futuro ? 0 : d.feitos, d.previstos)
          if (!topo) return null
          return (
            <span key={d.dia} title={`${d.rotulo}: ${d.feitos} feitos de ${d.previstos} previstos`}
              className="absolute -translate-x-1/2 text-[10px] tabular-nums text-slate-400 cursor-help"
              style={{ left: `${(x(i) / W) * 100}%`, top: `calc(${(yBarra(topo) / H) * 100}% - 15px)` }}>
              {d.futuro ? <span className="text-slate-600">{d.previstos}</span> : <>{d.feitos}<span className="text-slate-600">/{d.previstos}</span></>}
            </span>
          )
        })}
        {ultimoAcum > 0 && (
          <span className="absolute right-0 top-0 text-[10px] tabular-nums text-emerald-300">
            acumulado {ultimoAcum}{metaSemana ? <span className="text-slate-500"> / meta {metaSemana}</span> : null}
          </span>
        )}
      </div>
      <div className="flex">
        {dias.map(d => (
          <span key={d.dia} className={`flex-1 text-center text-[10px] font-mono uppercase tracking-wider ${d.hoje ? 'text-indigo-300' : 'text-slate-500'}`}>
            {d.rotulo}
          </span>
        ))}
      </div>
      <Legenda itens={[
        { cor: 'bg-indigo-400/70', label: 'feitos no dia' },
        { cor: 'border-slate-500', label: 'previstos', contorno: true },
        { cor: 'border-emerald-400', label: 'acumulado' },
        ...(metaSemana ? [{ cor: 'border-slate-400', label: 'meta acumulada', tracejado: true }] : []),
      ]} />
    </div>
  )
}

// ── 3. Barra de meta do mês ─────────────────────────────────────────────────

export function BarraMeta({ label, realizado, meta, projecao, ritmo, status, moeda, mesAtual, dica }: {
  label: string
  realizado: number
  meta: number
  projecao: number
  /** fração do mês que já passou (0–1) */
  ritmo: number
  status: StatusRitmo
  moeda?: boolean
  mesAtual: boolean
  dica?: string
}) {
  const entrou = useEntrada()
  const st = STATUS_RITMO[status]
  const escala = Math.max(1, meta, projecao, realizado) * 1.08
  const pos = (v: number) => (v / escala) * 100
  const pctProj = meta ? Math.round((projecao / meta) * 100) : null
  const texto = mesAtual
    ? `${fmtValor(realizado, moeda)} de ${fmtValor(meta, moeda)} · projeção ${fmtValor(projecao, moeda)}${pctProj !== null ? ` (${pctProj}%)` : ''}`
    : `${fmtValor(realizado, moeda)} de ${fmtValor(meta, moeda)}${pctProj !== null ? ` (${pctProj}%)` : ''}`
  const frase = `${label}: ${texto}${mesAtual && meta ? `, esperado ${fmtValor(meta * ritmo, moeda)} até hoje` : ''}`

  return (
    <div role="img" aria-label={frase} title={`${frase}${dica ? `\n${dica}` : ''}`} className="cursor-help">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs mb-1.5">
        <span className="text-slate-300">{label}</span>
        <span className={`tabular-nums ${st.texto}`}>{texto}</span>
      </div>
      <div className="relative h-3">
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
          <rect x="0" y="2" width="100" height="6" rx="3" className="fill-white/[0.05]" />
          {mesAtual && projecao > realizado && (
            <rect x="0" y="2" width={entrou ? pos(projecao) : 0} height="6" rx="3" className={`${st.fill} opacity-25 transition-all duration-1000 ease-out`} />
          )}
          <rect x="0" y="2" width={entrou ? pos(realizado) : 0} height="6" rx="3" className={`${st.fill} transition-all duration-700 ease-out`} />
          {meta > 0 && <line x1={pos(meta)} x2={pos(meta)} y1="-1" y2="11" className="stroke-white" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
          {mesAtual && meta > 0 && ritmo > 0 && ritmo < 1 && (
            <line x1={pos(meta * ritmo)} x2={pos(meta * ritmo)} y1="0" y2="2" className="stroke-slate-300" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
      </div>
    </div>
  )
}

// ── 4. Funil ────────────────────────────────────────────────────────────────

export interface EtapaFunil {
  label: string
  valor: number
  dica?: string
}

export interface PassagemFunil {
  key:   string
  texto: string
  taxa:  number | null
  ref:   number
  /** base pequena: a taxa não fica vermelha */
  base:  boolean
  dica?: string
}

export function Funil({ etapas, passagens, gargalo }: { etapas: EtapaFunil[]; passagens: PassagemFunil[]; gargalo: string | null }) {
  const entrou = useEntrada()
  const max = Math.max(1, ...etapas.map(e => e.valor))
  const frase = `Funil: ${etapas.map(e => `${e.label} ${e.valor}`).join(', ')}${gargalo ? `. Gargalo: ${passagens.find(p => p.key === gargalo)?.texto}` : ''}`

  return (
    <div role="img" aria-label={frase} className="space-y-0.5">
      {etapas.map((e, i) => {
        const largura = (e.valor / max) * 100
        const p = passagens[i]
        const dentro = largura >= 18
        return (
          <div key={e.label}>
            <div className="flex items-center gap-3" title={`${e.label}: ${e.valor}${e.dica ? `\n${e.dica}` : ''}`}>
              <span className="w-20 shrink-0 text-[11px] text-slate-400 truncate">{e.label}</span>
              <div className="relative flex-1 h-7 cursor-help">
                <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden>
                  <rect x="0" y="0" width={entrou ? Math.max(largura, e.valor ? 1.5 : 0) : 0} height="10" rx="1.5"
                    className={`${i === etapas.length - 1 ? 'fill-emerald-500/70' : 'fill-indigo-500/60'} transition-all duration-700 ease-out`}
                    style={{ transitionDelay: `${i * 70}ms` }} />
                </svg>
                <span className={`absolute top-1/2 -translate-y-1/2 text-xs font-semibold tabular-nums ${dentro ? 'text-white pl-2.5' : 'text-slate-300 pl-1.5'}`}
                  style={{ left: dentro ? 0 : `${largura}%` }}>
                  {e.valor}
                </span>
              </div>
            </div>
            {p && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[92px] py-1 text-[10px]" title={p.dica}>
                <span className={`tabular-nums font-semibold ${p.taxa === null ? 'text-slate-600' : p.base ? 'text-slate-300' : p.taxa >= p.ref ? 'text-emerald-300' : 'text-rose-300'}`}>
                  ↓ {p.taxa === null ? '—' : `${p.taxa}%`} {p.texto}
                </span>
                <span className="text-slate-600 tabular-nums">ref. {p.ref}%</span>
                {p.base && p.taxa !== null && <span className="text-slate-600">· base pequena</span>}
                {gargalo === p.key && (
                  <span className="px-1.5 py-px rounded-full bg-rose-500/15 ring-1 ring-rose-400/30 text-rose-200 font-mono uppercase tracking-wider text-[9px]">gargalo</span>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── 5. Rosca ────────────────────────────────────────────────────────────────

export interface FatiaRosca {
  label:  string
  valor:  number
  /** classes do Tailwind: traço do SVG e ponto da legenda */
  stroke: string
  bg:     string
}

export function Rosca({ fatias, rotuloTotal, vazio, dica }: { fatias: FatiaRosca[]; rotuloTotal: string; vazio: string; dica?: string }) {
  const entrou = useEntrada()
  const total = fatias.reduce((s, f) => s + f.valor, 0)
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0)
  let acum = 0
  const frase = total
    ? `${rotuloTotal}: ${total}. ${fatias.filter(f => f.valor).map(f => `${f.label} ${f.valor} (${pct(f.valor)}%)`).join(', ')}`
    : `${rotuloTotal}: nenhum. ${vazio}`

  return (
    <div role="img" aria-label={frase} title={dica} className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-36 shrink-0 aspect-square">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r="38" className="fill-none stroke-white/[0.06]" strokeWidth="13" />
          {total > 0 && fatias.map(f => {
            if (!f.valor) return null
            const tam = (f.valor / total) * 100
            const ini = acum
            acum += tam
            // pequeno vão entre as fatias, sem sumir com fatias muito finas
            const vao = fatias.filter(x => x.valor).length > 1 ? Math.min(0.8, tam / 3) : 0
            return (
              <circle key={f.label} cx="50" cy="50" r="38" pathLength={100}
                className={`fill-none ${f.stroke} transition-[stroke-dasharray] duration-1000 ease-out`} strokeWidth="13"
                strokeDasharray={`${entrou ? Math.max(0, tam - vao) : 0} ${100}`} strokeDashoffset={-ini} />
            )
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <p className="text-white text-xl font-semibold tabular-nums leading-none">{total}</p>
          <p className="text-slate-500 text-[10px] mt-1 px-6 leading-tight">{rotuloTotal}</p>
        </div>
      </div>
      {total === 0 ? (
        <p className="text-slate-500 text-xs text-center sm:text-left">{vazio}</p>
      ) : (
        <ul className="w-full space-y-1.5 min-w-0">
          {fatias.map(f => (
            <li key={f.label} className="flex items-center gap-2 text-xs" title={`${f.label}: ${f.valor} de ${total} (${pct(f.valor)}%)`}>
              <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${f.bg}`} />
              <span className={`flex-1 truncate ${f.valor ? 'text-slate-300' : 'text-slate-600'}`}>{f.label}</span>
              <span className="tabular-nums text-slate-200">{f.valor}</span>
              <span className="tabular-nums text-slate-500 w-9 text-right">{pct(f.valor)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ── 6. Lotes lado a lado ────────────────────────────────────────────────────

export interface LoteComparado {
  id:           string
  nome:         string
  regua:        string | null
  abordados:    number
  taxaResposta: number
  taxaReuniao:  number
  aderencia:    number
}

const SERIES_LOTE = [
  { key: 'taxaResposta', label: 'Resposta', fill: 'fill-indigo-400', bg: 'bg-indigo-400', ref: 25 },
  { key: 'taxaReuniao',  label: 'Reunião',  fill: 'fill-sky-400',    bg: 'bg-sky-400',    ref: 40 },
  { key: 'aderencia',    label: 'Aderência', fill: 'fill-slate-400', bg: 'bg-slate-400',  ref: null },
] as const

export function ComparaLotes({ lotes, amostraMinima = 30, limite = 5 }: { lotes: LoteComparado[]; amostraMinima?: number; limite?: number }) {
  const entrou = useEntrada()
  const [todos, setTodos] = useState(false)
  const melhor = lotes.length > 1
    ? lotes.reduce((a, b) => (b.taxaResposta > a.taxaResposta ? b : a))
    : null
  const temMelhor = melhor && melhor.taxaResposta > 0 && lotes.filter(l => l.taxaResposta === melhor.taxaResposta).length === 1
  const ordenados = [...lotes].sort((a, b) => b.abordados - a.abordados)
  const visiveis = todos ? ordenados : ordenados.slice(0, limite)

  return (
    <div className="space-y-4">
      {visiveis.map(l => {
        const frase = `${l.nome}: resposta ${l.taxaResposta}%, reunião ${l.taxaReuniao}%, aderência ${l.aderencia}%, ${l.abordados} abordados`
        return (
          <div key={l.id} role="img" aria-label={frase}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mb-1.5">
              <span className="text-slate-100 text-xs font-semibold truncate max-w-full">{l.nome}</span>
              {l.regua && <span className="text-slate-500 text-[10px] truncate">· {l.regua}</span>}
              {temMelhor && melhor?.id === l.id && (
                <span className="px-1.5 py-px rounded-full bg-indigo-500/15 ring-1 ring-indigo-400/30 text-indigo-200 text-[9px] font-mono uppercase tracking-wider">
                  melhor resposta
                </span>
              )}
              <span className="ml-auto text-slate-500 text-[10px] tabular-nums">{l.abordados} abordados</span>
            </div>
            <div className="space-y-1">
              {SERIES_LOTE.map((s, i) => {
                const v = l[s.key]
                return (
                  <div key={s.key} className="flex items-center gap-2" title={`${s.label}: ${v}%${s.ref ? ` (ref. ${s.ref}%)` : ''}`}>
                    <span className="w-16 shrink-0 text-[10px] text-slate-500">{s.label}</span>
                    <div className="relative flex-1 h-2.5 cursor-help">
                      <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
                        <rect x="0" y="0" width="100" height="10" rx="2" className="fill-white/[0.04]" />
                        <rect x="0" y="0" width={entrou ? Math.min(100, v) : 0} height="10" rx="2"
                          className={`${s.fill} transition-all duration-700 ease-out`} style={{ transitionDelay: `${i * 80}ms` }} />
                        {s.ref !== null && (
                          <line x1={s.ref} x2={s.ref} y1="-2" y2="12" className="stroke-white/50" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        )}
                      </svg>
                    </div>
                    <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-slate-200">{v}%</span>
                  </div>
                )
              })}
            </div>
            {l.abordados < amostraMinima && (
              <p className="text-amber-300/80 text-[10px] mt-1">Amostra pequena ({l.abordados} abordados): não conclua ainda.</p>
            )}
          </div>
        )
      })}
      {ordenados.length > limite && (
        <button type="button" onClick={() => setTodos(v => !v)}
          className="text-indigo-300 hover:text-indigo-200 text-[11px] font-medium">
          {todos ? `Mostrar só os ${limite} com mais abordados` : `Ver todos os ${ordenados.length} lotes`}
        </button>
      )}
      <Legenda itens={[
        ...SERIES_LOTE.map(s => ({ cor: s.bg, label: s.label })),
        { cor: 'border-white/50', label: 'referência', tracejado: true },
      ]} />
    </div>
  )
}

// ── 7. Tendência de 8 semanas ───────────────────────────────────────────────

export interface SemanaTendencia {
  semana:        string
  rotulo:        string
  reunioes:      number
  fechamentos:   number
  metaReunioes:  number | null
  metaFechamentos: number | null
  atual:         boolean
}

export function Tendencia({ semanas }: { semanas: SemanaTendencia[] }) {
  const entrou = useEntrada()
  const comDados = semanas.filter(s => s.reunioes || s.fechamentos).length
  if (comDados < 2) {
    return <p className="text-slate-500 text-xs py-8 text-center">A tendência aparece a partir da 2ª semana com dados.</p>
  }
  const max = Math.max(1, ...semanas.flatMap(s => [s.reunioes, s.fechamentos, s.metaReunioes ?? 0, s.metaFechamentos ?? 0]))
  const n = semanas.length
  const W = n * 20
  const H = 100
  const y = (v: number) => H - (v / max) * 88
  const linha = (f: (s: SemanaTendencia) => number | null) =>
    semanas.map((s, i) => { const v = f(s); return v ? `${i * 20 + 10},${y(v)}` : null }).filter(Boolean).join(' ')
  const metaR = linha(s => s.metaReunioes)
  const metaF = linha(s => s.metaFechamentos)
  const frase = `Últimas ${n} semanas: ${semanas.map(s => `${s.rotulo} ${s.reunioes} reuniões e ${s.fechamentos} fechamentos`).join('; ')}`

  return (
    <div role="img" aria-label={frase} className="space-y-2">
      <div className="relative h-44">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden>
          {semanas.map((s, i) => (
            <g key={s.semana}>
              {s.atual && <rect x={i * 20 + 1} y={0} width={18} height={H} className="fill-indigo-500/[0.07]" />}
              <rect x={i * 20 + 3.5} y={entrou ? y(s.reunioes) : H} width={6} height={entrou ? H - y(s.reunioes) : 0}
                className={`${s.atual ? 'fill-indigo-400' : 'fill-indigo-400/50'} transition-all duration-700 ease-out`} style={{ transitionDelay: `${i * 40}ms` }} />
              <rect x={i * 20 + 10.5} y={entrou ? y(s.fechamentos) : H} width={6} height={entrou ? H - y(s.fechamentos) : 0}
                className={`${s.atual ? 'fill-emerald-400' : 'fill-emerald-400/50'} transition-all duration-700 ease-out`} style={{ transitionDelay: `${i * 40 + 60}ms` }} />
            </g>
          ))}
          {metaR && <polyline points={metaR} className="fill-none stroke-indigo-200" strokeWidth="1.5" strokeDasharray="1 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {metaF && <polyline points={metaF} className="fill-none stroke-emerald-200" strokeWidth="1.5" strokeDasharray="1 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        </svg>
        {semanas.map((s, i) => (
          <span key={s.semana} className="absolute top-0 bottom-0 cursor-help" style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%` }}
            title={`Semana de ${s.rotulo}: ${s.reunioes} reuniões marcadas${s.metaReunioes ? ` (meta ${s.metaReunioes})` : ''}, ${s.fechamentos} fechamentos${s.metaFechamentos ? ` (meta ${s.metaFechamentos})` : ''}`} />
        ))}
      </div>
      <div className="flex">
        {semanas.map(s => (
          <span key={s.semana} className={`flex-1 text-center text-[10px] tabular-nums ${s.atual ? 'text-indigo-300' : 'text-slate-500'}`}>{s.rotulo}</span>
        ))}
      </div>
      <Legenda itens={[
        { cor: 'bg-indigo-400', label: 'reuniões marcadas' },
        { cor: 'bg-emerald-400', label: 'fechamentos' },
        { cor: 'border-slate-300', label: 'meta da semana', tracejado: true },
      ]} />
    </div>
  )
}
