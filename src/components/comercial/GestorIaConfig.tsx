import { useEffect, useState } from 'react'
import { Sparkles, Save, Loader2, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmProfile } from '../../lib/types'

/** Configurações › quem recebe o briefing e as tarefas do gestor IA.
    Some enquanto a migration 050 não rodou. */
export default function GestorIaConfig() {
  const [ok, setOk]             = useState(false)
  const [profiles, setProfiles] = useState<CrmProfile[]>([])
  const [salvos, setSalvos]     = useState<string[]>([])
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg]           = useState<{ ok: boolean; texto: string } | null>(null)

  useEffect(() => {
    let vivo = true
    Promise.all([
      supabase.from('app_settings').select('gestor_ia_usuarios').eq('id', 1).maybeSingle(),
      supabase.from('nexla_profiles').select('id, full_name, role').order('full_name'),
    ]).then(([cfg, pf]) => {
      if (!vivo || cfg.error) return
      const ids = ((cfg.data?.gestor_ia_usuarios ?? []) as string[])
      setOk(true)
      setSalvos(ids)
      setMarcados(new Set(ids))
      setProfiles((pf.data ?? []) as CrmProfile[])
    })
    return () => { vivo = false }
  }, [])

  function alternar(id: string) {
    setMsg(null)
    setMarcados(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  async function salvar() {
    setSalvando(true)
    const ids = [...marcados]
    const { error } = await supabase.from('app_settings').update({ gestor_ia_usuarios: ids }).eq('id', 1)
    setSalvando(false)
    if (error) { setMsg({ ok: false, texto: 'Erro ao salvar: ' + error.message }); return }
    setSalvos(ids)
    setMsg({ ok: true, texto: 'Usuários do gestor IA salvos.' })
  }

  if (!ok) return null
  const mudou = salvos.length !== marcados.size || salvos.some(id => !marcados.has(id))

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-5 py-4 space-y-3">
      <div className="flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-violet-400" />
        <p className="text-white text-sm font-semibold">Gestor comercial IA</p>
      </div>
      <p className="text-slate-400 text-xs">
        Quem recebe o briefing do dia e as tarefas do gestor IA. Só essas pessoas veem o briefing no Painel e as
        prioridades na tela Hoje; tarefa para qualquer outra pessoa é recusada pelo banco.
      </p>
      <div className="flex flex-wrap gap-2">
        {profiles.map(p => {
          const on = marcados.has(p.id)
          return (
            <button key={p.id} onClick={() => alternar(p.id)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium ring-1 transition-colors ${
                on ? 'bg-violet-500/15 text-violet-200 ring-violet-500/30' : 'text-slate-400 ring-white/[0.08] hover:text-white'}`}>
              <span className={`w-3 h-3 rounded border ${on ? 'bg-violet-400 border-violet-400' : 'border-slate-500'}`} />
              {p.full_name?.trim() || 'Sem nome'}
              <span className="text-[10px] text-slate-500">{p.role === 'admin' ? 'admin' : 'operador'}</span>
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-3">
        <button onClick={salvar} disabled={salvando || !mudou}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 disabled:opacity-50 text-white text-xs font-semibold">
          {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Salvar
        </button>
        {msg && (
          <p className={`text-[11px] inline-flex items-center gap-1 ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>
            {msg.ok && <CheckCircle2 className="w-3 h-3" />}{msg.texto}
          </p>
        )}
      </div>
    </div>
  )
}
