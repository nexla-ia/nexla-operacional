import { useEffect, useMemo, useState } from 'react'
import { Layers, Plus, ChevronRight, RefreshCw, Search, FileSpreadsheet, CalendarCheck, type LucideIcon } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmLead, CrmTask, CrmLote, CrmSegment, CrmCadence, CrmCadenceStep, CrmProfile, CrmStage, CrmTemplate,
} from '../../lib/types'
import type { Mudancas } from './resultados'
import { fmtDataBR } from '../crm/constants'
import {
  buscarTodos, carregarEu, comercialDisponivel, encerrarLotesConcluidos, statusLote, STATUS_LOTE, diaSemana, type Eu,
} from './dados'
import { metricasLote } from './metricas'
import NovoLoteModal from './NovoLoteModal'
import LoteDetalhe from './LoteDetalhe'
import SemanaDoLote from './SemanaDoLote'
import { GUIAS, useGuia } from './guias'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, GuiaDaTela, filtroCls } from './ui'

/** Comercial › Lotes: criar e acompanhar os lotes de prospecção. */
export default function Lotes({ role, comBuscador = false, onIr }: {
  role: 'admin' | 'operator'
  /** O usuário tem o Buscador (Fase 5)? */
  comBuscador?: boolean
  /** Navega para outra tela (Buscador, Hoje, Pipeline com a importação aberta). */
  onIr?: (secao: string, opcoes?: { importar?: boolean }) => void
}) {
  const isAdmin = role === 'admin'
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState(false)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [lotes, setLotes]         = useState<CrmLote[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [cadences, setCadences]   = useState<CrmCadence[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])
  const [stages, setStages]       = useState<CrmStage[]>([])
  const [leads, setLeads]         = useState<CrmLead[]>([])
  const [tarefas, setTarefas]     = useState<CrmTask[]>([])
  const [templates, setTemplates] = useState<CrmTemplate[]>([])
  const [novo, setNovo]           = useState(false)
  const [abertoId, setAbertoId]   = useState<string | null>(null)
  const [filtroResp, setFiltroResp] = useState('todos')

  async function carregar() {
    setLoading(true)
    const ok = await comercialDisponivel()
    if (!ok.segmentos || !ok.lotes) { setPendente(true); setLoading(false); return }
    setPendente(false)

    const [{ me: eu, profiles: pf }, lt, sg, cd, st, stg, ld, tk, tp] = await Promise.all([
      carregarEu(),
      supabase.from('crm_lotes').select('*').order('data_disparo', { ascending: false }),
      supabase.from('crm_segments').select('*').order('nome'),
      supabase.from('crm_cadences').select('*').order('created_at'),
      supabase.from('crm_cadence_steps').select('*').order('posicao'),
      supabase.from('crm_stages').select('*').order('posicao'),
      buscarTodos<CrmLead>((de, ate) => supabase.from('crm_leads').select('*')
        .not('lote_id', 'is', null).order('id').range(de, ate)),
      buscarTodos<CrmTask>((de, ate) => supabase.from('crm_tasks').select('*')
        .not('lote_id', 'is', null).order('id').range(de, ate)),
      ok.templates ? supabase.from('crm_templates').select('*').order('posicao') : Promise.resolve({ data: [] }),
    ])
    if (lt.error) setErro('Erro ao carregar lotes: ' + lt.error.message)
    setMe(eu)
    setProfiles(pf)
    if (!isAdmin && eu) setFiltroResp(eu.id)

    let ls = (lt.data ?? []) as CrmLote[]
    // Lote sem toque pendente depois do disparo → encerrado
    const encerrados = await encerrarLotesConcluidos(ls, tk.data)
    if (encerrados.length) ls = ls.map(l => (encerrados.includes(l.id) ? { ...l, status: 'encerrado' } : l))

    setLotes(ls)
    setSegmentos((sg.data ?? []) as CrmSegment[])
    setCadences((cd.data ?? []) as CrmCadence[])
    setPassos((st.data ?? []) as CrmCadenceStep[])
    setStages((stg.data ?? []) as CrmStage[])
    setLeads(ld.data)
    setTarefas(tk.data)
    setTemplates((tp.data ?? []) as CrmTemplate[])
    setLoading(false)
  }

  /** Aplica no estado local o que um fluxo de resultado gravou (matriz e métricas atualizam na hora). */
  function aplicarMudancas(leadId: string, m: Mudancas) {
    if (Object.keys(m.lead).length) setLeads(cur => cur.map(l => (l.id === leadId ? { ...l, ...m.lead } as CrmLead : l)))
    if (m.tasks.length || m.novas.length) {
      setTarefas(cur => [
        ...cur.map(t => { const c = m.tasks.find(x => x.id === t.id); return c ? { ...t, ...c.changes } as CrmTask : t }),
        ...m.novas.filter(n => n.lote_id),
      ])
    }
  }

  /** Troca (ou tira, devolvendo null) leads no estado local. */
  function mudarLeads(fn: (l: CrmLead) => CrmLead | null) {
    setLeads(cur => cur.flatMap(l => { const n = fn(l); return n ? [n] : [] }))
  }

  /** Recarrega só a linha de um lead (ao fechar o painel). */
  async function recarregarLead(id: string) {
    const [l, t] = await Promise.all([
      supabase.from('crm_leads').select('*').eq('id', id).maybeSingle(),
      supabase.from('crm_tasks').select('*').eq('lead_id', id).not('lote_id', 'is', null),
    ])
    if (l.error || t.error) return
    const lead = l.data as CrmLead | null
    setLeads(cur => (lead ? cur.map(x => (x.id === id ? lead : x)) : cur.filter(x => x.id !== id)))
    setTarefas(cur => [...cur.filter(x => x.lead_id !== id), ...((t.data ?? []) as CrmTask[])])
  }

  useEffect(() => { carregar() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const segById = useMemo(() => new Map(segmentos.map(s => [s.id, s])), [segmentos])
  const visiveis = lotes.filter(l => filtroResp === 'todos' || l.responsavel_id === filtroResp)
  // Sem lote nenhum, o guia aparece sempre
  const guia = useGuia('com-lotes', !loading && !pendente && lotes.length === 0)

  if (loading) return <Carregando />
  if (pendente) {
    return <MigrationPendente arquivos={['044_comercial_segmentos.sql', '045_comercial_lotes.sql', '046_comercial_templates.sql', '048_comercial_seed_advocacia.sql']} onRetry={carregar} />
  }

  const aberto = lotes.find(l => l.id === abertoId)
  if (aberto) {
    return (
      <LoteDetalhe
        lote={aberto}
        segmento={aberto.segmento_id ? segById.get(aberto.segmento_id) ?? null : null}
        segmentos={segmentos}
        templates={templates}
        profiles={profiles}
        me={me}
        passos={passos.filter(p => p.cadence_id === aberto.cadence_id)}
        leads={leads.filter(l => l.lote_id === aberto.id)}
        tarefas={tarefas.filter(t => t.lote_id === aberto.id)}
        stages={stages}
        onMudancas={aplicarMudancas}
        onLeads={mudarLeads}
        onRecarregarLead={recarregarLead}
        onAdicionados={(novos, novasTarefas) => {
          const ids = new Set(novos.map(l => l.id))
          setLeads(cur => [...cur.filter(l => !ids.has(l.id)), ...novos])
          setTarefas(cur => [...cur.filter(t => !ids.has(t.lead_id) || t.concluida), ...novasTarefas])
        }}
        onVoltar={() => setAbertoId(null)}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4 max-w-5xl mx-auto">
      <ErroBanner erro={erro} onClose={() => setErro('')} />

      <Cabecalho Icon={Layers} titulo="Lotes de prospecção"
        subtitulo="Leads que começam juntos numa terça e recebem cada toque no mesmo dia" guia={guia}>
        {isAdmin && (
          <select value={filtroResp} onChange={e => setFiltroResp(e.target.value)} className={filtroCls}>
            <option value="todos">Todos os responsáveis</option>
            {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
          </select>
        )}
        <button onClick={carregar} title="Atualizar"
          className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-400 hover:text-white transition-colors">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        <button onClick={() => setNovo(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors shadow-lg shadow-indigo-500/20">
          <Plus className="w-4 h-4" /> Novo lote
        </button>
      </Cabecalho>

      <GuiaDaTela estado={guia} guia={GUIAS['com-lotes']}
        acoes={[
          { label: 'Novo lote', Icon: Plus, onClick: () => setNovo(true) },
          ...(comBuscador && onIr ? [{ label: 'Ir para o Buscador', Icon: Search, onClick: () => onIr('com-buscador') }] : []),
        ]} />

      {visiveis.length === 0 ? (
        lotes.length === 0 ? (
          <PrimeiroLote comBuscador={comBuscador} onIr={onIr} onNovo={() => setNovo(true)}
            segmentos={segmentos} passos={passos} />
        ) : (
          <p className="text-slate-500 text-xs text-center py-10">Nenhum lote deste responsável.</p>
        )
      ) : (
        <div className="space-y-2">
          {visiveis.map(l => {
            const st = STATUS_LOTE[statusLote(l)]
            const seg = l.segmento_id ? segById.get(l.segmento_id) : null
            const m = metricasLote(leads.filter(x => x.lote_id === l.id), tarefas.filter(t => t.lote_id === l.id), stages)
            const funil: [string, number][] = [['abordados', m.abordados], ['responderam', m.responderam], ['reunião', m.reunioes], ['ganho', m.ganhos]]
            return (
              <button key={l.id} onClick={() => setAbertoId(l.id)}
                className="w-full flex items-center gap-4 px-4 py-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.07] hover:border-white/20 transition-colors text-left">
                <span className="w-2.5 h-10 rounded-full shrink-0" style={{ background: seg?.cor ?? '#64748b' }} />
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-semibold truncate flex items-center gap-2">
                    {l.nome}
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${st.chip}`}>{st.label}</span>
                  </p>
                  <p className="text-slate-400 text-[11px] truncate">
                    {seg?.nome ?? 'Sem segmento'}{l.cidade ? ` · ${l.cidade}` : ''} · disparo {diaSemana(l.data_disparo)} {fmtDataBR(l.data_disparo)}
                    {' '}· {m.leads} leads · {m.toquesFeitos}/{m.toquesPrevistos} toques
                  </p>
                </div>
                <div className="hidden sm:flex items-end gap-3 shrink-0">
                  {funil.map(([rotulo, v], i) => (
                    <div key={rotulo} className="text-center">
                      <p className={`text-sm font-bold tabular-nums ${i === 3 && v > 0 ? 'text-emerald-300' : 'text-white'}`}>{v}</p>
                      <p className="text-slate-500 text-[9px]">{rotulo}</p>
                    </div>
                  ))}
                  <div className="text-center pl-1">
                    <p className="text-cyan-300 text-sm font-bold tabular-nums">{m.taxaResposta}%</p>
                    <p className="text-slate-500 text-[9px]">resposta</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-600 shrink-0" />
              </button>
            )
          })}
        </div>
      )}

      {novo && (
        <NovoLoteModal
          segmentos={segmentos}
          cadences={cadences}
          passos={passos}
          profiles={profiles}
          lotes={lotes}
          me={me}
          onClose={() => setNovo(false)}
          onCreated={async lote => { setNovo(false); await carregar(); setAbertoId(lote.id) }}
        />
      )}
    </div>
  )
}

// ── Tela vazia: o passo a passo do primeiro lote ──────────────────────────────

function PrimeiroLote({ comBuscador, onIr, onNovo, segmentos, passos }: {
  comBuscador: boolean
  onIr?: (secao: string, opcoes?: { importar?: boolean }) => void
  onNovo: () => void
  segmentos: CrmSegment[]
  passos: CrmCadenceStep[]
}) {
  const etapas: { titulo: string; texto: string; botoes: { label: string; Icon: LucideIcon; onClick: () => void; principal?: boolean }[] }[] = [
    {
      titulo: 'Junte os leads',
      texto: comBuscador ? 'Busque no Buscador ou importe uma planilha.' : 'Importe uma planilha de leads.',
      botoes: [
        ...(onIr ? [{ label: 'Importar planilha', Icon: FileSpreadsheet, onClick: () => onIr('crm', { importar: true }) }] : []),
        ...(comBuscador && onIr ? [{ label: 'Buscador', Icon: Search, onClick: () => onIr('com-buscador') }] : []),
      ],
    },
    {
      titulo: 'Crie o lote',
      texto: 'Segmento, cidade e a terça do disparo. Até 60 empresas.',
      botoes: [{ label: 'Novo lote', Icon: Plus, onClick: onNovo, principal: true }],
    },
    {
      titulo: 'Execute na tela Hoje',
      texto: 'Cada toque cai no mesmo dia da semana para todo o lote.',
      botoes: onIr ? [{ label: 'Ir para Hoje', Icon: CalendarCheck, onClick: () => onIr('com-hoje') }] : [],
    },
  ]
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {etapas.map((e, i) => (
          <div key={e.titulo} className="flex flex-col gap-2 p-4 rounded-2xl bg-slate-900/60 border border-white/[0.07]">
            <span className="w-7 h-7 rounded-full bg-indigo-500/20 text-indigo-200 text-xs font-bold flex items-center justify-center">{i + 1}</span>
            <p className="text-white text-sm font-semibold">{e.titulo}</p>
            <p className="text-slate-400 text-xs flex-1">{e.texto}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {e.botoes.map(b => (
                <button key={b.label} onClick={b.onClick}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    b.principal ? 'bg-indigo-500 hover:bg-indigo-400 text-white'
                      : 'bg-white/[0.04] border border-white/[0.08] text-slate-200 hover:bg-white/[0.08]'}`}>
                  <b.Icon className="w-3.5 h-3.5" />{b.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/[0.06]">
        <SemanaDoLote segmentos={segmentos} passos={passos} />
      </div>
    </div>
  )
}
