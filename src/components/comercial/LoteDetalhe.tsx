import { useMemo, useState } from 'react'
import { ArrowLeft, Search, Check, Minus, X as XIcon, Reply, Ban, PauseCircle, Trophy } from 'lucide-react'
import type { CrmLead, CrmLote, CrmTask, CrmCadenceStep, CrmSegment, CrmStage } from '../../lib/types'
import { addDias, canalOf, fmtDataBR, hojeISO, cancelada } from '../crm/constants'
import { normalizarTexto } from '../crm/planilha'
import { labelD } from './constants'
import { diaSemana, statusLote, STATUS_LOTE } from './dados'
import { metricasLote } from './metricas'
import { Numero, inputCls } from './ui'

/** Detalhe do lote: matriz lead × toque e as taxas do lote. */
export default function LoteDetalhe({ lote, segmento, passos, leads, tarefas, stages, onVoltar }: {
  lote:     CrmLote
  segmento: CrmSegment | null
  passos:   CrmCadenceStep[]
  leads:    CrmLead[]
  tarefas:  CrmTask[]
  stages:   CrmStage[]
  onVoltar: () => void
}) {
  const [busca, setBusca] = useState('')
  const hoje = hojeISO()
  const st = STATUS_LOTE[statusLote(lote)]
  const m = metricasLote(leads, tarefas, stages)

  const colunas = useMemo(
    () => [...passos].sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao),
    [passos],
  )

  const porLead = useMemo(() => {
    const mp = new Map<string, Map<string, CrmTask>>()
    for (const t of tarefas) {
      if (!t.step_id) continue
      if (!mp.has(t.lead_id)) mp.set(t.lead_id, new Map())
      mp.get(t.lead_id)!.set(t.step_id, t)
    }
    return mp
  }, [tarefas])

  const linhas = useMemo(() => {
    const q = normalizarTexto(busca)
    return [...leads]
      .filter(l => !q || normalizarTexto(`${l.nome} ${l.empresa ?? ''}`).includes(q))
      .sort((a, b) => a.nome.localeCompare(b.nome))
  }, [leads, busca])

  const stageById = useMemo(() => new Map(stages.map(s => [s.id, s])), [stages])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onVoltar} className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 hover:text-white transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="leading-tight">
          <p className="text-white font-semibold text-sm flex items-center gap-2">
            {lote.nome}
            <span className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${st.chip}`}>{st.label}</span>
          </p>
          <p className="text-slate-400 text-[11px]">
            {segmento?.nome ?? 'Sem segmento'}{lote.cidade ? ` · ${lote.cidade}` : ''} · disparo {diaSemana(lote.data_disparo)} {fmtDataBR(lote.data_disparo)}
          </p>
        </div>
        <div className="flex-1" />
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar lead..." className={`${inputCls} pl-9 w-56`} />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Numero label="Leads" valor={m.leads} />
        <Numero label="Abordados" valor={m.abordados} rodape={`${m.toquesFeitos}/${m.toquesPrevistos} toques feitos`} />
        <Numero label="Resposta" valor={`${m.taxaResposta}%`} cor="text-cyan-300" rodape={`${m.responderam} responderam`} />
        <Numero label="Reunião" valor={`${m.taxaReuniao}%`} cor="text-indigo-200" rodape={`${m.reunioes} das respostas`} />
        <Numero label="Ganhos" valor={m.ganhos} cor="text-emerald-300" rodape={m.pararam ? `${m.pararam} pediram para parar` : undefined} />
        <Numero label="Aderência" valor={`${m.aderencia}%`} rodape="toques feitos no dia previsto" />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="bg-white/[0.03] text-slate-400">
              <th className="text-left px-3 py-2 font-medium sticky left-0 bg-slate-900 min-w-[200px]">Lead</th>
              <th className="px-2 py-2 font-medium">Classe</th>
              {colunas.map(p => {
                const c = canalOf(p.canal)
                const d = addDias(lote.data_disparo, p.dia_offset)
                return (
                  <th key={p.id} className="px-1.5 py-2 font-medium text-center min-w-[44px]" title={`${p.titulo} · ${fmtDataBR(d)}`}>
                    <div className="flex flex-col items-center gap-0.5">
                      <c.Icon className="w-3 h-3" style={{ color: c.hex }} />
                      <span className="font-mono text-slate-300">{labelD(p.dia_offset)}</span>
                      <span className={`text-[9px] ${d === hoje ? 'text-amber-300' : 'text-slate-600'}`}>{diaSemana(d)}</span>
                    </div>
                  </th>
                )
              })}
              <th className="text-left px-3 py-2 font-medium">Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(l => {
              const stage = l.stage_id ? stageById.get(l.stage_id) : null
              return (
                <tr key={l.id} className="border-t border-white/[0.04] hover:bg-white/[0.02]">
                  <td className="px-3 py-1.5 sticky left-0 bg-slate-900">
                    <p className="text-slate-200 truncate max-w-[220px]">{l.tratamento ? `${l.tratamento} ` : ''}{l.nome}</p>
                    {l.empresa && <p className="text-slate-500 text-[10px] truncate max-w-[220px]">{l.empresa}</p>}
                  </td>
                  <td className="px-2 py-1.5 text-center text-indigo-300 font-semibold">{l.classe ?? <span className="text-slate-600">–</span>}</td>
                  {colunas.map(p => (
                    <td key={p.id} className="px-1.5 py-1.5 text-center">
                      <Celula task={porLead.get(l.id)?.get(p.id)} hoje={hoje} />
                    </td>
                  ))}
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <Situacao lead={l} etapa={stage?.nome ?? null} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {linhas.length === 0 && <p className="text-center text-slate-500 text-xs py-8">Nenhum lead.</p>}
      </div>

      <p className="text-slate-500 text-[11px] flex flex-wrap gap-x-4 gap-y-1">
        <span><Check className="inline w-3 h-3 text-emerald-400" /> feito</span>
        <span><XIcon className="inline w-3 h-3 text-amber-400" /> não atendeu</span>
        <span><Reply className="inline w-3 h-3 text-cyan-300" /> respondeu</span>
        <span><Minus className="inline w-3 h-3 text-slate-500" /> cancelado (saiu da cadência)</span>
        <span><span className="text-red-300 font-bold">!</span> atrasado</span>
        <span>vazio = pendente · · = não se aplica à classe</span>
      </p>
    </div>
  )
}

function Celula({ task, hoje }: { task?: CrmTask; hoje: string }) {
  if (!task) return <span className="text-slate-700">·</span>
  const base = 'inline-flex w-5 h-5 rounded-md items-center justify-center'
  if (cancelada(task)) return <span className={`${base} text-slate-600`}><Minus className="w-3 h-3" /></span>
  if (task.concluida) {
    if (task.resultado === 'nao_atendeu') return <span className={`${base} bg-amber-500/20 text-amber-300`}><XIcon className="w-3 h-3" /></span>
    if (task.resultado === 'respondeu') return <span className={`${base} bg-cyan-500/20 text-cyan-300`}><Reply className="w-3 h-3" /></span>
    return <span className={`${base} bg-emerald-500 text-white`}><Check className="w-3 h-3" strokeWidth={3} /></span>
  }
  const d = task.due_date ?? hoje
  if (d < hoje) return <span className={`${base} bg-red-500/20 border border-red-500 text-red-300 font-bold`}>!</span>
  if (d === hoje) return <span className={`${base} bg-amber-500/20 border border-amber-400`} />
  return <span className={`${base} border border-white/15`} />
}

function Situacao({ lead, etapa }: { lead: CrmLead; etapa: string | null }) {
  if (lead.nao_contatar) return <span className="inline-flex items-center gap-1 text-red-300"><Ban className="w-3 h-3" /> pediu para parar</span>
  if (lead.status === 'ganho') return <span className="inline-flex items-center gap-1 text-emerald-300"><Trophy className="w-3 h-3" /> ganho</span>
  if (lead.status === 'perdido') return <span className="text-red-300/80">perdido</span>
  if (lead.retomar_em) return <span className="inline-flex items-center gap-1 text-teal-300"><PauseCircle className="w-3 h-3" /> retomar {fmtDataBR(lead.retomar_em)}</span>
  if (lead.respondeu_em) return <span className="inline-flex items-center gap-1 text-cyan-300"><Reply className="w-3 h-3" /> {etapa ?? 'respondeu'}</span>
  return <span className="text-slate-500">{etapa ?? 'na cadência'}</span>
}
