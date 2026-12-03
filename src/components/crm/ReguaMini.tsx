import { Check, Minus } from 'lucide-react'
import type { CrmTask } from '../../lib/types'
import { canalOf, labelDia, diasAte, fmtDataBR, cancelada } from './constants'

/** A régua do lead em quadradinhos — usada no card do funil e na tela Hoje. */
export default function ReguaMini({ toques, onToggle, destaqueId }: {
  toques:      CrmTask[]
  onToggle?:   (t: CrmTask, concluida: boolean) => void
  /** Toque que está sendo executado agora (fica com anel). */
  destaqueId?: string
}) {
  const ativos  = toques.filter(t => !cancelada(t))
  const feitos  = ativos.filter(t => t.concluida).length
  const proximo = ativos.find(t => !t.concluida)
  const dProx   = proximo ? diasAte(proximo.due_date) : null
  const saiu    = toques.some(cancelada)

  const resumo = !proximo
    ? saiu ? { texto: 'saiu da cadência', cor: 'text-slate-500' } : { texto: 'régua concluída', cor: 'text-emerald-400/80' }
    : dProx === null  ? { texto: `${canalOf(proximo.canal).label} sem data`, cor: 'text-slate-500' }
    : dProx < 0       ? { texto: `${canalOf(proximo.canal).label} · ${Math.abs(dProx)}d atrasado`, cor: 'text-red-300' }
    : dProx === 0     ? { texto: `${canalOf(proximo.canal).label} hoje`, cor: 'text-amber-300' }
    : dProx === 1     ? { texto: `${canalOf(proximo.canal).label} amanhã`, cor: 'text-slate-400' }
    :                   { texto: `${canalOf(proximo.canal).label} em ${dProx}d`, cor: 'text-slate-500' }

  return (
    <div className="flex items-center gap-2 mt-2.5">
      <div className="flex items-center gap-1 flex-wrap">
        {toques.map(t => {
          const canal    = canalOf(t.canal)
          const d        = diasAte(t.due_date)
          const cancel   = cancelada(t)
          const atrasado = !t.concluida && d !== null && d < 0
          const ehHoje   = !t.concluida && d === 0
          const estado   = cancel ? 'cancelado' : t.concluida ? 'feito' : atrasado ? 'atrasado' : ehHoje ? 'hoje' : 'pendente'
          const naoAtendeu = t.resultado === 'nao_atendeu'

          return (
            <button key={t.id}
              disabled={!onToggle || cancel}
              onMouseDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onToggle?.(t, !t.concluida) }}
              title={`${labelDia(t.dia_offset)} · ${canal.label} — ${t.titulo}`
                + (t.due_date ? ` (${fmtDataBR(t.due_date)})` : '')
                + (cancel ? ' · cancelado (saiu da cadência)'
                  : t.concluida ? (naoAtendeu ? ' · não atendeu' : ' · feito')
                  : atrasado ? ` · ${Math.abs(d!)}d atrasado` : '')
                + (onToggle && !cancel ? `\nClique para marcar como ${t.concluida ? 'não feito' : 'feito'}` : '')}
              className={`w-3.5 h-3.5 rounded-[5px] border flex items-center justify-center transition-all
                ${onToggle && !cancel ? 'hover:scale-125' : 'cursor-default'}
                ${destaqueId === t.id ? 'ring-2 ring-indigo-400 ring-offset-1 ring-offset-slate-900' : ''}
                ${estado === 'feito'     ? (naoAtendeu ? 'bg-amber-500/70 border-amber-400' : 'bg-emerald-500 border-emerald-400')
                : estado === 'cancelado' ? 'bg-white/[0.02] border-white/10'
                : estado === 'atrasado'  ? 'bg-red-500/25 border-red-500'
                : estado === 'hoje'      ? 'bg-amber-500/25 border-amber-400'
                : 'bg-white/[0.02]'}`}
              style={estado === 'pendente' ? { borderColor: `${canal.hex}66` } : undefined}>
              {estado === 'feito'     && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
              {estado === 'cancelado' && <Minus className="w-2.5 h-2.5 text-slate-600" strokeWidth={3} />}
              {estado === 'atrasado'  && <span className="text-red-300 text-[8px] font-bold leading-none">!</span>}
            </button>
          )
        })}
      </div>
      <span className="text-[10px] text-slate-500 tabular-nums shrink-0">{feitos}/{ativos.length}</span>
      <span className={`text-[10px] truncate ml-auto ${resumo.cor}`}>{resumo.texto}</span>
    </div>
  )
}
