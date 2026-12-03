import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Gauge, ChevronLeft, ChevronRight, RefreshCw, Target, CalendarClock, AlertTriangle, TrendingUp, Users,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmDesempenhoLinha, CrmMetaMes, CrmMetaSemana, CrmProfile, CrmSegment, CrmStage, CrmTemplate,
} from '../../lib/types'
import { addDias, fmtBRL, fmtBRLCompact, fmtDataBR, hojeISO } from '../crm/constants'
import { carregarEu, comercialDisponivel, type Eu } from './dados'
import {
  METRICAS_META, TAXAS_FUNIL, aderencia, inicioDoMes, linhaZerada, metaDaEquipe, metaDaPessoa,
  progresso, projetarMes, proximoMes, segundaDaSemana, taxa, type CampoMeta,
} from './metas'
import { dataHoraISO, reunioesDoPeriodo, reunioesDisponivel, type ReuniaoComLead } from './reunioes'
import type { Mudancas } from './fluxo'
import { confirmacaoDoLead } from './templates'
import ReuniaoCard from './ReuniaoCard'
import BriefingCard from './BriefingCard'
import { souGestorIa } from './gestor'
import MetasModal from './MetasModal'
import { DICAS, DICAS_META, GUIAS, useGuia } from './guias'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Vazio, GuiaDaTela } from './ui'

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const nomeMes = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`
/** Com base pequena a taxa oscila demais: só fica vermelha a partir desta base. */
const BASE_MINIMA = 5

/** Comercial › Painel: meta da semana × realizado, mês, funil com referência e reuniões da semana. */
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
    if (rs.error || mt.error) {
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

  useEffect(() => { carregar() }, [carregar])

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

  const realizado = linhaDe(semanaLinhas, escopo)
  const equipe = metaDaEquipe(metas)
  const meta = escopo === 'equipe' ? equipe.meta : metaDaPessoa(metas, escopo)
  const semMeta = escopo === 'equipe' ? equipe.origem === 'nenhuma' : !meta

  // Ritmo esperado: fração dos dias úteis da semana que já passaram
  const ritmo = semanaAtual
    ? Math.min(5, Math.max(0, (new Date(`${hoje}T00:00:00`).getDay() + 6) % 7 + 1)) / 5
    : domingo < hoje ? 1 : 0

  const mesEscopo = isAdmin ? linhaDe(mesLinhas, 'equipe') : linhaDe(mesLinhas, me?.id ?? '')
  const mesEquipe = linhaDe(mesLinhas, 'equipe')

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
        <BotaoIcone onClick={carregar} title="Atualizar"><RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /></BotaoIcone>
        {isAdmin && (
          <button onClick={() => setEditarMetas(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors shadow-lg shadow-indigo-500/20">
            <Target className="w-4 h-4" /> Metas
          </button>
        )}
      </Cabecalho>

      {gestor && <BriefingCard />}

      <GuiaDaTela estado={guia} guia={GUIAS['com-painel']} />

      {/* ── Meta da semana × realizado ── */}
      <Bloco titulo="Meta da semana × realizado" Icon={Target}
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
        {semMeta && (
          <p className="text-slate-500 text-[11px] mb-3">
            {isAdmin ? 'Sem meta definida para esta semana — clique em "Metas" para definir.' : 'Sem meta definida para você nesta semana.'}
          </p>
        )}
        {escopo === 'equipe' && equipe.origem === 'soma' && (
          <p className="text-slate-500 text-[11px] mb-3">Meta da equipe = soma das metas individuais.</p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
          {METRICAS_META.map(mt => (
            <BarraMeta key={mt.campo} label={mt.label} dica={DICAS_META[mt.campo]} moeda={mt.moeda} minimo={mt.minimo}
              realizado={mt.realizado(realizado)} meta={meta?.[mt.campo as CampoMeta] ?? 0}
              ritmo={mt.minimo ? null : ritmo}
              semVenda={mt.minimo && realizado.fechamentos === 0} />
          ))}
          <Aderencia linha={realizado} />
        </div>
      </Bloco>

      {/* ── Ranking da semana (admin) ── */}
      {isAdmin && pessoas.length > 0 && (
        <Bloco titulo="Por pessoa nesta semana" Icon={Users}>
          <div className="overflow-x-auto -mx-1">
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ── Mês ── */}
        <Bloco titulo={`Mês · ${nomeMes(mes)}`} Icon={TrendingUp}>
          {!metaMes && (
            <p className="text-slate-500 text-[11px] mb-3">
              Sem meta do mês cadastrada — valendo o padrão (10 clientes, R$ 15 mil de projetos, R$ 2 mil de MRR).
            </p>
          )}
          <div className="space-y-4">
            <LinhaMes label="Clientes novos" realizado={mesEquipe.fechamentos}
              meta={metaMes?.clientes_novos ?? 10} hoje={hoje} mes={mes} />
            <LinhaMes label="Faturamento de projetos" moeda realizado={Number(mesEquipe.faturamento)}
              meta={Number(metaMes?.faturamento_projetos ?? 15000)} hoje={hoje} mes={mes} />
            <LinhaMes label="MRR novo" moeda realizado={Number(mesEquipe.mrr)}
              meta={Number(metaMes?.mrr_novo ?? 2000)} hoje={hoje} mes={mes} />
          </div>
          <p className="text-slate-600 text-[10px] mt-3">Faturamento de projetos = implantação dos ganhos, sem mensalidades.</p>
        </Bloco>

        {/* ── Funil do mês ── */}
        <Bloco titulo={isAdmin ? 'Funil do mês' : 'Seu funil do mês'} Icon={AlertTriangle}>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 mb-4">
            {([
              ['Abordados', mesEscopo.abordados, DICAS.abordados], ['Responderam', mesEscopo.respostas, DICAS.respostas],
              ['Reuniões', mesEscopo.reunioes_marcadas, DICAS.reunioesMarcadas], ['Realizadas', mesEscopo.reunioes_realizadas, DICAS.reunioesRealizadas],
              ['Ganhos', mesEscopo.fechamentos, DICAS.ganhos],
            ] as [string, number, string][]).map(([r, v, dica], i) => (
              <div key={r} title={dica} className="text-center px-1 py-2 rounded-xl bg-white/[0.02] border border-white/[0.05] cursor-help">
                <p className={`text-base font-bold tabular-nums ${i === 4 && v > 0 ? 'text-emerald-300' : 'text-white'}`}>{v}</p>
                <p className="text-slate-500 text-[9px] leading-tight">{r}</p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            {TAXAS_FUNIL.map(t => {
              const den = t.den(mesEscopo)
              const v = taxa(t.num(mesEscopo), den)
              const baixa = v !== null && den >= BASE_MINIMA && v < t.ref
              return (
                <div key={t.key} className={`px-3 py-2 rounded-xl border ${baixa ? 'bg-red-500/[0.06] border-red-500/20' : 'bg-white/[0.02] border-white/[0.05]'}`}>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-300 flex-1">{t.label} <span className="text-slate-600 text-[10px]">({t.para} ÷ {t.de})</span></span>
                    <span className={`font-bold tabular-nums ${baixa ? 'text-red-300' : v !== null && v >= t.ref ? 'text-emerald-300' : 'text-slate-200'}`}>
                      {v === null ? '—' : `${v}%`}
                    </span>
                    <span className="text-slate-500 text-[10px] tabular-nums w-16 text-right">ref. {t.ref}%</span>
                  </div>
                  {baixa && <p className="text-red-200/80 text-[11px] mt-1">{t.dica}</p>}
                  {v !== null && den < BASE_MINIMA && <p className="text-slate-600 text-[10px] mt-0.5">base pequena ({den}) — ainda não dá para tirar conclusão</p>}
                </div>
              )
            })}
          </div>
        </Bloco>
      </div>

      {/* ── Reuniões da semana ── */}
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

      {editarMetas && (
        <MetasModal
          semana={semana}
          mes={mes}
          profiles={profiles}
          metas={metas}
          metaMes={metaMes}
          onClose={() => setEditarMetas(false)}
          onSaved={() => { setEditarMetas(false); carregar() }}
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

function Bloco({ titulo, Icon, extra, children }: { titulo: string; Icon: typeof Target; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07]">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <p className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">
          <Icon className="w-3.5 h-3.5 text-indigo-400" />{titulo}
        </p>
        <span className="flex-1" />
        {extra}
      </div>
      {children}
    </div>
  )
}

const fmt = (v: number, moeda?: boolean) => (moeda ? fmtBRLCompact(v) : String(Math.round(v * 10) / 10))

function BarraMeta({ label, dica, realizado, meta, moeda, minimo, ritmo, semVenda }: {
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
