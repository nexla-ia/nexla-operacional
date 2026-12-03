import { useEffect, useState } from 'react'
import { Search, Save, Loader2, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { usoHoje } from './buscadorApi'

/** Configurações › limite diário de chamadas ao Google Places (Buscador de Leads).
    Some enquanto a migration 049 não rodou. */
export default function LimiteBuscadorConfig() {
  const [ok, setOk]           = useState(false)
  const [limite, setLimite]   = useState('')
  const [usado, setUsado]     = useState<number | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg]         = useState<{ ok: boolean; texto: string } | null>(null)

  useEffect(() => {
    let vivo = true
    Promise.all([
      supabase.from('app_settings').select('buscador_limite_diario').eq('id', 1).maybeSingle(),
      usoHoje(),
    ]).then(([cfg, u]) => {
      if (!vivo || cfg.error) return
      setOk(true)
      setLimite(String(cfg.data?.buscador_limite_diario ?? 200))
      setUsado(u?.usado ?? null)
    })
    return () => { vivo = false }
  }, [])

  async function salvar() {
    const n = Math.round(Number(limite))
    if (!Number.isFinite(n) || n < 0) { setMsg({ ok: false, texto: 'Informe um número válido.' }); return }
    setSalvando(true)
    const { error } = await supabase.from('app_settings').update({ buscador_limite_diario: n }).eq('id', 1)
    setSalvando(false)
    setMsg(error ? { ok: false, texto: 'Erro ao salvar: ' + error.message } : { ok: true, texto: 'Limite salvo.' })
  }

  if (!ok) return null

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-4 space-y-3">
      <div className="flex items-center gap-2">
        <Search className="w-4 h-4 text-indigo-400" />
        <p className="text-white text-sm font-semibold">Buscador de leads</p>
      </div>
      <label className="block text-xs text-slate-300">
        Limite diário de chamadas ao Google Places
        <div className="flex gap-2 mt-1.5">
          <input value={limite} inputMode="numeric" onChange={e => setLimite(e.target.value.replace(/\D/g, ''))}
            className="flex-1 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-sm focus:outline-none focus:border-indigo-500/40" />
          <button onClick={salvar} disabled={salvando}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-xs font-semibold">
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Salvar
          </button>
        </div>
      </label>
      <p className="text-slate-500 text-[11px]">
        Usadas hoje: <span className="text-slate-300 tabular-nums">{usado ?? '—'}</span>. Cada busca (termo) usa até 3 chamadas.
      </p>
      {msg && (
        <p className={`text-[11px] inline-flex items-center gap-1 ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>
          {msg.ok && <CheckCircle2 className="w-3 h-3" />}{msg.texto}
        </p>
      )}
    </div>
  )
}
