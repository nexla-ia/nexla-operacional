import { useEffect, useMemo, useState } from 'react'
import { CalendarCheck, Play, Layers, CheckCircle2, RefreshCw, CalendarClock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmLead, CrmTask, CrmSegment, CrmTemplate, CrmStage, CrmLote, CrmCadenceStep, CrmProfile,
} from '../../lib/types'
import { CANAIS, canalOf, hojeISO, fmtDataBR, diasAte, addDias } from '../crm/constants'
import { labelD } from './constants'
import {
  buscarTodos, carregarEu, comercialDisponivel, passoValeParaClasse, diaSemana, type Eu,
} from './dados'
import type { Mudancas } from './resultados'
import Sequencia, { type TarefaComLead } from './Sequencia'
import ReuniaoCard from './ReuniaoCard'
import { dataHoraISO, reunioesDisponivel, reunioesDoPeriodo, type ReuniaoComLead } from './reunioes'
import { confirmacaoDoLead } from './templates'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Numero, Vazio, filtroCls } from './ui'

interface Bloco {
  key:        string
  lote:       CrmLote | null
  titulo:     string
  subtitulo:  string
  canal:      string | null
  diaOffset:  number | null
  pendentes:  TarefaComLead[]
  atrasados:  number
  feitosHoje: number
}

function inicioDeHojeISO(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

/** Comercial › Hoje: os toques do dia em blocos de lote + passo, para executar em sequência. */
export default function Hoje({ role }: { role: 'admin' | 'operator' }) {
  const isAdmin = role === 'admin'
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState(false)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [tarefas, setTarefas]     = useState<TarefaComLead[]>([])
  const [lotes, setLotes]         = useState<CrmLote[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [templates, setTemplates] = useState<CrmTemplate[]>([])
  const [stages, setStages]       = useState<CrmStage[]>([])
  const [filtroResp, setFiltroResp]   = useState<string>('')
  const [filtroCanal, setFiltroCanal] = useState('todos')
  const [executando, setExecutando]   = useState<Bloco | null>(null)
  const [reunioes, setReunioes]       = useState<ReuniaoComLead[]>([])

  const hoje = hojeISO()

  async function carregar() {
    setLoading(true)
    const ok = await comercialDisponivel()
    if (!ok.segmentos || !ok.lotes) { setPendente(true); setLoading(false); return }
    setPendente(false)

    const { me: eu, profiles: pf } = await carregarEu()
    setMe(eu)
    setProfiles(pf)
    setFiltroResp(cur => cur || (isAdmin ? 'todos' : eu?.id ?? 'todos'))

    const sel = '*, lead:crm_leads(*)'
    const [pend, feitas, lt, st, sg, tp, stg] = await Promise.all([
      buscarTodos<TarefaComLead>((de, ate) => supabase.from('crm_tasks').select(sel)
        .eq('concluida', false).lte('due_date', hoje).order('due_date').order('id').range(de, ate)),
      buscarTodos<TarefaComLead>((de, ate) => supabase.from('crm_tasks').select(sel)
        .gte('concluida_em', inicioDeHojeISO()).order('id').range(de, ate)),
      supabase.from('crm_lotes').select('*'),
      supabase.from('crm_cadence_steps').select('*'),
      supabase.from('crm_segments').select('*').order('nome'),
      ok.templates ? supabase.from('crm_templates').select('*').order('posicao') : Promise.resolve({ data: [] }),
      supabase.from('crm_stages').select('*').order('posicao'),
    ])
    if (pend.error) setErro('Erro ao carregar os toques: ' + pend.error)
    setTarefas([...pend.data, ...feitas.data].filter(t => !!t.lead))
    setLotes((lt.data ?? []) as CrmLote[])
    setPassos((st.data ?? []) as CrmCadenceStep[])
    setSegmentos((sg.data ?? []) as CrmSegment[])
    setTemplates((tp.data ?? []) as CrmTemplate[])
    setStages((stg.data ?? []) as CrmStage[])
    await carregarReunioes()
    setLoading(false)
  }

  /** Reuniões de hoje (migration 047). Sem a migration, a seção some. */
  async function carregarReunioes() {
    if (!(await reunioesDisponivel())) { setReunioes([]); return }
    const r = await reunioesDoPeriodo(dataHoraISO(hoje, '00:00'), dataHoraISO(addDias(hoje, 1), '00:00'))
    setReunioes(r.data.filter(x => x.status !== 'cancelada' && x.status !== 'remarcada'))
  }

  useEffect(() => { carregar() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const passoById = useMemo(() => new Map(passos.map(p => [p.id, p])), [passos])
  const loteById  = useMemo(() => new Map(lotes.map(l => [l.id, l])), [lotes])

  // Filtros: responsável (operador vê só os dele), canal, e passos que não valem
  // para a classe do lead (ex.: visita só para A, se a classe mudou depois).
  const visiveis = useMemo(() => tarefas.filter(t => {
    const lead = t.lead
    if (filtroResp && filtroResp !== 'todos') {
      const dono = t.responsavel_id ?? lead.responsavel_id
      if (dono !== filtroResp) return false
    }
    if (filtroCanal !== 'todos' && t.canal !== filtroCanal) return false
    if (!t.concluida) {
      if (lead.status !== 'aberto' || lead.nao_contatar) return false
      const passo = t.step_id ? passoById.get(t.step_id) : null
      if (passo && !passoValeParaClasse(passo, lead.classe)) return false
    }
    return true
  }), [tarefas, filtroResp, filtroCanal, passoById])

  const inicioHoje = inicioDeHojeISO()
  const pendentes  = visiveis.filter(t => !t.concluida)
  const feitasHoje = visiveis.filter(t => t.concluida && t.resultado !== 'cancelado' && (t.concluida_em ?? '') >= inicioHoje)
  const atrasados  = pendentes.filter(t => (t.due_date ?? hoje) < hoje)

  const blocos = useMemo<Bloco[]>(() => {
    const m = new Map<string, Bloco>()
    const chave = (t: TarefaComLead) => (t.lote_id ? `${t.lote_id}|${t.step_id ?? t.titulo}` : `avulso|${t.canal ?? 'outro'}`)
    for (const t of visiveis) {
      const k = chave(t)
      let b = m.get(k)
      if (!b) {
        const lote = t.lote_id ? loteById.get(t.lote_id) ?? null : null
        const passo = t.step_id ? passoById.get(t.step_id) : null
        const c = canalOf(t.canal)
        b = {
          key: k, lote,
          titulo:    lote ? lote.nome : 'Fora de lote',
          subtitulo: lote
            ? `${labelD(passo?.dia_offset ?? t.dia_offset)} · ${passo?.titulo ?? t.titulo} · ${c.label}`
            : `${c.label} · réguas do CRM, reuniões e tarefas avulsas`,
          canal: t.canal, diaOffset: passo?.dia_offset ?? t.dia_offset,
          pendentes: [], atrasados: 0, feitosHoje: 0,
        }
        m.set(k, b)
      }
      if (!t.concluida) {
        b.pendentes.push(t)
        if ((t.due_date ?? hoje) < hoje) b.atrasados++
      } else if (t.resultado !== 'cancelado' && (t.concluida_em ?? '') >= inicioHoje) b.feitosHoje++
    }
    const lista = [...m.values()].filter(b => b.pendentes.length > 0 || b.feitosHoje > 0)
    for (const b of lista) {
      b.pendentes.sort((a, c) => (a.due_date ?? '').localeCompare(c.due_date ?? '') || a.lead.nome.localeCompare(c.lead.nome))
    }
    // Lotes primeiro (pelo disparo mais antigo e pelo passo), depois o que é avulso
    return lista.sort((a, b) => {
      if (!!a.lote !== !!b.lote) return a.lote ? -1 : 1
      if (a.lote && b.lote && a.lote.id !== b.lote.id) return a.lote.data_disparo.localeCompare(b.lote.data_disparo)
      return (a.diaOffset ?? 0) - (b.diaOffset ?? 0)
    })
  }, [visiveis, loteById, passoById, hoje, inicioHoje])

  /** Aplica no estado o que a sequência gravou (toques concluídos/cancelados, lead atualizado). */
  function aoMudar(leadId: string, m: Mudancas) {
    setTarefas(cur => {
      const leadDe = cur.find(t => t.lead_id === leadId)?.lead
      const leadNovo = leadDe ? { ...leadDe, ...m.lead } as CrmLead : null
      const atualizadas = cur.map(t => {
        const c = m.tasks.find(x => x.id === t.id)
        const base = c ? { ...t, ...c.changes } : t
        return t.lead_id === leadId && leadNovo ? { ...base, lead: leadNovo } : base
      })
      const novas = leadNovo
        ? m.novas.filter(n => (n.due_date ?? '9999') <= hoje).map(n => ({ ...n, lead: leadNovo } as TarefaComLead))
        : []
      return [...atualizadas, ...novas]
    })
  }

  if (loading) return <Carregando />
  if (pendente) {
    return <MigrationPendente arquivos={['044_comercial_segmentos.sql', '045_comercial_lotes.sql', '046_comercial_templates.sql', '048_comercial_seed_advocacia.sql']} onRetry={carregar} />
  }

  const totalDia = pendentes.length + feitasHoje.length
  const reunioesVisiveis = reunioes.filter(r =>
    !filtroResp || filtroResp === 'todos' || (r.responsavel_id ?? r.lead?.responsavel_id) === filtroResp)

  return (
    <div className="flex flex-col gap-4 max-w-5xl mx-auto">
      <ErroBanner erro={erro} onClose={() => setErro('')} />

      <Cabecalho Icon={CalendarCheck} titulo={`Hoje · ${diaSemana(hoje)} ${fmtDataBR(hoje)}`}
        subtitulo="Os toques do dia em blocos — execute cada bloco em sequência">
        {isAdmin && (
          <select value={filtroResp} onChange={e => setFiltroResp(e.target.value)} className={filtroCls}>
            <option value="todos">Todos os responsáveis</option>
            {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
          </select>
        )}
        <select value={filtroCanal} onChange={e => setFiltroCanal(e.target.value)} className={filtroCls}>
          <option value="todos">Todos os canais</option>
          {CANAIS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <button onClick={carregar} title="Atualizar"
          className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-400 hover:text-white transition-colors">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </Cabecalho>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Numero label="Toques do dia" valor={totalDia} />
        <Numero label="Feitos" valor={feitasHoje.length} cor="text-emerald-300"
          rodape={totalDia ? `${Math.round((feitasHoje.length / totalDia) * 100)}% do dia` : undefined} />
        <Numero label="Pendentes" valor={pendentes.length} cor="text-indigo-200" />
        <Numero label="Atrasados" valor={atrasados.length} cor={atrasados.length ? 'text-red-300' : 'text-slate-400'} />
      </div>

      {reunioesVisiveis.length > 0 && (
        <div className="p-4 rounded-2xl bg-indigo-500/[0.04] border border-indigo-500/15 space-y-2">
          <p className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-indigo-300">
            <CalendarClock className="w-3.5 h-3.5" /> Reuniões de hoje · {reunioesVisiveis.length}
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {reunioesVisiveis.map(r => (
              <ReuniaoCard key={r.id} reuniao={r} lead={r.lead} mostrarLead
                ctx={{
                  stages, autor: me?.nome ?? null,
                  responsavel: {
                    id: r.responsavel_id ?? me?.id ?? null,
                    nome: profiles.find(p => p.id === r.responsavel_id)?.full_name ?? me?.nome ?? null,
                  },
                }}
                mensagemConfirmacao={r.lead ? confirmacaoDoLead(templates, segmentos, r.lead, me?.primeiroNome ?? '') : () => ''}
                onMudancas={m => { aoMudar(r.lead_id, m); if (m.erro) setErro('Erro ao salvar a reunião: ' + m.erro); carregarReunioes() }} />
            ))}
          </div>
        </div>
      )}

      {blocos.length === 0 ? (
        <Vazio Icon={CheckCircle2} titulo="Nada para hoje"
          texto="Nenhum toque previsto para hoje com esses filtros. Crie um lote em Comercial › Lotes para começar uma cadência." />
      ) : (
        <div className="space-y-2">
          {blocos.map(b => {
            const c = canalOf(b.canal)
            const total = b.pendentes.length + b.feitosHoje
            const pct = total ? Math.round((b.feitosHoje / total) * 100) : 0
            return (
              <div key={b.key} className="flex items-center gap-4 px-4 py-3.5 rounded-2xl bg-slate-900/60 border border-white/[0.07]">
                <div className={`w-10 h-10 rounded-xl ring-1 flex items-center justify-center shrink-0 ${c.tone}`}>
                  {b.lote ? <c.Icon className="w-4 h-4" /> : <Layers className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-semibold truncate">{b.titulo}</p>
                  <p className="text-slate-400 text-[11px] truncate">{b.subtitulo}</p>
                  <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden mt-2 max-w-xs">
                    <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-white text-sm font-bold tabular-nums">{b.pendentes.length} <span className="text-slate-500 text-[11px] font-normal">pendentes</span></p>
                  <p className="text-[10px] text-slate-500">
                    {b.feitosHoje} feitos hoje
                    {b.atrasados > 0 && <span className="text-red-300"> · {b.atrasados} atrasados</span>}
                  </p>
                </div>
                <button onClick={() => setExecutando(b)} disabled={b.pendentes.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:hover:bg-indigo-500 text-white text-xs font-semibold transition-colors shrink-0">
                  <Play className="w-3.5 h-3.5" /> Executar em sequência
                </button>
              </div>
            )
          })}
          {atrasados.length > 0 && (
            <p className="text-slate-500 text-[11px] px-1">
              Atrasados entram no bloco do passo deles. O mais antigo está
              {' '}{Math.abs(diasAte(atrasados[0].due_date) ?? 0)} dia(s) atrás.
            </p>
          )}
        </div>
      )}

      {executando && (
        <Sequencia
          titulo={`${executando.titulo} · ${executando.subtitulo}`}
          tarefas={executando.pendentes as (CrmTask & { lead: CrmLead })[]}
          templates={templates}
          segmentos={segmentos}
          stages={stages}
          me={me}
          segmentoPadraoId={executando.lote?.segmento_id ?? null}
          onMudancas={aoMudar}
          onClose={() => setExecutando(null)}
        />
      )}
    </div>
  )
}
