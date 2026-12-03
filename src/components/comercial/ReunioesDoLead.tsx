import { useCallback, useEffect, useState } from 'react'
import { CalendarPlus, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmReuniao, CrmReuniaoFormato } from '../../lib/types'
import { addDias, fmtDataBR, hojeISO } from '../crm/constants'
import type { ContextoResultado, Mudancas, Responsavel } from './fluxo'
import { FORMATOS, criarReuniao, reunioesDisponivel } from './reunioes'
import ReuniaoCard from './ReuniaoCard'
import { inputCls, selectCls } from './ui'

/** Bloco "Reuniões" do painel do lead: lista com status e o botão de marcar. Some se a 047 não rodou. */
export default function ReunioesDoLead({ lead, ctx, mensagemConfirmacao, onMudancas }: {
  lead: CrmLead
  ctx:  ContextoResultado & { responsavel: Responsavel }
  mensagemConfirmacao: (dia: string, hora: string) => string
  onMudancas: (m: Mudancas) => void
}) {
  const [ok, setOk]             = useState(false)
  const [reunioes, setReunioes] = useState<CrmReuniao[]>([])
  const [form, setForm]         = useState<{ data: string; hora: string; formato: CrmReuniaoFormato } | null>(null)
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    if (!(await reunioesDisponivel())) { setOk(false); return }
    setOk(true)
    const { data } = await supabase.from('crm_reunioes').select('*')
      .eq('lead_id', lead.id).order('data_hora', { ascending: false })
    setReunioes((data ?? []) as CrmReuniao[])
  }, [lead.id])

  useEffect(() => { carregar() }, [carregar])

  function aplicar(m: Mudancas) {
    onMudancas(m)
    carregar()
  }

  async function marcar() {
    if (!form) return
    setSalvando(true)
    const m = await criarReuniao(lead, ctx, {
      ...form, mensagemConfirmacao: mensagemConfirmacao(fmtDataBR(form.data), form.hora),
    })
    setSalvando(false)
    setForm(null)
    aplicar(m)
  }

  if (!ok) return null
  const temAgendada = reunioes.some(r => r.status === 'agendada')

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500">Reuniões</p>
        {!form && lead.status === 'aberto' && (
          <button onClick={() => setForm({ data: addDias(hojeISO(), 1), hora: '09:00', formato: 'presencial' })}
            className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200">
            <CalendarPlus className="w-3 h-3" /> {temAgendada ? 'Outra reunião' : 'Marcar reunião'}
          </button>
        )}
      </div>

      {form && (
        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-3 space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input type="date" className={inputCls} value={form.data} min={hojeISO()}
              onChange={e => setForm({ ...form, data: e.target.value })} />
            <input type="time" className={inputCls} value={form.hora}
              onChange={e => setForm({ ...form, hora: e.target.value })} />
            <select className={`${selectCls} col-span-2 sm:col-span-1`} value={form.formato}
              onChange={e => setForm({ ...form, formato: e.target.value as CrmReuniaoFormato })}>
              {FORMATOS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </div>
          <p className="text-slate-500 text-[10px]">Cria as confirmações da véspera e de 2 horas antes e move para "Reunião marcada".</p>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setForm(null)} className="px-3 py-1.5 rounded-lg text-slate-400 text-[11px] hover:text-white">Cancelar</button>
            <button onClick={marcar} disabled={salvando || !form.data || !form.hora}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-[11px] font-semibold">
              {salvando && <Loader2 className="w-3 h-3 animate-spin" />} Marcar
            </button>
          </div>
        </div>
      )}

      {reunioes.length === 0 && !form && <p className="text-slate-600 text-[11px]">Nenhuma reunião ainda.</p>}
      {reunioes.map(r => (
        <ReuniaoCard key={r.id} reuniao={r} lead={lead} ctx={ctx}
          mensagemConfirmacao={mensagemConfirmacao} onMudancas={aplicar} />
      ))}
    </div>
  )
}
