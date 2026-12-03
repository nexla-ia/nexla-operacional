import { useMemo, useState } from 'react'
import type { CrmCadenceStep, CrmSegment } from '../../lib/types'
import { addDias, canalOf } from '../crm/constants'
import { diaSemana, proximaTerca } from './dados'
import { filtroCls } from './ui'

interface DiaDoLote {
  offset: number
  semana: number
  dia:    string
  passos: CrmCadenceStep[]
}

/** "Preparação: seguir e curtir 2 posts" → "Preparação" (o cartão é um lembrete curto). */
const curto = (titulo: string) => titulo.split(/[:(]/)[0].trim() || titulo

const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Os passos da régua agrupados por dia, com disparo numa terça (D0). */
function diasDoLote(passos: CrmCadenceStep[]): DiaDoLote[] {
  const terca = proximaTerca()
  const porOffset = new Map<number, CrmCadenceStep[]>()
  for (const p of [...passos].sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao)) {
    porOffset.set(p.dia_offset, [...(porOffset.get(p.dia_offset) ?? []), p])
  }
  return [...porOffset.entries()].map(([offset, ps]) => ({
    offset,
    // A semana começa na segunda (D-1) do disparo
    semana: Math.floor((offset + 1) / 7) + 1,
    dia:    maiuscula(diaSemana(addDias(terca, offset))),
    passos: ps,
  }))
}

/**
 * A semana-tipo do lote, gerada da régua padrão do segmento (não fixa no código).
 * Com mais de um segmento ativo com régua, dá para trocar o segmento.
 */
export default function SemanaDoLote({ segmentos, passos }: { segmentos: CrmSegment[]; passos: CrmCadenceStep[] }) {
  const comRegua = useMemo(
    () => segmentos.filter(s => s.cadence_id && passos.some(p => p.cadence_id === s.cadence_id))
      .sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome)),
    [segmentos, passos],
  )
  const [segId, setSegId] = useState<string | null>(null)
  const seg = comRegua.find(s => s.id === segId) ?? comRegua[0] ?? null

  if (!seg) {
    return <p className="text-slate-500 text-[11px]">Escolha a régua padrão de um segmento (Comercial › Segmentos) para ver a semana do lote.</p>
  }

  const dias = diasDoLote(passos.filter(p => p.cadence_id === seg.cadence_id))
  const semanas = [...new Set(dias.map(d => d.semana))]

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500 flex-1">
          A semana do lote · disparo na terça
        </p>
        {comRegua.length > 1 && (
          <select value={seg.id} onChange={e => setSegId(e.target.value)} className={`${filtroCls} py-1`}>
            {comRegua.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        )}
      </div>
      <div className="space-y-1.5">
        {semanas.map(n => (
          <div key={n} className="flex flex-wrap items-center gap-1.5">
            <span className="w-16 text-slate-500 text-[10px] shrink-0">Semana {n}</span>
            {dias.filter(d => d.semana === n).map(d => (
              <span key={d.offset}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[11px]">
                <span className="text-indigo-300 font-semibold">{d.dia}</span>
                {d.passos.map((p, i) => {
                  const c = canalOf(p.canal)
                  return (
                    <span key={p.id} className="inline-flex items-center gap-1 text-slate-300" title={p.titulo}>
                      {i > 0 && <span className="text-slate-600">+</span>}
                      <c.Icon className="w-3 h-3" style={{ color: c.hex }} />
                      {curto(p.titulo).toLowerCase()}
                      {p.somente_classes?.length ? <span className="text-slate-500">(classe {p.somente_classes.join('/')})</span> : null}
                    </span>
                  )
                })}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
