import { useEffect, useMemo, useState } from 'react'
import {
  CalendarCheck, Play, Layers, CheckCircle2, RefreshCw, CalendarClock, Repeat, ChevronDown, ChevronRight, Plus, Users, Sparkles,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmLead, CrmTask, CrmSegment, CrmTemplate, CrmStage, CrmLote, CrmCadence, CrmCadenceStep, CrmProfile,
} from '../../lib/types'
import { CANAIS, canalOf, hojeISO, fmtDataBR, diasAte, addDias, labelDia } from '../crm/constants'
import { labelD } from './constants'
import {
  buscarTodos, carregarEu, comercialDisponivel, passoValeParaClasse, diaSemana, type Eu,
} from './dados'
import type { Mudancas } from './resultados'
import Sequencia, { type TarefaComLead } from './Sequencia'
import ReuniaoCard from './ReuniaoCard'
import { dataHoraISO, reunioesDisponivel, reunioesDoPeriodo, type ReuniaoComLead } from './reunioes'
import { confirmacaoDoLead } from './templates'
import { DICAS, GUIAS, lerPreferencia, salvarPreferencia, useGuia } from './guias'
import { souGestorIa } from './gestor'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Numero, Vazio, GuiaDaTela, filtroCls } from './ui'

/** Atrasados com mais dias que isso ficam recolhidos dentro do bloco (só visual). */
const DIAS_RECOLHER = 7
const PREF_RESPONSAVEL = 'comercial-hoje:responsavel'

type Secao = 'lote' | 'regua' | 'avulso'

interface Bloco {
  key:        string
  secao:      Secao
  lote:       CrmLote | null
  titulo:     string
  subtitulo:  string
  canal:      string | null
  diaOffset:  number | null
  /** Pendentes até 7 dias de atraso: o que o "Executar em sequência" percorre. */
  pendentes:  TarefaComLead[]
  /** Atrasados há mais de 7 dias: ficam numa linha recolhida. */
  antigos:    TarefaComLead[]
  atrasados:  number
  feitosHoje: number
}

const SECOES: { id: Secao; titulo: string; nota: string }[] = [
  { id: 'lote',   titulo: 'Lotes de prospecção', nota: 'Do primeiro lote ao último, na ordem do passo.' },
  { id: 'regua',  titulo: 'Fora de lote',        nota: 'Réguas do CRM, por régua e passo.' },
  { id: 'avulso', titulo: 'Tarefas avulsas e reuniões', nota: 'Sem régua, por canal.' },
]

function inicioDeHojeISO(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

const donoDe = (t: TarefaComLead) => t.responsavel_id ?? t.lead.responsavel_id ?? null

/** Comercial › Hoje: os toques do dia em blocos de lote + passo, para executar em sequência. */
export default function Hoje({ onIr }: {
  role: 'admin' | 'operator'
  /** Navega para outra tela do sistema (estado vazio). */
  onIr?: (secao: string) => void
}) {
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState(false)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [tarefas, setTarefas]     = useState<TarefaComLead[]>([])
  const [lotes, setLotes]         = useState<CrmLote[]>([])
  const [cadences, setCadences]   = useState<CrmCadence[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [templates, setTemplates] = useState<CrmTemplate[]>([])
  const [stages, setStages]       = useState<CrmStage[]>([])
  const [filtroResp, setFiltroResp]   = useState<string>('')
  const [filtroCanal, setFiltroCanal] = useState('todos')
  const [executando, setExecutando]   = useState<{ titulo: string; tarefas: TarefaComLead[]; segmentoId: string | null } | null>(null)
  const [abertos, setAbertos]         = useState<Set<string>>(new Set())
  const [reunioes, setReunioes]       = useState<ReuniaoComLead[]>([])
  // Gestor IA (migration 050): só quem está em gestor_ia_usuarios vê as prioridades
  const [gestor, setGestor]           = useState(false)

  const hoje = hojeISO()
  const limiteRecente = addDias(hoje, -DIAS_RECOLHER)

  async function carregar() {
    setLoading(true)
    const ok = await comercialDisponivel()
    if (!ok.segmentos || !ok.lotes) { setPendente(true); setLoading(false); return }
    setPendente(false)

    const [{ me: eu, profiles: pf }, ehGestor] = await Promise.all([carregarEu(), souGestorIa()])
    setGestor(ehGestor)
    setMe(eu)
    setProfiles(pf)
    // Abre em "Meus toques" (admin e operador); guarda a última escolha.
    setFiltroResp(cur => {
      if (cur) return cur
      const salvo = lerPreferencia(PREF_RESPONSAVEL)
      if (salvo === 'todos' || (salvo && pf.some(p => p.id === salvo))) return salvo
      return eu?.id ?? 'todos'
    })

    const sel = '*, lead:crm_leads(*)'
    const [pend, feitas, lt, cd, st, sg, tp, stg] = await Promise.all([
      buscarTodos<TarefaComLead>((de, ate) => supabase.from('crm_tasks').select(sel)
        .eq('concluida', false).lte('due_date', hoje).order('due_date').order('id').range(de, ate)),
      buscarTodos<TarefaComLead>((de, ate) => supabase.from('crm_tasks').select(sel)
        .gte('concluida_em', inicioDeHojeISO()).order('id').range(de, ate)),
      supabase.from('crm_lotes').select('*'),
      supabase.from('crm_cadences').select('*'),
      supabase.from('crm_cadence_steps').select('*'),
      supabase.from('crm_segments').select('*').order('nome'),
      ok.templates ? supabase.from('crm_templates').select('*').order('posicao') : Promise.resolve({ data: [] }),
      supabase.from('crm_stages').select('*').order('posicao'),
    ])
    if (pend.error) setErro('Erro ao carregar os toques: ' + pend.error)
    setTarefas([...pend.data, ...feitas.data].filter(t => !!t.lead))
    setLotes((lt.data ?? []) as CrmLote[])
    setCadences((cd.data ?? []) as CrmCadence[])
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

  function escolherResponsavel(v: string) {
    setFiltroResp(v)
    salvarPreferencia(PREF_RESPONSAVEL, v)
  }

  const passoById   = useMemo(() => new Map(passos.map(p => [p.id, p])), [passos])
  const loteById    = useMemo(() => new Map(lotes.map(l => [l.id, l])), [lotes])
  const cadenceById = useMemo(() => new Map(cadences.map(c => [c.id, c])), [cadences])
  const nomeDe      = useMemo(() => new Map(profiles.map(p => [p.id, p.full_name?.trim() || 'Sem nome'])), [profiles])

  /** Pendente que ainda vale: lead aberto, não pediu para parar, passo válido para a classe. */
  const pendenteValida = useMemo(() => (t: TarefaComLead) => {
    if (t.lead.status !== 'aberto' || t.lead.nao_contatar) return false
    const passo = t.step_id ? passoById.get(t.step_id) : null
    return !passo || passoValeParaClasse(passo, t.lead.classe)
  }, [passoById])

  // Tarefas dos blocos, sem o filtro de responsável. As do gestor IA ficam fora:
  // aparecem só no bloco "Prioridades do gestor", para quem está no gestor.
  const validas = useMemo(() => tarefas.filter(t => {
    if (t.origem === 'gestor_ia') return false
    if (filtroCanal !== 'todos' && t.canal !== filtroCanal) return false
    return t.concluida || pendenteValida(t)
  }), [tarefas, filtroCanal, pendenteValida])

  // Prioridades do gestor: só as minhas, por prioridade (1 = mais urgente)
  const doGestor = useMemo(() => (gestor && me ? tarefas.filter(t => t.origem === 'gestor_ia' && donoDe(t) === me.id) : []), [tarefas, gestor, me])
  const prioridades = useMemo(() => doGestor.filter(t => !t.concluida && pendenteValida(t)).sort((a, b) =>
    (a.prioridade ?? 999) - (b.prioridade ?? 999) || (a.due_date ?? '').localeCompare(b.due_date ?? '') || a.lead.nome.localeCompare(b.lead.nome)),
  [doGestor, pendenteValida])

  const visiveis = useMemo(
    () => (!filtroResp || filtroResp === 'todos' ? validas : validas.filter(t => donoDe(t) === filtroResp)),
    [validas, filtroResp],
  )

  const inicioHoje = inicioDeHojeISO()
  const gestorFeitasHoje = doGestor.filter(t => t.concluida && t.resultado !== 'cancelado' && (t.concluida_em ?? '') >= inicioHoje)
  // Os números do topo contam também as prioridades do gestor de quem está vendo
  const pendentes  = [...visiveis.filter(t => !t.concluida), ...prioridades]
  const feitasHoje = [...visiveis.filter(t => t.concluida && t.resultado !== 'cancelado' && (t.concluida_em ?? '') >= inicioHoje), ...gestorFeitasHoje]
  const atrasados  = pendentes.filter(t => (t.due_date ?? hoje) < hoje)
  const antigosTotal = pendentes.filter(t => (t.due_date ?? hoje) < limiteRecente).length
  // Para o estado vazio: a equipe tem toque hoje que não é meu?
  const daEquipe = validas.filter(t => !t.concluida && donoDe(t) !== me?.id).length

  const blocos = useMemo<Bloco[]>(() => {
    const m = new Map<string, Bloco>()
    for (const t of visiveis) {
      const passo = t.step_id ? passoById.get(t.step_id) : null
      const cadenceId = t.cadence_id ?? passo?.cadence_id ?? null
      const secao: Secao = t.lote_id ? 'lote' : cadenceId ? 'regua' : 'avulso'
      const k = secao === 'lote' ? `lote|${t.lote_id}|${t.step_id ?? t.titulo}`
        : secao === 'regua' ? `regua|${cadenceId}|${t.step_id ?? t.titulo}`
        : `avulso|${t.canal ?? 'outro'}`
      let b = m.get(k)
      if (!b) {
        const lote = t.lote_id ? loteById.get(t.lote_id) ?? null : null
        const c = canalOf(t.canal)
        const offset = passo?.dia_offset ?? t.dia_offset
        const titulo = secao === 'lote' ? lote?.nome ?? 'Lote'
          : secao === 'regua' ? `${cadenceById.get(cadenceId!)?.nome ?? 'Régua'} · ${labelDia(offset)}`
          : c.label
        const subtitulo = secao === 'lote' ? `${labelD(offset)} · ${passo?.titulo ?? t.titulo} · ${c.label}`
          : secao === 'regua' ? `${passo?.titulo ?? t.titulo} · ${c.label}`
          : 'Tarefas sem régua: reuniões, retornos e follow-ups manuais'
        b = {
          key: k, secao, lote, titulo, subtitulo, canal: t.canal, diaOffset: offset,
          pendentes: [], antigos: [], atrasados: 0, feitosHoje: 0,
        }
        m.set(k, b)
      }
      if (!t.concluida) {
        const due = t.due_date ?? hoje
        if (due < limiteRecente) b.antigos.push(t)
        else b.pendentes.push(t)
        if (due < hoje) b.atrasados++
      } else if (t.resultado !== 'cancelado' && (t.concluida_em ?? '') >= inicioHoje) b.feitosHoje++
    }
    const lista = [...m.values()].filter(b => b.pendentes.length + b.antigos.length > 0 || b.feitosHoje > 0)
    const ordem = (a: TarefaComLead, c: TarefaComLead) =>
      (a.due_date ?? '').localeCompare(c.due_date ?? '') || a.lead.nome.localeCompare(c.lead.nome)
    for (const b of lista) { b.pendentes.sort(ordem); b.antigos.sort(ordem) }
    return lista.sort((a, b) => {
      const sa = SECOES.findIndex(s => s.id === a.secao), sb = SECOES.findIndex(s => s.id === b.secao)
      if (sa !== sb) return sa - sb
      // Lotes pelo disparo mais antigo; réguas pelo nome; depois pelo passo
      if (a.lote && b.lote && a.lote.id !== b.lote.id) return a.lote.data_disparo.localeCompare(b.lote.data_disparo)
      if (a.secao === 'regua' && a.titulo.split(' · ')[0] !== b.titulo.split(' · ')[0]) return a.titulo.localeCompare(b.titulo)
      if (a.secao === 'avulso') return a.titulo.localeCompare(b.titulo)
      return (a.diaOffset ?? 0) - (b.diaOffset ?? 0)
    })
  }, [visiveis, loteById, passoById, cadenceById, hoje, inicioHoje, limiteRecente])

  const meus = !!me && filtroResp === me.id
  const guia = useGuia('com-hoje', !loading && !pendente && blocos.length === 0 && prioridades.length === 0)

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

  /** Abre a sequência. Toques de outra pessoa pedem confirmação: nada em massa sem querer. */
  function executar(b: Pick<Bloco, 'titulo' | 'subtitulo' | 'lote'>, lista: TarefaComLead[], rotulo?: string) {
    if (!lista.length) return
    const outros = [...new Set(lista.map(donoDe).filter(id => id !== me?.id))]
    if (outros.length) {
      const nomes = outros.map(id => (id ? nomeDe.get(id) ?? 'outra pessoa' : 'ninguém (sem responsável)')).join(', ')
      if (!confirm(`Estes toques são de ${nomes}. Executar mesmo assim?`)) return
    }
    setExecutando({
      titulo: `${b.titulo} · ${b.subtitulo}${rotulo ? ` · ${rotulo}` : ''}`,
      tarefas: lista,
      segmentoId: b.lote?.segmento_id ?? null,
    })
  }

  function alternar(key: string) {
    setAbertos(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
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
        subtitulo="Os toques do dia em blocos: execute cada bloco em sequência" guia={guia}>
        <select value={filtroResp} onChange={e => escolherResponsavel(e.target.value)} className={filtroCls}>
          {me && <option value={me.id}>Meus toques</option>}
          <option value="todos">Todos os responsáveis</option>
          {profiles.filter(p => p.id !== me?.id).map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
        </select>
        <select value={filtroCanal} onChange={e => setFiltroCanal(e.target.value)} className={filtroCls}>
          <option value="todos">Todos os canais</option>
          {CANAIS.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <button onClick={carregar} title="Atualizar"
          className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-400 hover:text-white transition-colors">
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </Cabecalho>

      <GuiaDaTela estado={guia} guia={GUIAS['com-hoje']} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Numero label="Toques do dia" valor={totalDia} dica={DICAS.toquesDia} />
        <Numero label="Feitos" valor={feitasHoje.length} cor="text-emerald-300" dica={DICAS.feitos}
          rodape={totalDia ? `${Math.round((feitasHoje.length / totalDia) * 100)}% do dia` : undefined} />
        <Numero label="Pendentes" valor={pendentes.length} cor="text-indigo-200" dica={DICAS.pendentes} />
        <Numero label="Atrasados" valor={atrasados.length} cor={atrasados.length ? 'text-red-300' : 'text-slate-400'}
          dica={DICAS.atrasados}
          rodape={antigosTotal ? `${antigosTotal} há mais de ${DIAS_RECOLHER} dias` : undefined} />
      </div>

      <p className="text-slate-500 text-[11px] px-1">
        <span className="text-slate-400 font-medium">Ordem do dia:</span> prioridades do gestor → respostas e reuniões → blocos de lote → fora de lote
      </p>

      {gestor && (prioridades.length > 0 || gestorFeitasHoje.length > 0) && (
        <Prioridades pendentes={prioridades} feitas={gestorFeitasHoje.length}
          onExecutar={() => executar({ titulo: 'Prioridades do gestor', subtitulo: 'em ordem de prioridade', lote: null }, prioridades)} />
      )}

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
        prioridades.length > 0 ? null : meus ? (
          <Vazio Icon={CheckCircle2} titulo="Nenhum toque para você hoje."
            texto="Quando você tiver um lote em cadência, os toques do dia aparecem aqui em blocos.">
            <div className="flex flex-wrap justify-center gap-2 mt-3">
              {onIr && (
                <button onClick={() => onIr('com-lotes')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors">
                  <Plus className="w-3.5 h-3.5" /> Criar lote
                </button>
              )}
              {daEquipe > 0 && (
                <button onClick={() => escolherResponsavel('todos')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-slate-200 text-xs font-medium hover:bg-white/[0.08] transition-colors">
                  <Users className="w-3.5 h-3.5" /> Ver toques da equipe ({daEquipe})
                </button>
              )}
            </div>
          </Vazio>
        ) : (
          <Vazio Icon={CheckCircle2} titulo="Nada para hoje"
            texto="Nenhum toque previsto para hoje com esses filtros." />
        )
      ) : (
        <div className="space-y-5">
          {SECOES.map(s => {
            const doGrupo = blocos.filter(b => b.secao === s.id)
            if (!doGrupo.length) return null
            return (
              <section key={s.id} className="space-y-2">
                <div className="flex items-baseline gap-2 px-1">
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">{s.titulo}</p>
                  <p className="text-slate-600 text-[11px]">{s.nota}</p>
                </div>
                {doGrupo.map(b => (
                  <LinhaBloco key={b.key} b={b} aberto={abertos.has(b.key)}
                    onAlternar={() => alternar(b.key)}
                    onExecutar={() => executar(b, b.pendentes)}
                    onExecutarAntigos={() => executar(b, b.antigos, `atrasados há mais de ${DIAS_RECOLHER} dias`)} />
                ))}
              </section>
            )
          })}
          {atrasados.length > 0 && (
            <p className="text-slate-500 text-[11px] px-1">
              Atrasados entram no bloco do passo deles. O mais antigo está
              {' '}{Math.abs(diasAte(atrasados[0].due_date) ?? 0)} dia(s) atrás. Nenhuma data é mudada por esta tela.
            </p>
          )}
        </div>
      )}

      {executando && (
        <Sequencia
          titulo={executando.titulo}
          tarefas={executando.tarefas as (CrmTask & { lead: CrmLead })[]}
          templates={templates}
          segmentos={segmentos}
          stages={stages}
          me={me}
          segmentoPadraoId={executando.segmentoId}
          onMudancas={aoMudar}
          onClose={() => setExecutando(null)}
        />
      )}
    </div>
  )
}

// ── Linha de um bloco ─────────────────────────────────────────────────────────

function LinhaBloco({ b, aberto, onAlternar, onExecutar, onExecutarAntigos }: {
  b: Bloco; aberto: boolean
  onAlternar: () => void; onExecutar: () => void; onExecutarAntigos: () => void
}) {
  const c = canalOf(b.canal)
  const total = b.pendentes.length + b.feitosHoje
  const pct = total ? Math.round((b.feitosHoje / total) * 100) : 0
  const Icone = b.secao === 'lote' ? c.Icon : b.secao === 'regua' ? Repeat : Layers
  const maisAntigo = b.antigos[0]?.due_date

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/[0.07]">
      <div className="flex items-center gap-4 px-4 py-3.5">
        <div className={`w-10 h-10 rounded-xl ring-1 flex items-center justify-center shrink-0 ${c.tone}`}>
          <Icone className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white text-sm font-semibold truncate">{b.titulo}</p>
          <p className="text-slate-400 text-[11px] truncate">{b.subtitulo}</p>
          <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden mt-2 max-w-xs">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-white text-sm font-bold tabular-nums" title={DICAS.pendentes}>
            {b.pendentes.length} <span className="text-slate-500 text-[11px] font-normal">pendentes</span>
          </p>
          <p className="text-[10px] text-slate-500">
            {b.feitosHoje} feitos hoje
            {b.atrasados > 0 && <span className="text-red-300" title={DICAS.atrasados}> · {b.atrasados} atrasados</span>}
          </p>
        </div>
        <button onClick={onExecutar} disabled={b.pendentes.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:hover:bg-indigo-500 text-white text-xs font-semibold transition-colors shrink-0">
          <Play className="w-3.5 h-3.5" /> Executar em sequência
        </button>
      </div>

      {b.antigos.length > 0 && (
        <div className="border-t border-white/[0.05]">
          <button onClick={onAlternar}
            className="w-full flex items-center gap-2 px-4 py-2 text-left text-[11px] text-slate-400 hover:text-slate-200 transition-colors">
            {aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            + {b.antigos.length} atrasados há mais de {DIAS_RECOLHER} dias
          </button>
          {aberto && (
            <div className="flex flex-wrap items-center gap-3 px-4 pb-3 pl-10">
              <p className="text-slate-500 text-[11px] flex-1 min-w-[200px]">
                O mais antigo é de {fmtDataBR(maisAntigo)} ({Math.abs(diasAte(maisAntigo) ?? 0)} dias).
                Ficam aqui até alguém executar ou cancelar; esta tela não muda data nem status.
              </p>
              <button onClick={onExecutarAntigos}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-slate-200 text-[11px] font-medium hover:bg-white/[0.08] transition-colors">
                <Play className="w-3 h-3" /> Executar esses {b.antigos.length}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Prioridades do gestor IA ──────────────────────────────────────────────────

function Prioridades({ pendentes, feitas, onExecutar }: {
  pendentes: TarefaComLead[]; feitas: number; onExecutar: () => void
}) {
  const total = pendentes.length + feitas
  const pct = total ? Math.round((feitas / total) * 100) : 0
  return (
    <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.05]">
      <div className="flex items-center gap-4 px-4 py-3.5">
        <div className="w-10 h-10 rounded-xl bg-violet-500/15 ring-1 ring-violet-500/25 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-violet-300" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white text-sm font-semibold">Prioridades do gestor</p>
          <p className="text-slate-400 text-[11px]">Tarefas do briefing de hoje, da mais urgente para a menos</p>
          <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden mt-2 max-w-xs">
            <div className="h-full rounded-full bg-violet-400 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-white text-sm font-bold tabular-nums">{pendentes.length} <span className="text-slate-500 text-[11px] font-normal">pendentes</span></p>
          <p className="text-[10px] text-slate-500">{feitas} feitas hoje</p>
        </div>
        <button onClick={onExecutar} disabled={pendentes.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-500 hover:bg-violet-400 disabled:opacity-40 disabled:hover:bg-violet-500 text-white text-xs font-semibold transition-colors shrink-0">
          <Play className="w-3.5 h-3.5" /> Executar em sequência
        </button>
      </div>
      {pendentes.length > 0 && (
        <ol className="border-t border-violet-500/15 divide-y divide-white/[0.04]">
          {pendentes.map((t, i) => {
            const c = canalOf(t.canal)
            return (
              <li key={t.id} className="flex items-start gap-3 px-4 py-2.5">
                <span className="w-5 h-5 rounded-full bg-violet-500/20 text-violet-200 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {t.prioridade ?? i + 1}
                </span>
                <c.Icon className="w-3.5 h-3.5 shrink-0 mt-1" style={{ color: c.hex }} />
                <div className="flex-1 min-w-0">
                  <p className="text-slate-100 text-xs">
                    <span className="font-semibold">{t.titulo}</span>
                    <span className="text-slate-400"> · {t.lead.nome}{t.lead.empresa ? ` (${t.lead.empresa})` : ''}</span>
                  </p>
                  {(t.motivo || t.descricao) && <p className="text-violet-200/80 text-[11px]">{t.motivo || t.descricao}</p>}
                </div>
                {t.due_date && t.due_date < hojeISO() && (
                  <span className="text-red-300 text-[10px] shrink-0">desde {fmtDataBR(t.due_date)}</span>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
