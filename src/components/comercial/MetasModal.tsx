import { useState } from 'react'
import { Target, Loader2, Copy } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmMetaMes, CrmMetaSemana, CrmProfile } from '../../lib/types'
import { addDias, fmtDataBR } from '../crm/constants'
import Modal from '../crm/Modal'
import { CAMPOS_META, METRICAS_META, type CampoMeta } from './metas'
import { inputCls, rotuloCls } from './ui'

type Linha = Record<CampoMeta, string>
const EQUIPE = 'equipe'

const vazia = (): Linha => Object.fromEntries(CAMPOS_META.map(c => [c, ''])) as Linha

function paraForm(m: CrmMetaSemana | undefined): Linha {
  if (!m) return vazia()
  return Object.fromEntries(CAMPOS_META.map(c => [c, m[c] ? String(Number(m[c])) : ''])) as Linha
}

const preenchida = (l: Linha) => CAMPOS_META.some(c => l[c].trim() !== '')

/** Admin define a meta da semana (por pessoa e, se quiser, da equipe) e a do mês. */
export default function MetasModal({ semana, mes, profiles, metas, metaMes, onClose, onSaved }: {
  semana:   string
  mes:      string
  profiles: CrmProfile[]
  metas:    CrmMetaSemana[]
  metaMes:  CrmMetaMes | null
  onClose:  () => void
  onSaved:  () => void
}) {
  const gerais = metas.filter(m => !m.segmento_id)
  const colunas = [{ id: EQUIPE, nome: 'Equipe' }, ...profiles.map(p => ({ id: p.id, nome: p.full_name?.trim() || 'Sem nome' }))]

  const inicial = (): Record<string, Linha> => Object.fromEntries(colunas.map(c => [
    c.id, paraForm(gerais.find(m => (c.id === EQUIPE ? !m.responsavel_id : m.responsavel_id === c.id))),
  ]))

  const [form, setForm]         = useState<Record<string, Linha>>(inicial)
  const [mesForm, setMesForm]   = useState({
    clientes_novos:       String(metaMes?.clientes_novos ?? 10),
    faturamento_projetos: String(Number(metaMes?.faturamento_projetos ?? 15000)),
    mrr_novo:             String(Number(metaMes?.mrr_novo ?? 2000)),
  })
  const [salvando, setSalvando] = useState(false)
  const [copiando, setCopiando] = useState(false)
  const [erro, setErro]         = useState('')

  function set(col: string, campo: CampoMeta, v: string) {
    setForm(cur => ({ ...cur, [col]: { ...cur[col], [campo]: v.replace(/[^\d.,]/g, '') } }))
  }

  async function copiarAnterior() {
    setCopiando(true)
    const { data } = await supabase.from('crm_metas_semana').select('*')
      .eq('semana_inicio', addDias(semana, -7)).is('segmento_id', null)
    const anteriores = (data ?? []) as CrmMetaSemana[]
    setCopiando(false)
    if (anteriores.length === 0) { setErro('A semana anterior não tem meta cadastrada.'); return }
    setErro('')
    setForm(Object.fromEntries(colunas.map(c => [
      c.id, paraForm(anteriores.find(m => (c.id === EQUIPE ? !m.responsavel_id : m.responsavel_id === c.id))),
    ])))
  }

  const num = (v: string) => Number(v.replace(',', '.')) || 0

  async function salvar() {
    setSalvando(true)
    setErro('')
    for (const c of colunas) {
      const linha = form[c.id]
      const resp = c.id === EQUIPE ? null : c.id
      const existente = gerais.find(m => (resp ? m.responsavel_id === resp : !m.responsavel_id))
      if (!preenchida(linha)) {
        // Coluna vazia: sem meta (para a equipe, volta a valer a soma das individuais)
        if (existente) await supabase.from('crm_metas_semana').delete().eq('id', existente.id)
        continue
      }
      const payload = {
        semana_inicio: semana, responsavel_id: resp, segmento_id: null,
        ...Object.fromEntries(CAMPOS_META.map(k => [k, k === 'ticket_medio_min' && !linha[k].trim() ? 1500 : num(linha[k])])),
      }
      const { error } = existente
        ? await supabase.from('crm_metas_semana').update(payload).eq('id', existente.id)
        : await supabase.from('crm_metas_semana').insert(payload)
      if (error) { setErro(`Erro ao salvar a meta de ${c.nome}: ${error.message}`); setSalvando(false); return }
    }
    const { error: errMes } = await supabase.from('crm_metas_mes').upsert({
      mes,
      clientes_novos:       Math.round(num(mesForm.clientes_novos)),
      faturamento_projetos: num(mesForm.faturamento_projetos),
      mrr_novo:             num(mesForm.mrr_novo),
    }, { onConflict: 'mes' })
    setSalvando(false)
    if (errMes) { setErro('Erro ao salvar a meta do mês: ' + errMes.message); return }
    onSaved()
  }

  const celCls = `${inputCls} !px-2 !py-1.5 text-right tabular-nums`

  return (
    <Modal titulo="Metas" Icon={Target} largura="max-w-5xl" onClose={onClose}
      subtitulo={`Semana de ${fmtDataBR(semana)} a ${fmtDataBR(addDias(semana, 6))}`}>
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <p className={rotuloCls + ' !mb-0'}>Meta da semana</p>
            <span className="flex-1" />
            <button onClick={copiarAnterior} disabled={copiando}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-slate-300 text-[11px] hover:text-white disabled:opacity-60">
              {copiando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Copy className="w-3 h-3" />} Copiar da semana anterior
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 text-[11px]">
                  <th className="text-left font-medium py-2 pr-3">Métrica</th>
                  {colunas.map(c => (
                    <th key={c.id} className={`font-medium py-2 px-1 min-w-[90px] text-right ${c.id === EQUIPE ? 'text-indigo-300' : ''}`}>{c.nome}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {METRICAS_META.map(mt => (
                  <tr key={mt.campo} className="border-t border-white/[0.05]">
                    <td className="py-1.5 pr-3 text-slate-300 whitespace-nowrap">
                      {mt.label}{mt.moeda && <span className="text-slate-600"> (R${mt.minimo ? ', mínimo' : ''})</span>}
                    </td>
                    {colunas.map(c => (
                      <td key={c.id} className="py-1 px-1">
                        <input className={celCls} inputMode="decimal" value={form[c.id][mt.campo]}
                          placeholder={c.id === EQUIPE ? 'soma' : '—'}
                          onChange={e => set(c.id, mt.campo, e.target.value)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-slate-500 text-[11px]">
            Deixe a coluna Equipe vazia para ela ser a soma das metas individuais. Coluna toda vazia = sem meta.
          </p>
        </div>

        <div className="space-y-2">
          <p className={rotuloCls}>Meta do mês</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Campo rotulo="Clientes novos" valor={mesForm.clientes_novos}
              onChange={v => setMesForm({ ...mesForm, clientes_novos: v })} />
            <Campo rotulo="Faturamento de projetos (R$)" valor={mesForm.faturamento_projetos}
              onChange={v => setMesForm({ ...mesForm, faturamento_projetos: v })} />
            <Campo rotulo="MRR novo (R$)" valor={mesForm.mrr_novo}
              onChange={v => setMesForm({ ...mesForm, mrr_novo: v })} />
          </div>
        </div>

        {erro && <p className="text-red-300 text-xs">{erro}</p>}

        <div className="flex gap-3">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-sm font-medium hover:bg-white/10 transition-colors">
            Cancelar
          </button>
          <button onClick={salvar} disabled={salvando}
            className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2">
            {salvando && <Loader2 className="w-4 h-4 animate-spin" />} Salvar metas
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Campo({ rotulo, valor, onChange }: { rotulo: string; valor: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="block text-[11px] text-slate-400 mb-1">{rotulo}</label>
      <input className={inputCls} inputMode="decimal" value={valor} onChange={e => onChange(e.target.value.replace(/[^\d.,]/g, ''))} />
    </div>
  )
}
