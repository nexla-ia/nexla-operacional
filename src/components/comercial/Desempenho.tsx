import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, Users, Shapes, Layers, ListOrdered, Trophy, RefreshCw, Loader2, Sparkles } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmCadence, CrmDesempenhoLinha, CrmFunnel, CrmLead, CrmLote, CrmProfile, CrmRespostaPasso, CrmSegment, CrmStage,
} from '../../lib/types'
import { addDias, canalOf, fmtBRLCompact, fmtDataBR, hojeISO } from '../crm/constants'
import DesempenhoCRM, { type Periodo } from '../crm/Desempenho'
import { buscarTodos, carregarEu, comercialDisponivel, diaSemana, type Eu } from './dados'
import { TAXAS_FUNIL, aderencia, inicioDoMes, taxa, ticketMedio } from './metas'
import { labelD } from './constants'
import { DICAS, GUIAS, useGuia } from './guias'
import { feitasDoDia, souGestorIa, tarefasDoGestor } from './gestor'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Vazio, GuiaDaTela, filtroCls } from './ui'

type Aba = 'vendedor' | 'segmento' | 'lote' | 'passo'

const ABAS: { id: Aba; label: string; Icon: typeof Users }[] = [
  { id: 'vendedor', label: 'Por vendedor', Icon: Users },
  { id: 'segmento', label: 'Por segmento', Icon: Shapes },
  { id: 'lote',     label: 'Por lote',     Icon: Layers },
  { id: 'passo',    label: 'Por passo da régua', Icon: ListOrdered },
]

const PERIODOS: { key: Periodo; label: string }[] = [
  { key: 'mes',  label: 'Mês atual' },
  { key: '30',   label: 'Últimos 30 dias' },
  { key: '90',   label: 'Últimos 90 dias' },
  { key: 'tudo', label: 'Todo o período' },
]

function inicioDoPeriodo(p: Periodo, hoje: string): string {
  if (p === 'mes') return inicioDoMes(hoje)
  if (p === '30')  return addDias(hoje, -30)
  if (p === '90')  return addDias(hoje, -90)
  return '2000-01-01'
}

/** Comercial › Desempenho: por vendedor, por segmento, por lote e por passo da régua. */
export default function Desempenho({ role }: { role: 'admin' | 'operator' }) {
  const isAdmin = role === 'admin'
  const hoje = hojeISO()
  const [aba, setAba]             = useState<Aba>('vendedor')
  const [periodo, setPeriodo]     = useState<Periodo>('mes')
  const [loading, setLoading]     = useState(true)
  const [carregandoRpc, setCarregandoRpc] = useState(false)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [funnels, setFunnels]     = useState<CrmFunnel[]>([])
  const [stages, setStages]       = useState<CrmStage[]>([])
  const [leads, setLeads]         = useState<CrmLead[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [lotes, setLotes]         = useState<CrmLote[]>([])
  const [cadences, setCadences]   = useState<CrmCadence[]>([])
  // null = migration 047 ainda não rodou
  const [medicaoOk, setMedicaoOk] = useState<boolean | null>(null)
  const [porVendedor, setPorVendedor] = useState<CrmDesempenhoLinha[]>([])
  const [porSegmento, setPorSegmento] = useState<CrmDesempenhoLinha[]>([])
  const [porLote, setPorLote]     = useState<CrmDesempenhoLinha[]>([])
  const [porPasso, setPorPasso]   = useState<CrmRespostaPasso[]>([])

  const inicio = inicioDoPeriodo(periodo, hoje)
  const fim = addDias(hoje, 1)

  // Base (leads para o desempenho geral do CRM) — não depende das migrations novas
  const carregarBase = useCallback(async () => {
    setLoading(true)
    const ok = await comercialDisponivel()
    const [eu, fn, st, ld, sg, lt, cd] = await Promise.all([
      carregarEu(),
      supabase.from('crm_funnels').select('*').order('posicao'),
      supabase.from('crm_stages').select('*').order('posicao'),
      buscarTodos<CrmLead>((de, ate) => supabase.from('crm_leads').select('*').order('id').range(de, ate)),
      ok.segmentos ? supabase.from('crm_segments').select('*').order('nome') : Promise.resolve({ data: [] }),
      ok.lotes ? supabase.from('crm_lotes').select('*') : Promise.resolve({ data: [] }),
      supabase.from('crm_cadences').select('*'),
    ])
    if (ld.error) setErro('Erro ao carregar os leads: ' + ld.error)
    setMe(eu.me)
    setProfiles(eu.profiles)
    setFunnels((fn.data ?? []) as CrmFunnel[])
    setStages((st.data ?? []) as CrmStage[])
    setLeads(ld.data)
    setSegmentos((sg.data ?? []) as CrmSegment[])
    setLotes((lt.data ?? []) as CrmLote[])
    setCadences((cd.data ?? []) as CrmCadence[])
    setLoading(false)
  }, [])

  const carregarMedicao = useCallback(async () => {
    setCarregandoRpc(true)
    const args = { p_inicio: inicio, p_fim: fim }
    const [v, s, l, p] = await Promise.all([
      supabase.rpc('crm_desempenho', { ...args, p_por: 'responsavel' }),
      supabase.rpc('crm_desempenho', { ...args, p_por: 'segmento' }),
      supabase.rpc('crm_desempenho', { ...args, p_por: 'lote' }),
      supabase.rpc('crm_respostas_por_passo', args),
    ])
    setCarregandoRpc(false)
    if (v.error) { setMedicaoOk(false); return }
    setMedicaoOk(true)
    setPorVendedor((v.data ?? []) as CrmDesempenhoLinha[])
    setPorSegmento((s.data ?? []) as CrmDesempenhoLinha[])
    setPorLote((l.data ?? []) as CrmDesempenhoLinha[])
    setPorPasso((p.data ?? []) as CrmRespostaPasso[])
  }, [inicio, fim])

  useEffect(() => { carregarBase() }, [carregarBase])
  useEffect(() => { carregarMedicao() }, [carregarMedicao])

  const nomePessoa = useMemo(() => new Map(profiles.map(p => [p.id, p.full_name?.trim() || 'Sem nome'])), [profiles])
  const segPorId   = useMemo(() => new Map(segmentos.map(s => [s.id, s])), [segmentos])
  const lotePorId  = useMemo(() => new Map(lotes.map(l => [l.id, l])), [lotes])
  const guia = useGuia('com-desempenho')
  // Gestor IA: feitas ÷ criadas por dia, só para quem está no gestor (some sem a 050)
  const [gestor, setGestor] = useState<{ dia: string; criadas: number; feitas: number; pct: number | null }[] | null>(null)
  useEffect(() => {
    let vivo = true
    souGestorIa().then(async ok => {
      if (!ok) return
      const de = addDias(hoje, -6)
      const ts = await tarefasDoGestor(de, hoje)
      if (!vivo) return
      setGestor(Array.from({ length: 7 }, (_, i) => addDias(de, i)).reverse().map(dia => ({ dia, ...feitasDoDia(ts, dia) })))
    })
    return () => { vivo = false }
  }, [hoje])

  if (loading) return <Carregando />

  const vendedores = porVendedor.filter(l => !l.total && (isAdmin || l.chave === me?.id))

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto pb-6">
      <ErroBanner erro={erro} onClose={() => setErro('')} />

      <Cabecalho Icon={BarChart3} titulo="Desempenho comercial"
        subtitulo={`${fmtDataBR(inicio === '2000-01-01' ? null : inicio) || 'Desde o início'} até hoje`} guia={guia}>
        <select value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)} className={filtroCls}>
          {PERIODOS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <button onClick={() => { carregarBase(); carregarMedicao() }} title="Atualizar"
          className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-400 hover:text-white transition-colors">
          {carregandoRpc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </Cabecalho>

      <GuiaDaTela estado={guia} guia={GUIAS['com-desempenho']} />

      <div className="flex gap-1 p-1 rounded-xl bg-white/[0.02] border border-white/[0.06] w-fit flex-wrap">
        {ABAS.map(a => (
          <button key={a.id} onClick={() => setAba(a.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              aba === a.id ? 'bg-indigo-500/20 text-indigo-200' : 'text-slate-400 hover:text-white'}`}>
            <a.Icon className="w-3.5 h-3.5" />{a.label}
          </button>
        ))}
      </div>

      {aba !== 'vendedor' && medicaoOk === false && (
        <MigrationPendente arquivos={['047_comercial_reunioes_metas.sql']} onRetry={carregarMedicao} />
      )}

      {aba === 'vendedor' && (
        <>
          {gestor && <TarefasDoGestor dias={gestor} />}
          {medicaoOk && (
            <Bloco titulo={isAdmin ? 'Prospecção por vendedor' : 'Sua prospecção'}>
              {vendedores.length === 0 ? (
                <p className="text-slate-500 text-xs py-2">Nenhuma atividade de prospecção no período.</p>
              ) : (
                <TabelaTaxas
                  linhas={vendedores}
                  rotulo="Vendedor"
                  nome={l => ({ titulo: l.chave ? nomePessoa.get(l.chave) ?? 'Sem nome' : 'Sem responsável' })}
                  comAderencia
                />
              )}
            </Bloco>
          )}
          <DesempenhoCRM leads={leads} stages={stages} profiles={profiles} funnels={funnels}
            meId={me?.id ?? null} isAdmin={isAdmin} periodoFixo={periodo} />
        </>
      )}

      {aba === 'segmento' && medicaoOk && (
        <Bloco titulo="Qual segmento rende melhor" nota="Ordenado por faturamento por lead abordado. Números da equipe toda.">
          {porSegmento.filter(l => !l.total).length === 0 ? (
            <Vazio Icon={Shapes} titulo="Sem dados no período" texto="Assim que os lotes começarem a ser abordados, os segmentos aparecem aqui lado a lado." />
          ) : (
            <TabelaTaxas
              linhas={ordenarPorRendimento(porSegmento.filter(l => !l.total))}
              rotulo="Segmento"
              nome={l => {
                const s = l.chave ? segPorId.get(l.chave) : null
                return { titulo: s?.nome ?? 'Sem segmento', cor: s?.cor ?? '#64748b' }
              }}
              destacarPrimeiro
            />
          )}
        </Bloco>
      )}

      {aba === 'lote' && medicaoOk && (
        <Bloco titulo="Comparar lotes" nota="Mesmas taxas por lote, para comparar mensagens e cidades. Números da equipe toda.">
          {porLote.filter(l => !l.total && l.chave).length === 0 ? (
            <Vazio Icon={Layers} titulo="Sem lotes com atividade no período" texto="Crie um lote em Comercial › Lotes e execute os toques na tela Hoje." />
          ) : (
            <TabelaTaxas
              linhas={ordenarPorRendimento(porLote.filter(l => !l.total && l.chave))}
              rotulo="Lote"
              nome={l => {
                const lt = l.chave ? lotePorId.get(l.chave) : null
                const s = lt?.segmento_id ? segPorId.get(lt.segmento_id) : null
                return {
                  titulo: lt?.nome ?? 'Lote removido',
                  sub: lt ? `${s?.nome ?? 'Sem segmento'}${lt.cidade ? ` · ${lt.cidade}` : ''} · disparo ${fmtDataBR(lt.data_disparo)}` : undefined,
                  cor: s?.cor ?? '#64748b',
                }
              }}
              comAderencia
            />
          )}
        </Bloco>
      )}

      {aba === 'passo' && medicaoOk && (
        <PorPasso linhas={porPasso} cadences={cadences} />
      )}
    </div>
  )
}

// ── Tabela de taxas (segmento / lote / vendedor) ──────────────────────────────

function ordenarPorRendimento(linhas: CrmDesempenhoLinha[]): CrmDesempenhoLinha[] {
  const rend = (l: CrmDesempenhoLinha) => (l.abordados ? Number(l.faturamento) / l.abordados : 0)
  return [...linhas].sort((a, b) => rend(b) - rend(a) || b.abordados - a.abordados)
}

const pctCls = (v: number | null, ref: number) =>
  v === null ? 'text-slate-600' : v >= ref ? 'text-emerald-300' : 'text-red-300'

function TabelaTaxas({ linhas, rotulo, nome, comAderencia, destacarPrimeiro }: {
  linhas: CrmDesempenhoLinha[]
  rotulo: string
  nome: (l: CrmDesempenhoLinha) => { titulo: string; sub?: string; cor?: string }
  comAderencia?: boolean
  destacarPrimeiro?: boolean
}) {
  const cab: [string, string?][] = [
    [rotulo], ['Abordados', DICAS.abordados],
    ...TAXAS_FUNIL.map(t => [`${t.label} (${t.ref}%)`, `${t.para} ÷ ${t.de}. Referência: ${t.ref}%.`] as [string, string]),
    ['Ganhos', DICAS.ganhos], ['Ticket médio', DICAS.ticket], ['Faturamento', DICAS.faturamento], ['MRR', DICAS.mrr],
    ['Dias até ganho', DICAS.diasAteGanho], ['R$/abordado', DICAS.rendimento],
    ...(comAderencia ? [['Aderência', DICAS.aderencia] as [string, string]] : []),
  ]
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-slate-500 text-[10px] font-mono uppercase tracking-[0.1em]">
            {cab.map(([h, dica], i) => (
              <th key={h} title={dica} className={`font-medium py-2 px-2 whitespace-nowrap ${i === 0 ? 'text-left' : 'text-right cursor-help'}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => {
            const n = nome(l)
            const ad = aderencia(l)
            const rend = l.abordados ? Number(l.faturamento) / l.abordados : 0
            return (
              <tr key={l.chave ?? 'sem'} className="border-t border-white/[0.05]">
                <td className="py-2 px-2">
                  <div className="flex items-center gap-2 min-w-[140px]">
                    {n.cor && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: n.cor }} />}
                    {destacarPrimeiro && i === 0 && rend > 0 && <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate max-w-[220px]">{n.titulo}</p>
                      {n.sub && <p className="text-slate-500 text-[10px] truncate max-w-[220px]">{n.sub}</p>}
                    </div>
                  </div>
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-slate-200">{l.abordados}</td>
                {TAXAS_FUNIL.map(t => {
                  const v = taxa(t.num(l), t.den(l))
                  return (
                    <td key={t.key} className={`py-2 px-2 text-right tabular-nums ${pctCls(v, t.ref)}`}
                      title={`${t.num(l)} de ${t.den(l)}`}>
                      {v === null ? '—' : `${v}%`}
                    </td>
                  )
                })}
                <td className="py-2 px-2 text-right tabular-nums text-emerald-300 font-semibold">{l.fechamentos}</td>
                <td className="py-2 px-2 text-right tabular-nums text-slate-200">{l.fechamentos ? fmtBRLCompact(ticketMedio(l)) : '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums text-white font-semibold">{fmtBRLCompact(Number(l.faturamento))}</td>
                <td className="py-2 px-2 text-right tabular-nums text-teal-300">{Number(l.mrr) ? fmtBRLCompact(Number(l.mrr)) : '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums text-slate-300">{l.dias_ate_ganho ?? '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums text-indigo-200">{l.abordados ? fmtBRLCompact(rend) : '—'}</td>
                {comAderencia && (
                  <td className={`py-2 px-2 text-right tabular-nums ${ad === null ? 'text-slate-600' : ad >= 80 ? 'text-emerald-300' : ad >= 60 ? 'text-amber-300' : 'text-red-300'}`}>
                    {ad === null ? '—' : `${ad}%`}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ── Resposta por passo da régua ───────────────────────────────────────────────

function PorPasso({ linhas, cadences }: { linhas: CrmRespostaPasso[]; cadences: CrmCadence[] }) {
  const porRegua = useMemo(() => {
    const m = new Map<string, CrmRespostaPasso[]>()
    for (const l of linhas) m.set(l.cadence_id, [...(m.get(l.cadence_id) ?? []), l])
    return [...m.entries()]
  }, [linhas])

  if (porRegua.length === 0) {
    return (
      <Bloco titulo="Em qual toque as pessoas respondem">
        <Vazio Icon={ListOrdered} titulo="Sem toques da régua no período" texto="Os passos aparecem quando houver toques de régua feitos." />
      </Bloco>
    )
  }

  return (
    <>
      {porRegua.map(([cadId, passos]) => {
        const totalResp = passos.reduce((s, p) => s + p.respostas, 0)
        const maxResp = Math.max(1, ...passos.map(p => p.respostas))
        return (
          <Bloco key={cadId} titulo={cadences.find(c => c.id === cadId)?.nome ?? 'Régua'}
            nota={`${totalResp} resposta(s) no período. Cada resposta conta para o último toque feito antes dela.`}>
            <div className="space-y-2">
              {passos.map(p => {
                const canal = canalOf(p.canal)
                const tx = taxa(p.respostas, p.enviados)
                return (
                  <div key={p.step_id} className="flex items-center gap-3 text-xs">
                    <span className="w-10 text-slate-400 font-mono text-[11px] shrink-0">{labelD(p.dia_offset)}</span>
                    <canal.Icon className="w-3.5 h-3.5 shrink-0" style={{ color: canal.hex }} />
                    <span className="text-slate-200 w-56 truncate shrink-0" title={p.titulo}>{p.titulo}</span>
                    <div className="flex-1 h-2 rounded-full bg-white/[0.05] overflow-hidden">
                      <div className="h-full rounded-full bg-cyan-500/80" style={{ width: `${(p.respostas / maxResp) * 100}%` }} />
                    </div>
                    <span className="w-24 text-right tabular-nums text-slate-300 shrink-0">
                      <span className="text-cyan-300 font-semibold">{p.respostas}</span> / {p.enviados}
                    </span>
                    <span className="w-12 text-right tabular-nums text-slate-400 shrink-0">{tx === null ? '—' : `${tx}%`}</span>
                  </div>
                )
              })}
            </div>
          </Bloco>
        )
      })}
    </>
  )
}

function Bloco({ titulo, nota, children }: { titulo: string; nota?: string; children: React.ReactNode }) {
  return (
    <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07]">
      <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-400">{titulo}</p>
      {nota && <p className="text-slate-500 text-[11px] mt-1">{nota}</p>}
      <div className="mt-4">{children}</div>
    </div>
  )
}

// ── Gestor IA: tarefas feitas no dia ──────────────────────────────────────────

function TarefasDoGestor({ dias }: { dias: { dia: string; criadas: number; feitas: number; pct: number | null }[] }) {
  const [hoje, ...anteriores] = dias
  const cor = (p: number | null) => (p === null ? 'text-slate-500' : p >= 80 ? 'text-emerald-300' : p >= 50 ? 'text-amber-300' : 'text-red-300')
  return (
    <div className="p-5 rounded-2xl bg-violet-500/[0.04] border border-violet-500/20" title={DICAS.tarefasGestor}>
      <p className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-violet-300">
        <Sparkles className="w-3.5 h-3.5" /> Tarefas do gestor feitas no dia
      </p>
      <div className="flex flex-wrap items-end gap-6 mt-3">
        <div>
          <p className={`text-2xl font-bold tabular-nums ${cor(hoje.pct)}`}>{hoje.pct === null ? '—' : `${hoje.pct}%`}</p>
          <p className="text-slate-400 text-[11px]">hoje · {hoje.feitas} de {hoje.criadas}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {anteriores.map(d => (
            <div key={d.dia} className="text-center min-w-[44px]">
              <p className={`text-sm font-semibold tabular-nums ${cor(d.pct)}`}>{d.pct === null ? '—' : `${d.pct}%`}</p>
              <p className="text-slate-500 text-[10px]">{diaSemana(d.dia)} {d.dia.slice(8, 10)}</p>
              <p className="text-slate-600 text-[10px] tabular-nums">{d.feitas}/{d.criadas}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
