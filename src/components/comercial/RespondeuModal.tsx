import { useState } from 'react'
import { Reply, Loader2, CalendarPlus } from 'lucide-react'
import type { CrmLead } from '../../lib/types'
import { addDias, hojeISO } from '../crm/constants'
import Modal from '../crm/Modal'

const inputCls = `w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-xs
  placeholder-slate-500 focus:outline-none focus:border-indigo-500/40 transition-colors`
const selectCls = `${inputCls} [&>option]:bg-slate-900 cursor-pointer`
const rotuloCls = 'block text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1.5'

export interface RespostaForm {
  texto:   string
  reuniao: { data: string; hora: string; formato: 'presencial' | 'video' | 'telefone' } | null
}

/** "Respondeu": registra o que o lead disse e, se já deu, marca a reunião. */
export default function RespondeuModal({ lead, onClose, onConfirm }: {
  lead:      CrmLead
  onClose:   () => void
  onConfirm: (r: RespostaForm) => Promise<void>
}) {
  const [texto, setTexto]       = useState('')
  const [marcar, setMarcar]     = useState(false)
  const [data, setData]         = useState(addDias(hojeISO(), 1))
  const [hora, setHora]         = useState('09:00')
  const [formato, setFormato]   = useState<'presencial' | 'video' | 'telefone'>('presencial')
  const [salvando, setSalvando] = useState(false)

  async function confirmar() {
    setSalvando(true)
    await onConfirm({ texto, reuniao: marcar && data && hora ? { data, hora, formato } : null })
    setSalvando(false)
  }

  return (
    <Modal titulo="Respondeu" Icon={Reply} tone="emerald" largura="max-w-lg"
      subtitulo={`${lead.nome}${lead.empresa ? ` · ${lead.empresa}` : ''} — sai da cadência`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className={rotuloCls}>O que o lead disse (opcional)</label>
          <textarea autoFocus value={texto} onChange={e => setTexto(e.target.value)} rows={3}
            placeholder="Ex.: Quer ver a demo, prefere de manhã"
            className={`${inputCls} resize-none`} />
        </div>

        <label className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] cursor-pointer">
          <input type="checkbox" checked={marcar} onChange={e => setMarcar(e.target.checked)} className="w-4 h-4 accent-emerald-500" />
          <CalendarPlus className="w-4 h-4 text-emerald-400" />
          <span className="text-slate-200 text-xs">Já marcar a reunião</span>
        </label>

        {marcar && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className={rotuloCls}>Dia</label>
              <input type="date" className={inputCls} value={data} min={hojeISO()} onChange={e => setData(e.target.value)} />
            </div>
            <div>
              <label className={rotuloCls}>Hora</label>
              <input type="time" className={inputCls} value={hora} onChange={e => setHora(e.target.value)} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className={rotuloCls}>Formato</label>
              <select className={selectCls} value={formato} onChange={e => setFormato(e.target.value as typeof formato)}>
                <option value="presencial">Presencial</option>
                <option value="video">Vídeo</option>
                <option value="telefone">Telefone</option>
              </select>
            </div>
            <p className="col-span-2 sm:col-span-3 text-slate-500 text-[11px]">
              Cria a reunião na agenda e as confirmações da véspera e de 2 horas antes.
            </p>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-sm font-medium hover:bg-white/10 transition-colors">
            Cancelar
          </button>
          <button onClick={confirmar} disabled={salvando}
            className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2">
            {salvando && <Loader2 className="w-4 h-4 animate-spin" />}
            {marcar ? 'Salvar e marcar reunião' : 'Salvar resposta'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
