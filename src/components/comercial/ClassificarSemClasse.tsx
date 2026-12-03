import { useState } from 'react'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import type { CrmClasse } from '../../lib/types'
import { CLASSES } from './constants'

export interface ItemSemClasse {
  key:      string
  nome:     string
  empresa?: string | null
  cidade?:  string | null
}

/** Aviso "N leads sem classe: vão sem visita" com atalho para classificar antes de confirmar. */
export default function ClassificarSemClasse({ itens, onClassificar, salvando }: {
  itens:         ItemSemClasse[]
  onClassificar: (keys: string[], classe: CrmClasse) => void
  salvando?:     boolean
}) {
  const [aberto, setAberto] = useState(false)
  if (itens.length === 0) return null

  return (
    <div className="rounded-2xl bg-amber-500/[0.06] border border-amber-500/20">
      <button onClick={() => setAberto(a => !a)}
        className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="flex-1 text-amber-100 text-xs">
          <span className="font-semibold">{itens.length} lead{itens.length > 1 ? 's' : ''} sem classe:</span>{' '}
          vão sem visita (tratados como B).
        </span>
        <span className="text-amber-300 text-[11px] font-medium">Classificar agora</span>
        <ChevronDown className={`w-3.5 h-3.5 text-amber-300 transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>

      {aberto && (
        <div className="px-4 pb-3 space-y-2">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            Todos como:
            {CLASSES.map(c => (
              <button key={c} disabled={salvando} onClick={() => onClassificar(itens.map(i => i.key), c)}
                className="w-7 h-6 rounded-lg bg-white/[0.05] ring-1 ring-white/10 text-slate-200 font-semibold hover:bg-indigo-500/20 hover:ring-indigo-500/40 disabled:opacity-50 transition-colors">
                {c}
              </button>
            ))}
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
            {itens.map(i => (
              <div key={i.key} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.02]">
                <div className="flex-1 min-w-0">
                  <p className="text-slate-200 text-xs truncate">{i.nome}</p>
                  {(i.empresa || i.cidade) && (
                    <p className="text-slate-500 text-[10px] truncate">{[i.empresa, i.cidade].filter(Boolean).join(' · ')}</p>
                  )}
                </div>
                {CLASSES.map(c => (
                  <button key={c} disabled={salvando} onClick={() => onClassificar([i.key], c)}
                    className="w-7 h-6 rounded-lg bg-white/[0.04] ring-1 ring-white/[0.08] text-slate-300 text-[11px] font-semibold hover:bg-indigo-500/20 hover:text-white disabled:opacity-50 transition-colors">
                    {c}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
