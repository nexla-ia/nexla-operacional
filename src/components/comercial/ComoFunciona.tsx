import { useEffect, useState } from 'react'
import { BookOpen, ArrowRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmCadenceStep, CrmSegment } from '../../lib/types'
import Modal from '../crm/Modal'
import { CICLO, GUIAS } from './guias'
import SemanaDoLote from './SemanaDoLote'

/** Modal "Como funciona": o ciclo do Comercial em uma tela, com a semana-tipo do lote. */
export default function ComoFunciona({ comBuscador, onIr, onClose }: {
  comBuscador: boolean
  onIr:        (secao: string) => void
  onClose:     () => void
}) {
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])

  useEffect(() => {
    let vivo = true
    Promise.all([
      supabase.from('crm_segments').select('*').order('nome'),
      supabase.from('crm_cadence_steps').select('*').order('posicao'),
    ]).then(([sg, st]) => {
      if (!vivo) return
      // Sem a migration 044 a consulta falha: o modal só não mostra a semana.
      setSegmentos(sg.error ? [] : (sg.data ?? []) as CrmSegment[])
      setPassos((st.data ?? []) as CrmCadenceStep[])
    })
    return () => { vivo = false }
  }, [])

  const etapas = CICLO.filter(id => comBuscador || id !== 'com-buscador')

  return (
    <Modal titulo="Como funciona o Comercial" subtitulo="Do Google ao contrato, uma semana de cada vez" Icon={BookOpen} onClose={onClose}>
      <div className="space-y-5">
        <ol className="space-y-2">
          {etapas.map((id, i) => {
            const g = GUIAS[id]
            return (
              <li key={id}>
                <button onClick={() => { onIr(id); onClose() }}
                  className="w-full flex items-start gap-3 px-3 py-2.5 rounded-xl bg-white/[0.02] border border-white/[0.06] hover:border-indigo-500/30 text-left transition-colors group">
                  <span className="w-6 h-6 rounded-full bg-indigo-500/20 text-indigo-200 text-[11px] font-bold flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-white text-sm font-semibold">{g.titulo}</span>
                    <span className="block text-slate-400 text-xs">{g.paraQue}</span>
                    <span className="block text-slate-500 text-[11px] mt-0.5">Quando: {g.quando}</span>
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-600 group-hover:text-indigo-300 shrink-0 mt-1" />
                </button>
              </li>
            )
          })}
        </ol>

        <p className="text-slate-400 text-xs">
          O <span className="text-slate-200">Painel</span> mostra se a semana está no ritmo da meta e
          os <span className="text-slate-200">Segmentos</span> guardam o playbook, as mensagens, os planos e a régua de cada nicho.
        </p>

        <div className="rounded-2xl bg-white/[0.02] border border-white/[0.06] p-4">
          <SemanaDoLote segmentos={segmentos} passos={passos} />
        </div>
      </div>
    </Modal>
  )
}
