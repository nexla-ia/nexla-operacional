// "Adicionar leads" no detalhe do lote: importa mais uma planilha e coloca os
// leads novos no lote, com os toques da régua. Se o lote já começou, os novos
// entram na régua a partir de hoje (sem nascer com toque atrasado).

import { useEffect, useMemo, useState } from 'react'
import { Loader2, UserPlus, AlertTriangle, CalendarDays } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmLead, CrmLote, CrmSegment, CrmCadenceStep, CrmProfile, CrmTask, CrmStage, CrmFunnel, CrmClasse } from '../../lib/types'
import { addDias, fmtDataBR } from '../crm/constants'
import Modal from '../crm/Modal'
import ImportarModal from '../crm/ImportarModal'
import { LIMITE_LOTE } from './constants'
import {
  buscarTodos, colocarNoLote, diaSemana, garantirFunilProspeccao, inicioParaNovos, passoValeParaClasse, type Eu,
} from './dados'
import ClassificarSemClasse from './ClassificarSemClasse'

export default function AdicionarLeadsLote({ lote, segmentos, passos, profiles, me, noLote, onClose, onAdicionados }: {
  lote:      CrmLote
  segmentos: CrmSegment[]
  /** Passos da régua do lote. */
  passos:    CrmCadenceStep[]
  profiles:  CrmProfile[]
  me:        Eu | null
  /** Quantos leads o lote já tem. */
  noLote:    number
  onClose:   () => void
  onAdicionados: (leads: CrmLead[], tarefas: CrmTask[]) => void
}) {
  const [base, setBase]       = useState<CrmLead[] | null>(null)
  const [prosp, setProsp]     = useState<{ funil: CrmFunnel; stages: CrmStage[] } | null>(null)
  const [novos, setNovos]     = useState<CrmLead[]>([])
  const [etapa, setEtapa]     = useState<'importar' | 'confirmar'>('importar')
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [classificando, setClassificando] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro]       = useState('')

  useEffect(() => {
    Promise.all([
      garantirFunilProspeccao(),
      buscarTodos<CrmLead>((de, ate) => supabase.from('crm_leads').select('*').order('id').range(de, ate)),
    ]).then(([p, ld]) => {
      if (!p) setErro('Não consegui abrir o funil Prospecção.')
      setProsp(p)
      setBase(ld.data)
    })
  }, [])

  const inicio   = inicioParaNovos(lote, passos)
  const atrasou  = inicio !== lote.data_disparo
  const escolhidos = useMemo(() => novos.filter(l => marcados.has(l.id)), [novos, marcados])
  const semClasse  = escolhidos.filter(l => !l.classe)
  const toques = escolhidos.reduce((s, l) => s + passos.filter(p => passoValeParaClasse(p, l.classe)).length, 0)
  const primeiro = passos.length ? addDias(inicio, Math.min(...passos.map(p => p.dia_offset))) : inicio
  const resp = profiles.find(p => p.id === lote.responsavel_id) ?? null

  async function classificar(ids: string[], classe: CrmClasse) {
    setClassificando(true)
    const { error } = await supabase.from('crm_leads').update({ classe }).in('id', ids)
    if (error) setErro('Erro ao classificar: ' + error.message)
    else setNovos(cur => cur.map(l => (ids.includes(l.id) ? { ...l, classe } : l)))
    setClassificando(false)
  }

  async function adicionar() {
    if (!prosp || escolhidos.length === 0 || salvando) return
    setSalvando(true); setErro('')
    const r = await colocarNoLote({
      lote, leads: escolhidos, passos, prosp,
      resp: { id: lote.responsavel_id, nome: resp?.full_name ?? null }, autor: me?.nome ?? null,
      historico: `Entrou no lote "${lote.nome}" · começa a régua ${diaSemana(inicio)} ${fmtDataBR(inicio)}`,
      inicio,
    })
    if (r.erro) { setErro('Erro: ' + r.erro); setSalvando(false); return }
    const ids = escolhidos.map(l => l.id)
    const atualizados: CrmLead[] = []
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('crm_leads').select('*').in('id', ids.slice(i, i + 100))
      atualizados.push(...((data ?? []) as CrmLead[]))
    }
    setSalvando(false)
    onAdicionados(atualizados, r.tarefas)
  }

  if (!base || !prosp) {
    return (
      <Modal titulo="Adicionar leads ao lote" Icon={UserPlus} onClose={onClose}>
        {erro
          ? <p className="text-red-300 text-xs">{erro}</p>
          : <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 text-indigo-400 animate-spin" /></div>}
      </Modal>
    )
  }

  if (etapa === 'importar') {
    return (
      <ImportarModal
        funilId={prosp.funil.id}
        stages={prosp.stages}
        profiles={profiles}
        cadences={[]}
        leads={base}
        me={me}
        comercialOk
        segmentos={segmentos}
        modoLote={{ segmentoId: lote.segmento_id }}
        onImported={async criados => {
          setNovos(cur => [...cur, ...criados])
          setMarcados(cur => { const n = new Set(cur); for (const l of criados) n.add(l.id); return n })
        }}
        onClose={() => (novos.length ? setEtapa('confirmar') : onClose())}
      />
    )
  }

  const total = noLote + escolhidos.length

  return (
    <Modal titulo={`Adicionar ao lote "${lote.nome}"`} Icon={UserPlus} largura="max-w-2xl"
      subtitulo={`${novos.length} lead(s) importados da planilha`} onClose={onClose}>
      <div className="space-y-4">
        {erro && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
          </div>
        )}

        <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-indigo-500/[0.06] border border-indigo-500/20 text-xs text-slate-200">
          <CalendarDays className="w-4 h-4 text-indigo-300 shrink-0 mt-px" />
          <p>
            {atrasou
              ? <>O lote já começou ({fmtDataBR(lote.data_disparo)}). Os novos entram na régua a partir de hoje:
                  primeiro toque {diaSemana(primeiro)} {fmtDataBR(primeiro)}, sem toque atrasado.</>
              : <>Os novos seguem o mesmo calendário do lote: disparo {diaSemana(lote.data_disparo)} {fmtDataBR(lote.data_disparo)}.</>}
            {' '}{toques} toque(s) no total{resp?.full_name ? `, responsável ${resp.full_name}` : ''}.
          </p>
        </div>

        {total > LIMITE_LOTE && (
          <p className="flex items-start gap-2 text-amber-300 text-xs">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
            O lote fica com {total} leads: acima de {LIMITE_LOTE} por dia aumenta o risco de bloqueio do número.
          </p>
        )}

        <ClassificarSemClasse salvando={classificando} onClassificar={classificar}
          itens={semClasse.map(l => ({ key: l.id, nome: l.nome, empresa: l.empresa, cidade: l.cidade }))} />

        <div className="max-h-72 overflow-y-auto rounded-xl border border-white/[0.06] divide-y divide-white/[0.04]">
          {novos.map(l => (
            <label key={l.id} className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-white/[0.02]">
              <input type="checkbox" className="accent-indigo-500" checked={marcados.has(l.id)}
                onChange={() => setMarcados(cur => { const n = new Set(cur); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n })} />
              <span className="flex-1 min-w-0 truncate text-slate-200">{l.nome}</span>
              <span className="text-slate-500 truncate max-w-[140px]">{l.cidade ?? ''}</span>
              <span className="w-5 text-center text-slate-400">{l.classe ?? '–'}</span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <p className="text-slate-500 text-[11px] flex-1 min-w-[180px]">
            Os desmarcados ficam na base, sem lote.
          </p>
          <button onClick={onClose} disabled={salvando}
            className="px-4 py-2 rounded-xl text-slate-300 text-xs hover:text-white">
            Deixar todos na base
          </button>
          <button onClick={adicionar} disabled={salvando || escolhidos.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-xs font-semibold">
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
            Adicionar {escolhidos.length} ao lote
          </button>
        </div>
      </div>
    </Modal>
  )
}
