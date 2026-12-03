import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Gauge, ChevronLeft, ChevronRight, ChevronDown, RefreshCw, Target, CalendarClock, AlertTriangle, TrendingUp, Users,
  BarChart3, PieChart, Layers, LineChart, CalendarDays, ListOrdered,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmDesempenhoLinha, CrmLead, CrmLote, CrmMetaMes, CrmMetaSemana, CrmProfile, CrmSegment, CrmStage, CrmTask, CrmTemplate,
} from '../../lib/types'
import { addDias, cancelada, fmtBRL, fmtBRLCompact, fmtDataBR, hojeISO } from '../crm/constants'
import {
  carregarEu, comercialDisponivel, desempenhoPorDia, desempenhoPorSemana, diaSemana, lotesAtivos, tarefasDaSemana,
  type Eu, type TarefaResumo,
} from './dados'
import {
  METRICAS_META, TAXAS_FUNIL, aderencia, gargaloFunil, inicioDoMes, lerMetas, linhaZerada, metaDaEquipe, metaDaPessoa,
  progresso, projetarMes, proximoMes, resumoDaSemana, ritmoDaSemana, ritmoDoMes, segundaDaSemana, statusProjecao, taxa,
  type CampoMeta,
} from './metas'
import { metricasLote } from './metricas'
import { dataHoraISO, reunioesDoPeriodo, reunioesDisponivel, type ReuniaoComLead } from './reunioes'
import type { Mudancas } from './fluxo'
import { confirmacaoDoLead } from './templates'
import ReuniaoCard from './ReuniaoCard'
import BriefingCard from './BriefingCard'
import { souGestorIa } from './gestor'
import MetasModal from './MetasModal'
import { DICAS, DICAS_META, GUIAS, useGuia } from './guias'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Vazio, GuiaDaTela } from './ui'
import {
  AnelMeta, BarraMeta, BarrasDaSemana, ComparaLotes, Esqueleto, Funil, Rosca, Tendencia,
  type DiaDaSemana, type FatiaRosca, type LoteComparado, type PassagemFunil, type SemanaTendencia,
} from './graficos'

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const nomeMes = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`
/** Com base pequena a taxa oscila demais: só fica vermelha a partir desta base. */
const BASE_MINIMA = 5
const SEMANAS_TENDENCIA = 8
const CHAVE_NUMEROS = 'comercial-painel:ver-numeros'

const META_MES_PADRAO = { clientes_novos: 10, faturamento_projetos: 15000, mrr_novo: 2000 }

/** Texto da passagem entre as etapas do funil (mesma ordem de TAXAS_FUNIL). */
const PASSAGEM: Record<string, string> = {
  resposta: 'responderam', reuniao: 'marcaram reunião', comparecimento: 'compareceram', fechamento: 'fecharam',
}

const CANAIS_ROSCA: { label: string; canais: string[]; stroke: string; bg: string }[] = [
  { label: 'WhatsApp',  canais: ['whatsapp'],  stroke: 'stroke-emerald-400', bg: 'bg-emerald-400' },
  { label: 'Ligação',   canais: ['ligacao'],   stroke: 'stroke-indigo-400',  bg: 'bg-indigo-400' },
  { label: 'Instagram', canais: ['instagram'], stroke: 'stroke-fuchsia-400', bg: 'bg-fuchsia-400' },
  { label: 'Visita',    canais: ['visita'],    stroke: 'stroke-amber-400',   bg: 'bg-amber-400' },
  { label: 'Outros',    canais: [],            stroke: 'stroke-slate-500',   bg: 'bg-slate-500' },
]

type Situacao = 'sem_resposta' | 'respondeu' | 'agora_nao' | 'parou' | 'ganho'
const SITUACOES: { key: Situacao; label: string; stroke: string; bg: string }[] = [
  { key: 'sem_resposta', label: 'Sem resposta ainda', stroke: 'stroke-slate-500',   bg: 'bg-slate-500' },
  { key: 'respondeu',    label: 'Respondeu',          stroke: 'stroke-sky-400',     bg: 'bg-sky-400' },
  { key: 'agora_nao',    label: 'Agora não',          stroke: 'stroke-amber-400',   bg: 'bg-amber-400' },
  { key: 'parou',        label: 'Pediu para parar',   stroke: 'stroke-rose-400',    bg: 'bg-rose-400' },
  { key: 'ganho',        label: 'Ganho',              stroke: 'stroke-emerald-400', bg: 'bg-emerald-400' },
]

function situacaoDoLead(l: CrmLead): Situacao {
  if (l.status === 'ganho') return 'ganho'
  if (l.nao_contatar) return 'parou'
  if (l.retomar_em) return 'agora_nao'
  if (l.respondeu_em) return 'respondeu'
  return 'sem_resposta'
}

const fmtResumo = (v: number, moeda: boolean) => (moeda ? fmtBRLCompact(v) : String(Math.round(v)))

function lerPreferencia(): boolean {
  try { return localStorage.getItem(CHAVE_NUMEROS) === '1' } catch { return false }
}
function salvarPreferencia(v: boolean) {
  try { localStorage.setItem(CHAVE_NUMEROS, v ? '1' : '0') } catch { /* modo privado: só não lembra */ }
}

/** Comercial › Painel: a semana e o mês em gráficos, funil, lotes, tendência e reuniões. */
export default function Painel({ role }: { role: 'admin' | 'operator' }) {
  const isAdmin = role === 'admin'
  const hoje = hojeISO()
  const [semana, setSemana]       = useState(segundaDaSemana(hoje))
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState<string[] | null>(null)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [stages, setStages]       = useState<CrmStage[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [templates, setTemplates] = useState<CrmTemplate[]>([])
  const [semanaLinhas, setSemanaLinhas] = useState<CrmDesempenhoLinha[]>([])
  const [mesLinhas, setMesLinhas] = useState<CrmDesempenhoLinha[]>([])
  const [metas, setMetas]         = useState<CrmMetaSemana[]>([])
  const [metaMes, setMetaMes]     = useState<CrmMetaMes | null>(null)
  const [reunioes, setReunioes]   = useState<ReuniaoComLead[]>([])
  const [escopo, setEscopo]       = useState<string>('equipe')
  const [editarMetas, setEditarMetas] = useState(false)
  const [verNumeros, setVerNumeros] = useState(lerPreferencia)

  // Gráficos: cada bloco com o seu carregamento
  const [dias, setDias]           = useState<CrmDesempenhoLinha[][] | null>(null)
  const [tarefas, setTarefas]     = useState<{ previstas: TarefaResumo[]; feitas: TarefaResumo[] } | null>(null)
  const [erroSemana, setErroSemana] = useState('')
  const [lotes, setLotes]         = useState<{ lotes: CrmLote[]; reguas: Map<string, string>; leads: CrmLead[]; tarefas: CrmTask[] } | null>(null)
  const [historico, setHistorico] = useState<{ semanas: string[]; linhas: CrmDesempenhoLinha[][]; metas: CrmMetaSemana[] } | null>(null)

  const domingo = addDias(semana, 6)
  // Mês do painel: o de hoje na semana atual; numa semana passada, o mês do domingo dela
  const mes = inicioDoMes(domingo < hoje ? domingo : hoje)
  const semanaAtual = semana === segundaDaSemana(hoje)

  const carregar = useCallback(async () => {
    setLoading(true)
    const ok = await comercialDisponivel()
    if (!ok.segmentos || !ok.lotes) {
      setPendente(['044_comercial_segmentos.sql', '045_comercial_lotes.sql', '046_comercial_templates.sql', '047_comercial_reunioes_metas.sql'])
      setLoading(false)
      return
    }
    const [eu, rs, rm, mt, mm, stg, sg, tp, reun] = await Promise.all([
      carregarEu(),
      supabase.rpc('crm_realizado_semana', { p_semana: semana }),
      supabase.rpc('crm_desempenho', { p_inicio: mes, p_fim: proximoMes(mes), p_por: 'responsavel' }),
      supabase.from('crm_metas_semana').select('*').eq('semana_inicio', semana),
      supabase.from('crm_metas_mes').select('*').eq('mes', mes).maybeSingle(),
      supabase.from('crm_stages').select('*').order('posicao'),
      supabase.from('crm_segments').select('*'),
      ok.templates ? supabase.from('crm_templates').select('*') : Promise.resolve({ data: [] }),
      reunioesDisponivel().then(d => (d
        ? reunioesDoPeriodo(dataHoraISO(semana, '00:00'), dataHoraISO(addDias(semana, 7), '00:00'))
        : { data: [] as ReuniaoComLead[], erro: null })),
    ])
    if (rs.error || rm.error || mt.error) {
      setPendente(['047_comercial_reunioes_metas.sql'])
      setLoading(false)
      return
    }
    setPendente(null)
    setMe(eu.me)
    setProfiles(eu.profiles)
    if (!isAdmin && eu.me) setEscopo(eu.me.id)
    setSemanaLinhas((rs.data ?? []) as CrmDesempenhoLinha[])
    setMesLinhas((rm.data ?? []) as CrmDesempenhoLinha[])
    setMetas((mt.data ?? []) as CrmMetaSemana[])
    setMetaMes((mm.data ?? null) as CrmMetaMes | null)
    setStages((stg.data ?? []) as CrmStage[])
    setSegmentos((sg.data ?? []) as CrmSegment[])
    setTemplates((tp.data ?? []) as CrmTemplate[])
    setReunioes(reun.data)
    if (reun.erro) setErro('Erro ao carregar as reuniões: ' + reun.erro)
    setLoading(false)
  }, [semana, mes, isAdmin])

  // Semana dia a dia + tarefas da semana (evolução e rosca de canais)
  const carregarSemana = useCallback(async () => {
    setDias(null)
    setTarefas(null)
    const [d, t] = await Promise.all([desempenhoPorDia(semana), tarefasDaSemana(semana)])
    setErroSemana(d.error ?? t.error ?? '')
    setDias(d.dias)
    setTarefas({ previstas: t.previstas, feitas: t.feitas })
  }, [semana])

  // Últimas 8 semanas até a semana escolhida
  const carregarHistorico = useCallback(async () => {
    setHistorico(null)
    const semanas = Array.from({ length: SEMANAS_TENDENCIA }, (_, i) => addDias(semana, -7 * (SEMANAS_TENDENCIA - 1 - i)))
    const r = await desempenhoPorSemana(semanas)
    setHistorico({ semanas, linhas: r.linhas, metas: r.metas })
  }, [semana])

  const carregarLotes = useCallback(async () => {
    setLotes(null)
    const r = await lotesAtivos()
    if (r.error) setErro('Erro ao carregar os lotes: ' + r.error)
    setLotes({ lotes: r.lotes, reguas: r.reguas, leads: r.leads, tarefas: r.tarefas })
  }, [])

  useEffect(() => { carregar() }, [carregar])
  useEffect(() => { carregarSemana() }, [carregarSemana])
  useEffect(() => { carregarHistorico() }, [carregarHistorico])
  useEffect(() => { carregarLotes() }, [carregarLotes])

  function atualizarTudo() {
    carregar()
    carregarSemana()
    carregarHistorico()
    carregarLotes()
  }

  const nomeDe = useMemo(() => new Map(profiles.map(p => [p.id, p.full_name?.trim() || 'Sem nome'])), [profiles])

  // Pessoas que aparecem: quem tem meta ou realizado na semana
  const pessoas = useMemo(() => {
    const ids = new Set<string>()
    for (const l of semanaLinhas) if (!l.total && l.chave) ids.add(l.chave)
    for (const m of metas) if (m.responsavel_id) ids.add(m.responsavel_id)
    return [...ids].map(id => ({ id, nome: nomeDe.get(id) ?? 'Sem nome' })).sort((a, b) => a.nome.localeCompare(b.nome))
  }, [semanaLinhas, metas, nomeDe])

  const linhaDe = (linhas: CrmDesempenhoLinha[], chave: string) =>
    (chave === 'equipe' ? linhas.find(l => l.total) : linhas.find(l => !l.total && l.chave === chave)) ?? linhaZerada()
  const metaDoEscopo = (lista: CrmMetaSemana[]) => {
    if (escopo !== 'equipe') return metaDaPessoa(lista, escopo)
    const e = metaDaEquipe(lista)
    return e.origem === 'nenhuma' ? null : e.meta
  }
  const nomeEscopo = escopo === 'equipe' ? 'a equipe' : nomeDe.get(escopo) ?? 'a pessoa'

  const realizado = linhaDe(semanaLinhas, escopo)
  const equipe = metaDaEquipe(metas)
  const meta = metaDoEscopo(metas)
  const semMeta = !meta

  const ritmo = ritmoDaSemana(semana, hoje)
  const leituras = lerMetas(realizado, meta, ritmo)
  const resumo = resumoDaSemana(leituras, fmtResumo)

  const mesEscopo = linhaDe(mesLinhas, escopo)
  const mesAtual = inicioDoMes(hoje) === mes
  const ritmoMes = ritmoDoMes(mes, hoje)

  // ── Dados dos gráficos (derivados, sem buscar) ──
  const diasGrafico: DiaDaSemana[] | null = useMemo(() => {
    if (!dias || !tarefas) return null
    const todos = dias.map((linhas, i) => {
      const dia = addDias(semana, i)
      const linha = (escopo === 'equipe' ? linhas.find(l => l.total) : linhas.find(l => !l.total && l.chave === escopo)) ?? linhaZerada()
      const previstos = tarefas.previstas.filter(t => t.due_date === dia && !cancelada(t) && (escopo === 'equipe' || t.responsavel_id === escopo)).length
      return { dia, rotulo: diaSemana(dia), feitos: Number(linha.toques) || 0, previstos, hoje: dia === hoje, futuro: dia > hoje }
    })
    // sábado e domingo só aparecem se tiveram algum toque
    return todos.filter((d, i) => i < 5 || d.feitos > 0 || d.previstos > 0 || d.hoje)
  }, [dias, tarefas, semana, escopo, hoje])

  const fatiasCanal: FatiaRosca[] | null = useMemo(() => {
    if (!tarefas) return null
    const feitas = tarefas.feitas.filter(t => !['pulado', 'cancelado'].includes(t.resultado ?? 'feito') && (escopo === 'equipe' || t.responsavel_id === escopo))
    const conhecidos = CANAIS_ROSCA.flatMap(c => c.canais)
    return CANAIS_ROSCA.map(c => ({
      label: c.label, stroke: c.stroke, bg: c.bg,
      valor: feitas.filter(t => (c.canais.length ? c.canais.includes(t.canal ?? '') : !conhecidos.includes(t.canal ?? ''))).length,
    }))
  }, [tarefas, escopo])

  const leadsDosLotes = useMemo(
    () => (lotes ? lotes.leads.filter(l => escopo === 'equipe' || l.responsavel_id === escopo) : null),
    [lotes, escopo])

  const fatiasSituacao: FatiaRosca[] | null = useMemo(() => {
    if (!leadsDosLotes) return null
    const conta = new Map<Situacao, number>()
    for (const l of leadsDosLotes) { const s = situacaoDoLead(l); conta.set(s, (conta.get(s) ?? 0) + 1) }
    return SITUACOES.map(s => ({ label: s.label, stroke: s.stroke, bg: s.bg, valor: conta.get(s.key) ?? 0 }))
  }, [leadsDosLotes])

  const lotesComparados: LoteComparado[] | null = useMemo(() => {
    if (!lotes || !leadsDosLotes) return null
    return lotes.lotes.flatMap(lote => {
      const leads = leadsDosLotes.filter(l => l.lote_id === lote.id)
      if (escopo !== 'equipe' && leads.length === 0) return []
      const ids = new Set(leads.map(l => l.id))
      const m = metricasLote(leads, lotes.tarefas.filter(t => t.lote_id === lote.id && ids.has(t.lead_id)), stages)
      return [{
        id: lote.id, nome: lote.nome, regua: lote.cadence_id ? lotes.reguas.get(lote.cadence_id) ?? null : null,
        abordados: m.abordados, taxaResposta: m.taxaResposta, taxaReuniao: m.taxaReuniao, aderencia: m.aderencia,
      }]
    })
  }, [lotes, leadsDosLotes, escopo, stages])

  const semanasTendencia: SemanaTendencia[] | null = useMemo(() => {
    if (!historico) return null
    return historico.semanas.map((s, i) => {
      const l = (escopo === 'equipe' ? historico.linhas[i].find(x => x.total) : historico.linhas[i].find(x => !x.total && x.chave === escopo)) ?? linhaZerada()
      const doDia = historico.metas.filter(m => m.semana_inicio === s)
      let ms: Record<CampoMeta, number> | null
      if (escopo === 'equipe') { const e = metaDaEquipe(doDia); ms = e.origem === 'nenhuma' ? null : e.meta }
      else ms = metaDaPessoa(doDia, escopo)
      return {
        semana: s, rotulo: fmtDataBR(s).slice(0, 5), reunioes: Number(l.reunioes_marcadas) || 0, fechamentos: Number(l.fechamentos) || 0,
        metaReunioes: ms?.reunioes_marcadas || null, metaFechamentos: ms?.fechamentos || null, atual: s === semana,
      }
    })
  }, [historico, escopo, semana])

  const etapasFunil = [
    { label: 'Abordados',   valor: mesEscopo.abordados,           dica: DICAS.abordados },
    { label: 'Responderam', valor: mesEscopo.respostas,           dica: DICAS.respostas },
    { label: 'Reuniões',    valor: mesEscopo.reunioes_marcadas,   dica: DICAS.reunioesMarcadas },
    { label: 'Realizadas',  valor: mesEscopo.reunioes_realizadas, dica: DICAS.reunioesRealizadas },
    { label: 'Ganhos',      valor: mesEscopo.fechamentos,         dica: DICAS.ganhos },
  ]
  const passagens: PassagemFunil[] = TAXAS_FUNIL.map(t => {
    const den = t.den(mesEscopo)
    return { key: t.key, texto: PASSAGEM[t.key], taxa: taxa(t.num(mesEscopo), den), ref: t.ref, base: den < BASE_MINIMA, dica: `${t.label}: ${t.para} ÷ ${t.de}` }
  })
  const gargalo = gargaloFunil(mesEscopo, BASE_MINIMA)
  const dicaGargalo = TAXAS_FUNIL.find(t => t.key === gargalo)?.dica

  const metasMes = [
    { label: 'Clientes novos',          realizado: mesEscopo.fechamentos,          meta: Number(metaMes?.clientes_novos ?? META_MES_PADRAO.clientes_novos) },
    { label: 'Faturamento de projetos', realizado: Number(mesEscopo.faturamento),  meta: Number(metaMes?.faturamento_projetos ?? META_MES_PADRAO.faturamento_projetos), moeda: true },
    { label: 'MRR novo',                realizado: Number(mesEscopo.mrr),          meta: Number(metaMes?.mrr_novo ?? META_MES_PADRAO.mrr_novo), moeda: true },
  ]

  const reunioesVisiveis = isAdmin ? reunioes
    : reunioes.filter(r => r.responsavel_id === me?.id || r.lead?.responsavel_id === me?.id)

  const ctx = { stages, autor: me?.nome ?? null }
  const guia = useGuia('com-painel')
  // Briefing do gestor IA: só para quem está em gestor_ia_usuarios (some sem a 050)
  const [gestor, setGestor] = useState(false)
  useEffect(() => {
    let vivo = true
    souGestorIa().then(v => { if (vivo) setGestor(v) })
    return () => { vivo = false }
  }, [])

  function aplicarReuniao(m: Mudancas) {
    if (m.erro) setErro('Erro ao salvar a reunião: ' + m.erro)
    carregar()
  }

  function alternarNumeros() {
    setVerNumeros(v => { salvarPreferencia(!v); return !v })
  }

  if (loading && !semanaLinhas.length && !pendente) return <Carregando />
  if (pendente) return <MigrationPendente arquivos={pendente} onRetry={carregar} />

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto pb-6">
      <ErroBanner erro={erro} onClose={() => setErro('')} />

      <Cabecalho Icon={Gauge} titulo="Painel comercial"
        subtitulo={`Semana de ${fmtDataBR(semana)} a ${fmtDataBR(domingo)}${semanaAtual ? ' · esta semana' : ''}`} guia={guia}>
        <div className="flex items-center gap-1">
          <BotaoIcone onClick={() => setSemana(addDias(semana, -7))} title="Semana anterior"><ChevronLeft className="w-3.5 h-3.5" /></BotaoIcone>
          {!semanaAtual && (
            <button onClick={() => setSemana(segundaDaSemana(hoje))}
              className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 text-xs hover:text-white">
              Esta semana
            </button>
          )}
          <BotaoIcone onClick={() => setSemana(addDias(semana, 7))} title="Próxima semana"><ChevronRight className="w-3.5 h-3.5" /></BotaoIcone>
        </div>
        <BotaoIcone onClick={atualizarTudo} title="Atualizar"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></BotaoIcone>
        {isAdmin && (
          <button onClick={() => setEditarMetas(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors shadow-lg shadow-indigo-500/20">
            <Target className="w-4 h-4" /> Metas
          </button>
        )}
      </Cabecalho>

      {gestor && <BriefingCard />}

      <GuiaDaTela estado={guia} guia={GUIAS['com-painel']} />

      {/* ── 1. Semana em um olhar ── */}
      <Bloco titulo="Semana em um olhar" Icon={Target}
        extra={isAdmin && (
          <div className="flex flex-wrap gap-1">
            {[{ id: 'equipe', nome: 'Equipe' }, ...pessoas].map(p => (
              <button key={p.id} onClick={() => setEscopo(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  escopo === p.id ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-500/30' : 'text-slate-400 hover:text-white hover:bg-white/[0.05]'}`}>
                {p.nome}
              </button>
            ))}
          </div>
        )}>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] gap-6 items-center">
          <div className="space-y-3">
            <p className="text-white text-base leading-snug font-medium">{resumo}</p>
            <p className="text-slate-500 text-[11px] leading-relaxed">
              {semanaAtual
                ? <>Esperado até hoje: <span className="text-slate-300 tabular-nums">{Math.round(ritmo * 100)}%</span> da meta ({Math.round(ritmo * 5)} de 5 dias úteis). O traço branco no anel marca esse ponto.</>
                : ritmo === 1 ? 'Semana encerrada: o esperado era 100% da meta.' : 'Semana que ainda não começou.'}
            </p>
            {semMeta && (
              <p className="text-slate-500 text-[11px]">
                {isAdmin ? 'Para definir, clique em "Metas".' : 'Quem define as metas é o admin.'}
              </p>
            )}
            {escopo === 'equipe' && equipe.origem === 'soma' && (
              <p className="text-slate-500 text-[11px]">Meta da equipe = soma das metas individuais.</p>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-5">
            {leituras.map(l => (
              <AnelMeta key={l.campo} label={l.label} realizado={l.realizado} meta={l.meta} ritmo={ritmo}
                status={l.status} moeda={l.moeda} dica={`${DICAS_META[l.campo] ?? ''}\n${DICAS.anel}`} />
            ))}
          </div>
        </div>
      </Bloco>

      {/* ── 2. Evolução da semana · 3. Mês ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Bloco titulo="Evolução da semana · toques" Icon={CalendarDays} dica={DICAS.evolucao}>
          {erroSemana ? <ErroBloco texto={erroSemana} />
            : diasGrafico ? <BarrasDaSemana dias={diasGrafico} metaSemana={meta?.toques ?? 0} />
            : <Esqueleto altura="h-56" />}
        </Bloco>

        <Bloco titulo={`Mês · ${nomeMes(mes)}`} Icon={TrendingUp} dica={DICAS.mesBarra}>
          {!metaMes && (
            <p className="text-slate-500 text-[11px] mb-3">
              Sem meta do mês cadastrada: valendo o padrão (10 clientes, R$ 15 mil de projetos, R$ 2 mil de MRR).
            </p>
          )}
          {escopo !== 'equipe' && (
            <p className="text-slate-500 text-[11px] mb-3">A meta do mês é da equipe: as barras mostram a parte de {nomeEscopo}.</p>
          )}
          <div className="space-y-5">
            {metasMes.map(m => {
              const projecao = mesAtual ? projetarMes(m.realizado, hoje) : m.realizado
              return (
                <BarraMeta key={m.label} label={m.label} realizado={m.realizado} meta={m.meta} projecao={projecao}
                  ritmo={ritmoMes} status={statusProjecao(projecao, m.meta)} moeda={m.moeda} mesAtual={mesAtual} dica={DICAS.mesBarra} />
              )
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-4 text-[10px] text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />realizado</span>
            {mesAtual && <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-300/30" />projeção</span>}
            <span className="inline-flex items-center gap-1.5"><span className="w-px h-3 bg-white" />meta</span>
          </div>
          <p className="text-slate-600 text-[10px] mt-2">Faturamento de projetos = implantação dos ganhos, sem mensalidades.</p>
        </Bloco>
      </div>

      {/* ── 4. Funil · 5. Toques por canal ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Bloco titulo={escopo === 'equipe' ? 'Funil do mês' : `Funil do mês · ${nomeEscopo}`} Icon={AlertTriangle} dica={DICAS.funil}>
          <Funil etapas={etapasFunil} passagens={passagens} gargalo={gargalo} />
          {gargalo && dicaGargalo && (
            <p className="mt-3 px-3 py-2 rounded-xl bg-rose-500/[0.06] border border-rose-500/20 text-rose-100/90 text-[11px]">{dicaGargalo}</p>
          )}
        </Bloco>

        <Bloco titulo="Toques da semana por canal" Icon={PieChart} dica={DICAS.porCanal}>
          {erroSemana ? <ErroBloco texto={erroSemana} />
            : fatiasCanal ? <Rosca fatias={fatiasCanal} rotuloTotal="toques feitos" vazio="Nenhum toque feito nesta semana ainda." dica={DICAS.porCanal} />
            : <Esqueleto />}
        </Bloco>
      </div>

      {/* ── 6. Lotes ativos · situação dos leads ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
        <Bloco titulo="Lotes ativos lado a lado" Icon={Layers} dica={DICAS.lotes}>
          {!lotesComparados ? <Esqueleto />
            : lotesComparados.length === 0
              ? <p className="text-slate-500 text-xs py-6 text-center">Nenhum lote ativo{escopo !== 'equipe' ? ` com leads de ${nomeEscopo}` : ''}.</p>
              : <ComparaLotes lotes={lotesComparados} />}
        </Bloco>

        <Bloco titulo="Situação dos leads em cadência" Icon={PieChart} dica={DICAS.situacao}>
          {fatiasSituacao
            ? <Rosca fatias={fatiasSituacao} rotuloTotal="leads nos lotes ativos" vazio="Nenhum lead em lote ativo." dica={DICAS.situacao} />
            : <Esqueleto />}
        </Bloco>
      </div>

      {/* ── 7. Tendência ── */}
      <Bloco titulo={`Tendência · ${SEMANAS_TENDENCIA} semanas`} Icon={LineChart} dica={DICAS.tendencia}>
        {semanasTendencia ? <Tendencia semanas={semanasTendencia} /> : <Esqueleto altura="h-56" />}
      </Bloco>

      {/* ── 8. Ranking da semana (admin) ── */}
      {isAdmin && pessoas.length > 0 && (
        <Bloco titulo="Por pessoa nesta semana" Icon={Users}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-[10px] font-mono uppercase tracking-[0.12em]">
                  {([
                    ['Pessoa'], ['Toques', DICAS_META.toques], ['Ligações', DICAS_META.ligacoes], ['Visitas', DICAS_META.visitas],
                    ['Respostas', DICAS_META.respostas], ['Reun. marc.', DICAS_META.reunioes_marcadas],
                    ['Reun. real.', DICAS_META.reunioes_realizadas], ['Fech.', DICAS_META.fechamentos],
                    ['Faturamento', DICAS.faturamento], ['Aderência', DICAS.aderencia],
                  ] as [string, string?][]).map(([h, dica], i) => (
                    <th key={h} title={dica} className={`font-medium py-2 px-2 ${i === 0 ? 'text-left' : 'text-right cursor-help'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pessoas.map(p => {
                  const l = linhaDe(semanaLinhas, p.id)
                  const mp = metaDaPessoa(metas, p.id)
                  const ad = aderencia(l)
                  const cel = (v: number, campo: CampoMeta) => (
                    <td className="py-2 px-2 text-right tabular-nums text-slate-200">
                      {v}{mp?.[campo] ? <span className="text-slate-500">/{mp[campo]}</span> : null}
                    </td>
                  )
                  return (
                    <tr key={p.id} onClick={() => setEscopo(p.id)} className="border-t border-white/[0.05] cursor-pointer hover:bg-white/[0.02]">
                      <td className="py-2 px-2 text-white font-medium">{p.nome}</td>
                      {cel(l.toques, 'toques')}
                      {cel(l.ligacoes, 'ligacoes')}
                      {cel(l.visitas, 'visitas')}
                      {cel(l.respostas, 'respostas')}
                      {cel(l.reunioes_marcadas, 'reunioes_marcadas')}
                      {cel(l.reunioes_realizadas, 'reunioes_realizadas')}
                      {cel(l.fechamentos, 'fechamentos')}
                      <td className="py-2 px-2 text-right tabular-nums text-emerald-300">{fmtBRLCompact(Number(l.faturamento))}</td>
                      <td className={`py-2 px-2 text-right tabular-nums ${corAderencia(ad)}`}>{ad === null ? '—' : `${ad}%`}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Bloco>
      )}

      {/* ── 9. Reuniões da semana ── */}
      <Bloco titulo="Reuniões da semana" Icon={CalendarClock}>
        {reunioesVisiveis.length === 0 ? (
          <Vazio Icon={CalendarClock} titulo="Nenhuma reunião nesta semana"
            texto='Reuniões marcadas no "Respondeu" ou no painel do lead aparecem aqui, com as confirmações.' />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {reunioesVisiveis.map(r => (
              <ReuniaoCard key={r.id} reuniao={r} lead={r.lead} mostrarLead
                ctx={{ ...ctx, responsavel: { id: r.responsavel_id ?? me?.id ?? null, nome: nomeDe.get(r.responsavel_id ?? '') ?? me?.nome ?? null } }}
                mensagemConfirmacao={r.lead ? confirmacaoDoLead(templates, segmentos, r.lead, me?.primeiroNome ?? '') : () => ''}
                onMudancas={aplicarReuniao} />
            ))}
          </div>
        )}
      </Bloco>

      {/* ── 10. Ver números ── */}
      <div className="rounded-2xl bg-white/[0.02] border border-white/[0.07]">
        <button onClick={alternarNumeros} aria-expanded={verNumeros}
          className="w-full flex items-center gap-2 px-5 py-4 text-left">
          <ListOrdered className="w-3.5 h-3.5 text-indigo-400" />
          <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">Ver números</span>
          <span className="text-slate-600 text-[11px] hidden sm:inline">meta × realizado de todas as métricas, mês e taxas do funil</span>
          <span className="flex-1" />
          <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${verNumeros ? 'rotate-180' : ''}`} />
        </button>
        {verNumeros && (
          <div className="px-5 pb-5 space-y-6 border-t border-white/[0.05] pt-5">
            <div>
              <p className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500 mb-3">
                <BarChart3 className="w-3.5 h-3.5" />Meta da semana × realizado
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
                {METRICAS_META.map(mt => (
                  <BarraNumero key={mt.campo} label={mt.label} dica={DICAS_META[mt.campo]} moeda={mt.moeda} minimo={mt.minimo}
                    realizado={mt.realizado(realizado)} meta={meta?.[mt.campo as CampoMeta] ?? 0}
                    ritmo={mt.minimo ? null : ritmo}
                    semVenda={mt.minimo && realizado.fechamentos === 0} />
                ))}
                <Aderencia linha={realizado} />
              </div>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-4">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500">Mês · {nomeMes(mes)}</p>
                {metasMes.map(m => (
                  <LinhaMes key={m.label} label={m.label} moeda={m.moeda} realizado={m.realizado} meta={m.meta} hoje={hoje} mes={mes} />
                ))}
              </div>
              <div className="space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500 mb-2">Taxas do funil</p>
                {TAXAS_FUNIL.map(t => {
                  const den = t.den(mesEscopo)
                  const v = taxa(t.num(mesEscopo), den)
                  const baixa = v !== null && den >= BASE_MINIMA && v < t.ref
                  return (
                    <div key={t.key} className={`px-3 py-2 rounded-xl border ${baixa ? 'bg-red-500/[0.06] border-red-500/20' : 'bg-white/[0.02] border-white/[0.05]'}`}>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-slate-300 flex-1 min-w-[140px]">{t.label} <span className="text-slate-600 text-[10px]">({t.para} ÷ {t.de})</span></span>
                        <span className={`font-bold tabular-nums ${baixa ? 'text-red-300' : v !== null && v >= t.ref ? 'text-emerald-300' : 'text-slate-200'}`}>
                          {v === null ? '—' : `${v}%`}
                        </span>
                        <span className="text-slate-500 text-[10px] tabular-nums w-16 text-right">ref. {t.ref}%</span>
                      </div>
                      {baixa && <p className="text-red-200/80 text-[11px] mt-1">{t.dica}</p>}
                      {v !== null && den < BASE_MINIMA && <p className="text-slate-600 text-[10px] mt-0.5">base pequena ({den}): ainda não dá para tirar conclusão</p>}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {editarMetas && (
        <MetasModal
          semana={semana}
          mes={mes}
          profiles={profiles}
          metas={metas}
          metaMes={metaMes}
          onClose={() => setEditarMetas(false)}
          onSaved={() => { setEditarMetas(false); atualizarTudo() }}
        />
      )}
    </div>
  )
}

// ── Peças ─────────────────────────────────────────────────────────────────────

function BotaoIcone({ onClick, title, children }: { onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title}
      className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-400 hover:text-white transition-colors">
      {children}
    </button>
  )
}

function Bloco({ titulo, Icon, extra, dica, children }: {
  titulo: string; Icon: typeof Target; extra?: React.ReactNode; dica?: string; children: React.ReactNode
}) {
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07] min-w-0">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <p title={dica} className={`flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400 ${dica ? 'cursor-help' : ''}`}>
          <Icon className="w-3.5 h-3.5 text-indigo-400" />{titulo}
        </p>
        <span className="flex-1" />
        {extra}
      </div>
      {children}
    </div>
  )
}

function ErroBloco({ texto }: { texto: string }) {
  return <p className="text-amber-300/80 text-xs py-6 text-center">Não foi possível carregar: {texto}</p>
}

const fmt = (v: number, moeda?: boolean) => (moeda ? fmtBRLCompact(v) : String(Math.round(v * 10) / 10))

function BarraNumero({ label, dica, realizado, meta, moeda, minimo, ritmo, semVenda }: {
  label: string; dica?: string; realizado: number; meta: number; moeda?: boolean; minimo?: boolean; ritmo: number | null; semVenda?: boolean
}) {
  const pct = progresso(realizado, meta)
  if (minimo) {
    const ok = !semVenda && meta > 0 && realizado >= meta
    return (
      <div title={dica}>
        <div className="flex items-baseline justify-between text-xs mb-1">
          <span className="text-slate-300">{label}</span>
          <span className="tabular-nums">
            <span className={semVenda ? 'text-slate-500' : ok ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
              {semVenda ? 'sem venda' : fmtBRL(realizado)}
            </span>
            {meta > 0 && <span className="text-slate-500"> · mínimo {fmtBRLCompact(meta)}</span>}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-white/[0.05]" />
      </div>
    )
  }
  const largura = Math.min(100, pct ?? 0)
  const cor = pct === null ? 'bg-slate-500/50' : pct >= 100 ? 'bg-emerald-500' : ritmo !== null && pct / 100 >= ritmo ? 'bg-indigo-500' : 'bg-amber-500'
  return (
    <div title={ritmo !== null && meta > 0 ? `${dica ?? label}\n${DICAS.ritmo}` : dica}>
      <div className="flex items-baseline justify-between text-xs mb-1">
        <span className="text-slate-300">{label}</span>
        <span className="tabular-nums">
          <span className="text-white font-semibold">{fmt(realizado, moeda)}</span>
          {meta > 0
            ? <span className="text-slate-500"> / {fmt(meta, moeda)} · {pct}%</span>
            : <span className="text-slate-600"> · sem meta</span>}
        </span>
      </div>
      <div className="relative h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
        <div className={`h-full rounded-full transition-all ${cor}`} style={{ width: `${largura}%` }} />
        {ritmo !== null && meta > 0 && ritmo > 0 && ritmo < 1 && (
          <div className="absolute top-0 h-full w-px bg-white/50" style={{ left: `${ritmo * 100}%` }} title="Ritmo esperado até hoje" />
        )}
      </div>
    </div>
  )
}

const corAderencia = (v: number | null) => (v === null ? 'text-slate-500' : v >= 80 ? 'text-emerald-300' : v >= 60 ? 'text-amber-300' : 'text-red-300')

function Aderencia({ linha }: { linha: CrmDesempenhoLinha }) {
  const v = aderencia(linha)
  return (
    <div title={DICAS.aderencia}>
      <div className="flex items-baseline justify-between text-xs mb-1">
        <span className="text-slate-300">Aderência à régua <span className="text-slate-600 text-[10px]">(toques feitos no dia previsto)</span></span>
        <span className="tabular-nums">
          <span className={`font-semibold ${corAderencia(v)}`}>{v === null ? '—' : `${v}%`}</span>
          <span className="text-slate-500"> · {linha.toques_no_dia}/{linha.toques_previstos}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
        <div className={`h-full rounded-full ${v === null ? '' : v >= 80 ? 'bg-emerald-500' : v >= 60 ? 'bg-amber-500' : 'bg-red-500'}`}
          style={{ width: `${v ?? 0}%` }} />
      </div>
    </div>
  )
}

function LinhaMes({ label, realizado, meta, moeda, hoje, mes }: {
  label: string; realizado: number; meta: number; moeda?: boolean; hoje: string; mes: string
}) {
  const doMesAtual = inicioDoMes(hoje) === mes
  const projecao = doMesAtual ? projetarMes(realizado, hoje) : realizado
  const pct = progresso(realizado, meta)
  const pctProj = progresso(projecao, meta)
  const f = (v: number) => (moeda ? fmtBRLCompact(v) : String(Math.round(v)))
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs mb-1">
        <span className="text-slate-300">{label}</span>
        <span className="tabular-nums">
          <span className="text-white font-semibold">{f(realizado)}</span>
          <span className="text-slate-500"> / {f(meta)}{pct !== null ? ` · ${pct}%` : ''}</span>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-white/[0.05] overflow-hidden">
        <div className={`h-full rounded-full ${pct !== null && pct >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
          style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
      </div>
      {doMesAtual && (
        <p className={`text-[10px] mt-1 ${pctProj !== null && pctProj >= 100 ? 'text-emerald-300/80' : 'text-amber-300/80'}`}>
          No ritmo atual: {f(projecao)} no fim do mês{pctProj !== null ? ` (${pctProj}% da meta)` : ''}
        </p>
      )}
    </div>
  )
}
