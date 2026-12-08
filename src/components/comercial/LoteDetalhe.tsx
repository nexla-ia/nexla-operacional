import { useMemo, useState } from 'react'
import {
  ArrowLeft, Search, Check, Minus, X as XIcon, Reply, Ban, PauseCircle, Trophy, Phone, MessageCircle,
  Instagram, Play, PlayCircle, Tag, LogOut, Loader2, Info, FileSpreadsheet,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmLead, CrmLote, CrmTask, CrmCadenceStep, CrmSegment, CrmStage, CrmTemplate, CrmProfile,
} from '../../lib/types'
import { addDias, canalOf, fmtDataBR, hojeISO, cancelada, soDigitos } from '../crm/constants'
import { normalizarTexto } from '../crm/planilha'
import LeadPanel from '../crm/LeadPanel'
import { CLASSES, labelD } from './constants'
import {
  diaSemana, statusLote, STATUS_LOTE, tirarDoLote, mudarClasse, adicionarEtiqueta, type Eu,
} from './dados'
import { metricasLote } from './metricas'
import { renderizar, variaveisDoLead, templatePrincipal, waLinkTexto, instagramUrl, confirmacaoDoLead } from './templates'
import { concluirToque, responder, agoraNao, pediuParar, type Mudancas } from './resultados'
import { registrar, vazio } from './fluxo'
import RespondeuModal from './RespondeuModal'
import ReunioesDoLead from './ReunioesDoLead'
import Sequencia, { type TarefaComLead } from './Sequencia'
import ToqueDoLote, { type Ancora } from './ToqueDoLote'
import { BotaoLigar } from './Ligacao'
import { useLinksMateriais } from './materiaisApi'
import AdicionarLeadsLote from './AdicionarLeadsLote'
import { Numero, ErroBanner, inputCls } from './ui'

const ETIQUETA_DECISOR = 'descobrir-decisor'

type Filtro = 'todos' | 'hoje' | 'atrasados' | 'responderam' | 'sem_resposta' | 'decisor'

const FILTROS: { key: Filtro; label: string }[] = [
  { key: 'todos',        label: 'Todos' },
  { key: 'hoje',         label: 'Hoje' },
  { key: 'atrasados',    label: 'Atrasados' },
  { key: 'responderam',  label: 'Responderam' },
  { key: 'sem_resposta', label: 'Sem resposta' },
  { key: 'decisor',      label: `Etiqueta: ${ETIQUETA_DECISOR}` },
]

/** Detalhe do lote: matriz lead × toque, as taxas do lote e as ações para trabalhar o lote sem sair dele. */
export default function LoteDetalhe({
  lote, segmento, segmentos, templates, profiles, me, passos, leads, tarefas, stages,
  onMudancas, onLeads, onRecarregarLead, onAdicionados, onVoltar,
}: {
  lote:      CrmLote
  segmento:  CrmSegment | null
  segmentos: CrmSegment[]
  templates: CrmTemplate[]
  profiles:  CrmProfile[]
  me:        Eu | null
  passos:    CrmCadenceStep[]
  leads:     CrmLead[]
  tarefas:   CrmTask[]
  stages:    CrmStage[]
  /** Grava no estado da tela de lotes o que um fluxo mudou. */
  onMudancas: (leadId: string, m: Mudancas) => void
  /** Troca (ou tira, devolvendo null) leads no estado da tela de lotes. */
  onLeads:   (fn: (l: CrmLead) => CrmLead | null) => void
  onRecarregarLead: (id: string) => Promise<void>
  /** Leads que entraram no lote por "Adicionar leads" e os toques gerados para eles. */
  onAdicionados: (leads: CrmLead[], tarefas: CrmTask[]) => void
  onVoltar:  () => void
}) {
  const [busca, setBusca]         = useState('')
  const [filtro, setFiltro]       = useState<Filtro>('todos')
  const [sel, setSel]             = useState<Set<string>>(new Set())
  const [panelId, setPanelId]     = useState<string | null>(null)
  const [respondeuLead, setRespondeuLead] = useState<CrmLead | null>(null)
  const [toque, setToque]         = useState<{ id: string; ancora: Ancora } | null>(null)
  const [sequencia, setSequencia] = useState<{ titulo: string; tarefas: TarefaComLead[] } | null>(null)
  const [etiqueta, setEtiqueta]   = useState(ETIQUETA_DECISOR)
  const [processando, setProcessando] = useState(false)
  const [erro, setErro]           = useState('')
  const [aviso, setAviso]         = useState('')
  const [adicionando, setAdicionando] = useState(false)

  const hoje  = hojeISO()
  const st    = STATUS_LOTE[statusLote(lote)]
  const autor = me?.nome ?? null
  const ctx   = { stages, autor }

  const idsDoLote   = useMemo(() => new Set(leads.map(l => l.id)), [leads])
  // Toques de quem ainda está no lote (quem saiu não conta nas taxas)
  const tarefasLote = useMemo(() => tarefas.filter(t => idsDoLote.has(t.lead_id)), [tarefas, idsDoLote])
  const m = metricasLote(leads, tarefasLote, stages)

  const colunas = useMemo(
    () => [...passos].sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao),
    [passos],
  )

  const porLead = useMemo(() => {
    const mp = new Map<string, Map<string, CrmTask>>()
    for (const t of tarefasLote) {
      if (!t.step_id) continue
      if (!mp.has(t.lead_id)) mp.set(t.lead_id, new Map())
      mp.get(t.lead_id)!.set(t.step_id, t)
    }
    return mp
  }, [tarefasLote])

  /** Toques da régua ainda pendentes de cada lead, do mais antigo para o mais novo. */
  const pendentes = useMemo(() => {
    const mp = new Map<string, CrmTask[]>()
    for (const t of tarefasLote) {
      if (t.concluida || !t.step_id) continue
      if (!mp.has(t.lead_id)) mp.set(t.lead_id, [])
      mp.get(t.lead_id)!.push(t)
    }
    for (const lista of mp.values()) {
      lista.sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? '') || (a.dia_offset ?? 0) - (b.dia_offset ?? 0))
    }
    return mp
  }, [tarefasLote])

  const ordenados = useMemo(() => [...leads].sort((a, b) => a.nome.localeCompare(b.nome)), [leads])

  function passa(l: CrmLead, f: Filtro): boolean {
    const pend = pendentes.get(l.id) ?? []
    switch (f) {
      case 'hoje':         return pend.some(t => (t.due_date ?? hoje) === hoje)
      case 'atrasados':    return pend.some(t => (t.due_date ?? hoje) < hoje)
      case 'responderam':  return !!l.respondeu_em
      case 'sem_resposta': return !l.respondeu_em && !l.nao_contatar && l.status === 'aberto'
      case 'decisor':      return (l.tags ?? []).includes(ETIQUETA_DECISOR)
      default:             return true
    }
  }

  const q = normalizarTexto(busca)
  const linhas = ordenados.filter(l => passa(l, filtro) && (!q || normalizarTexto(`${l.nome} ${l.empresa ?? ''}`).includes(q)))
  const contagem = (f: Filtro) => ordenados.filter(l => passa(l, f)).length

  /** Toques de hoje e atrasados, na ordem da tabela. */
  function toquesDeHoje(lista: CrmLead[]): TarefaComLead[] {
    return lista.flatMap(l => l.nao_contatar ? [] : (pendentes.get(l.id) ?? [])
      .filter(t => (t.due_date ?? hoje) <= hoje)
      .map(t => ({ ...t, lead: l })))
  }
  const deHoje = toquesDeHoje(ordenados)

  const selecionados = ordenados.filter(l => sel.has(l.id))
  const todosMarcados = linhas.length > 0 && linhas.every(l => sel.has(l.id))
  const algumMarcado  = linhas.some(l => sel.has(l.id))

  const stageById = useMemo(() => new Map(stages.map(s => [s.id, s])), [stages])
  const segDoLead = (l: CrmLead) => segmentos.find(s => s.id === (l.segmento_id ?? lote.segmento_id)) ?? segmento

  // ── Mudanças ──────────────────────────────────────────────────────────────

  function aplicar(leadId: string, mud: Mudancas) {
    onMudancas(leadId, mud)
    if (mud.erro) setErro('Erro ao salvar: ' + mud.erro)
  }

  function alternarSel(id: string) {
    setSel(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  function marcarTodos() {
    setSel(cur => {
      const n = new Set(cur)
      if (todosMarcados) linhas.forEach(l => n.delete(l.id))
      else linhas.forEach(l => n.add(l.id))
      return n
    })
  }

  function executar(titulo: string, fila: TarefaComLead[]) {
    if (fila.length === 0) { setAviso('Nenhum toque de hoje ou atrasado para executar.'); return }
    setSequencia({ titulo, tarefas: fila })
  }

  async function trocarClasse(classe: 'A' | 'B' | 'C') {
    const ids = selecionados.map(l => l.id)
    setProcessando(true)
    const e = await mudarClasse(ids, classe)
    setProcessando(false)
    if (e) { setErro('Erro ao mudar a classe: ' + e); return }
    onLeads(l => (sel.has(l.id) ? { ...l, classe } : l))
    setAviso(`Classe ${classe} em ${ids.length} lead(s). A mudança de classe vale para lotes novos: os toques deste lote não são criados nem apagados.`)
  }

  async function etiquetar() {
    const t = etiqueta.trim()
    if (!t) return
    setProcessando(true)
    const { tags, erro: e } = await adicionarEtiqueta(selecionados, t)
    setProcessando(false)
    onLeads(l => (tags.has(l.id) ? { ...l, tags: tags.get(l.id)! } : l))
    if (e) { setErro('Erro ao adicionar a etiqueta: ' + e); return }
    setAviso(`Etiqueta "${t}" em ${selecionados.length} lead(s).`)
  }

  async function tirar() {
    const lista = selecionados
    if (lista.length === 0) return
    if (!confirm(`Tirar ${lista.length} lead(s) do lote "${lote.nome}"?\n\nOs toques pendentes deles são cancelados. Os leads continuam na base, fora de lote.`)) return
    setProcessando(true)
    const e = await tirarDoLote(lista.map(l => l.id), lote.nome, autor)
    setProcessando(false)
    if (e) { setErro('Erro ao tirar do lote: ' + e); return }
    const ids = new Set(lista.map(l => l.id))
    const mud = vazio()
    for (const t of tarefas) {
      if (ids.has(t.lead_id) && !t.concluida && t.cadence_id) mud.tasks.push({ id: t.id, changes: { concluida: true, resultado: 'cancelado' } })
    }
    onMudancas(lista[0].id, mud)
    onLeads(l => (ids.has(l.id) ? { ...l, lote_id: null } : l))
    setSel(new Set())
    setAviso(`${lista.length} lead(s) saíram do lote e continuam na base.`)
  }

  // ── Painel do lead (o mesmo do Pipeline) ──────────────────────────────────

  const panelLead = panelId ? leads.find(l => l.id === panelId) ?? null : null

  function fecharPainel() {
    const id = panelId
    setPanelId(null)
    if (id) void onRecarregarLead(id)
  }

  async function patchLead(id: string, changes: Partial<CrmLead>) {
    onLeads(l => (l.id === id ? { ...l, ...changes } : l))
    const { error } = await supabase.from('crm_leads').update(changes).eq('id', id)
    if (error) setErro('Erro ao salvar: ' + error.message)
  }

  async function trocarEtapa(lead: CrmLead, stageId: string) {
    const destino = stageById.get(stageId)
    if (!destino || destino.id === lead.stage_id) return
    if (destino.tipo !== 'aberto') { setErro('Ganho e perdido se marcam no Pipeline do CRM, que abre o fechamento.'); return }
    const origem = lead.stage_id ? stageById.get(lead.stage_id) : null
    await patchLead(lead.id, { stage_id: destino.id, data_entrada_etapa: new Date().toISOString(), status: 'aberto' })
    await registrar(lead.id, 'etapa', `${origem?.nome ?? 'Sem etapa'} → ${destino.nome}`, autor)
  }

  async function excluirLead(id: string) {
    setPanelId(null)
    const { error } = await supabase.from('crm_leads').delete().eq('id', id)
    if (error) { setErro('Erro ao excluir: ' + error.message); return }
    onLeads(l => (l.id === id ? null : l))
  }

  async function alternarToque(t: CrmTask, concluida: boolean) {
    if (concluida) { aplicar(t.lead_id, await concluirToque(t, 'feito', autor)); return }
    const changes = { concluida: false, concluida_em: null, resultado: null }
    const { error } = await supabase.from('crm_tasks').update(changes).eq('id', t.id)
    aplicar(t.lead_id, { ...vazio(), tasks: error ? [] : [{ id: t.id, changes }], erro: error?.message ?? null })
  }

  const responsavelDe = (l: CrmLead) => ({ id: l.responsavel_id ?? me?.id ?? null, nome: l.responsavel_nome ?? me?.nome ?? null })

  async function confirmarResposta(lead: CrmLead, form: Parameters<typeof responder>[2]) {
    const mud = await responder(lead, { ...ctx, responsavel: responsavelDe(lead) }, form, {
      mensagemConfirmacao: confirmacaoDoLead(templates, segmentos, lead, me?.primeiroNome ?? ''),
    })
    aplicar(lead.id, mud)
    setRespondeuLead(null)
  }

  // ── Ações da linha ────────────────────────────────────────────────────────

  // Links dos {{material:chave}} do segmento do lote, gerados uma vez para o botão de WhatsApp de cada linha
  const { links: linksMateriais } = useLinksMateriais(lote.segmento_id, ...templates.map(t => t.corpo))

  /** Mensagem do próximo toque de WhatsApp pendente, já com as variáveis trocadas. */
  function mensagemWhats(l: CrmLead): string {
    const pend = pendentes.get(l.id) ?? []
    const alvo = pend.find(t => t.canal === 'whatsapp')
    const tpl = alvo ? templatePrincipal(templates, alvo) : null
    if (!tpl || !tpl.corpo.trim()) return ''
    const seg = segDoLead(l)
    const materiais = seg?.id === lote.segmento_id ? linksMateriais : undefined
    return renderizar(tpl.corpo, variaveisDoLead({ lead: l, segmento: seg, vendedor: me?.primeiroNome ?? '', materiais }))
  }

  const toqueAberto = toque ? tarefas.find(t => t.id === toque.id) ?? null : null
  const leadDoToque = toqueAberto ? leads.find(l => l.id === toqueAberto.lead_id) ?? null : null

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={onVoltar} title="Voltar para os lotes"
          className="p-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 hover:text-white transition-colors">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="leading-tight min-w-0">
          <p className="text-white font-semibold text-sm flex flex-wrap items-center gap-2">
            {lote.nome}
            <span className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${st.chip}`}>{st.label}</span>
          </p>
          <p className="text-slate-400 text-[11px]">
            {segmento?.nome ?? 'Sem segmento'}{lote.cidade ? ` · ${lote.cidade}` : ''} · disparo {diaSemana(lote.data_disparo)} {fmtDataBR(lote.data_disparo)}
          </p>
        </div>
        <div className="flex-1" />
        {statusLote(lote) !== 'encerrado' && (
          <button onClick={() => setAdicionando(true)}
            title="Importa mais uma planilha e coloca os leads novos neste lote, com os toques da régua"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.04] ring-1 ring-white/[0.08] hover:bg-white/[0.08] text-slate-200 text-xs font-semibold transition-colors">
            <FileSpreadsheet className="w-4 h-4" /> Adicionar leads
          </button>
        )}
        <button onClick={() => executar(`${lote.nome} · toques de hoje`, deHoje)} disabled={deHoje.length === 0}
          title="Abre a sequência com os toques de hoje e os atrasados deste lote, na ordem da tabela"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-white/[0.05] disabled:text-slate-500 text-white text-xs font-semibold transition-colors shadow-lg shadow-indigo-500/20 disabled:shadow-none">
          <PlayCircle className="w-4 h-4" /> Executar toques de hoje
          <span className="px-1.5 py-px rounded-md bg-black/25 tabular-nums">{deHoje.length}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Numero label="Leads" valor={m.leads} />
        <Numero label="Abordados" valor={m.abordados} rodape={`${m.toquesFeitos}/${m.toquesPrevistos} toques feitos`} />
        <Numero label="Resposta" valor={`${m.taxaResposta}%`} cor="text-cyan-300" rodape={`${m.responderam} responderam`} />
        <Numero label="Reunião" valor={`${m.taxaReuniao}%`} cor="text-indigo-200" rodape={`${m.reunioes} das respostas`} />
        <Numero label="Ganhos" valor={m.ganhos} cor="text-emerald-300" rodape={m.pararam ? `${m.pararam} pediram para parar` : undefined} />
        <Numero label="Aderência" valor={`${m.aderencia}%`} rodape="toques feitos no dia previsto" />
      </div>

      <ErroBanner erro={erro} onClose={() => setErro('')} />
      {aviso && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-100 text-xs">
          <Info className="w-4 h-4 shrink-0 text-indigo-300" />
          <span className="flex-1">{aviso}</span>
          <button onClick={() => setAviso('')} className="p-1 rounded-lg hover:bg-white/10"><XIcon className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Busca + filtros rápidos */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-56">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar lead..." className={`${inputCls} pl-9`} />
        </div>
        {FILTROS.map(f => {
          const n = f.key === 'todos' ? leads.length : contagem(f.key)
          const ativo = filtro === f.key
          return (
            <button key={f.key} onClick={() => setFiltro(f.key)} aria-pressed={ativo}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-medium ring-1 transition-colors ${ativo
                ? 'bg-indigo-500/20 text-indigo-100 ring-indigo-400/40'
                : 'bg-white/[0.03] text-slate-400 ring-white/[0.07] hover:text-white'}`}>
              {f.label} <span className="tabular-nums text-slate-500">{n}</span>
            </button>
          )
        })}
      </div>

      {/* Barra da seleção */}
      {selecionados.length > 0 && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-2xl bg-slate-800/95 backdrop-blur border border-indigo-500/30 shadow-lg shadow-black/40">
          <span className="text-white text-xs font-semibold px-1">{selecionados.length} selecionado(s)</span>
          <button onClick={() => executar(`${lote.nome} · ${selecionados.length} selecionado(s)`, toquesDeHoje(selecionados))} disabled={processando}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold transition-colors disabled:opacity-50">
            <PlayCircle className="w-3.5 h-3.5" /> Executar em sequência
          </button>
          <div className="flex items-center gap-1" title="A mudança de classe vale para lotes novos">
            <span className="text-slate-400 text-[11px] pl-1">Classe</span>
            {CLASSES.map(c => (
              <button key={c} onClick={() => trocarClasse(c)} disabled={processando}
                className="w-7 h-7 rounded-lg bg-white/[0.05] ring-1 ring-white/10 text-indigo-200 text-[11px] font-bold hover:bg-indigo-500/20 disabled:opacity-50">
                {c}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <input value={etiqueta} onChange={e => setEtiqueta(e.target.value)} list="etiquetas-lote" aria-label="Etiqueta"
              onKeyDown={e => { if (e.key === 'Enter') etiquetar() }}
              className="w-40 px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] text-white text-[11px] focus:outline-none focus:border-indigo-500/40" />
            <datalist id="etiquetas-lote">
              {[...new Set([ETIQUETA_DECISOR, ...leads.flatMap(l => l.tags ?? [])])].map(t => <option key={t} value={t} />)}
            </datalist>
            <button onClick={etiquetar} disabled={processando || !etiqueta.trim()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] ring-1 ring-white/10 text-slate-200 text-[11px] font-semibold hover:bg-white/10 disabled:opacity-50">
              <Tag className="w-3.5 h-3.5" /> Adicionar etiqueta
            </button>
          </div>
          <button onClick={tirar} disabled={processando}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-500/10 ring-1 ring-red-500/25 text-red-300 text-[11px] font-semibold hover:bg-red-500/20 disabled:opacity-50">
            <LogOut className="w-3.5 h-3.5" /> Tirar do lote
          </button>
          <div className="flex-1" />
          {processando && <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin" />}
          <button onClick={() => setSel(new Set())} className="px-2 py-1 rounded-lg text-slate-400 hover:text-white text-[11px]">Limpar seleção</button>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
        <table className="w-full text-[11px]">
          <thead>
            <tr className="bg-white/[0.03] text-slate-400">
              <th className="text-left px-2 sm:px-3 py-2 font-medium sticky left-0 z-[2] bg-slate-900 min-w-[196px] sm:min-w-[250px]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={todosMarcados} onChange={marcarTodos} aria-label="Selecionar todos os filtrados"
                    ref={el => { if (el) el.indeterminate = algumMarcado && !todosMarcados }}
                    className="w-3.5 h-3.5 accent-indigo-500" />
                  Lead
                </label>
              </th>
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
              const pend  = pendentes.get(l.id) ?? []
              const tel   = soDigitos(l.telefone)
              const insta = instagramUrl(l.instagram)
              const marcado = sel.has(l.id)
              return (
                <tr key={l.id} className={`group border-t border-white/[0.04] ${marcado ? 'bg-indigo-500/[0.06]' : 'hover:bg-white/[0.02]'}`}>
                  <td className="px-2 sm:px-3 py-1.5 sticky left-0 z-[1] bg-slate-900 max-w-[196px] sm:max-w-none">
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={marcado} onChange={() => alternarSel(l.id)} aria-label={`Selecionar ${l.nome}`}
                        className="w-3.5 h-3.5 accent-indigo-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <button onClick={() => setPanelId(l.id)} title="Abrir o painel do lead"
                            className="text-slate-200 hover:text-white hover:underline underline-offset-2 truncate max-w-[96px] sm:max-w-[150px] text-left">
                            {l.tratamento ? `${l.tratamento} ` : ''}{l.nome}
                          </button>
                          {/* Ações rápidas: no hover (no celular, sempre visíveis) */}
                          <div className="flex items-center shrink-0 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
                            {tel && (
                              <BotaoLigar telefone={l.telefone} leadId={l.id} autor={autor} title="Ligar"
                                className="p-1 rounded-md text-blue-300 hover:bg-blue-500/15">
                                <Phone className="w-3 h-3" />
                              </BotaoLigar>
                            )}
                            {tel && (
                              <a href={waLinkTexto(l.telefone, mensagemWhats(l))} target="_blank" rel="noopener noreferrer"
                                title="WhatsApp com a mensagem do próximo toque" className="p-1 rounded-md text-emerald-300 hover:bg-emerald-500/15">
                                <MessageCircle className="w-3 h-3" />
                              </a>
                            )}
                            {insta && (
                              <a href={insta} target="_blank" rel="noopener noreferrer" title="Abrir Instagram"
                                className="p-1 rounded-md text-pink-300 hover:bg-pink-500/15">
                                <Instagram className="w-3 h-3" />
                              </a>
                            )}
                            {pend.length > 0 && !l.nao_contatar && (
                              <button onClick={() => executar(l.nome, [{ ...pend[0], lead: l }])} title={`Executar o próximo toque: ${pend[0].titulo}`}
                                className="p-1 rounded-md text-indigo-300 hover:bg-indigo-500/15">
                                <Play className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        {(l.empresa || (l.tags ?? []).length > 0) && (
                          <p className="text-slate-500 text-[10px] truncate max-w-[150px] sm:max-w-[220px]">
                            {l.empresa}
                            {(l.tags ?? []).slice(0, 2).map(t => (
                              <span key={t} className="ml-1 px-1 rounded bg-white/[0.05] text-slate-400">{t}</span>
                            ))}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-center text-indigo-300 font-semibold">{l.classe ?? <span className="text-slate-600">–</span>}</td>
                  {colunas.map(p => {
                    const t = porLead.get(l.id)?.get(p.id)
                    return (
                      <td key={p.id} className="px-1.5 py-1.5 text-center">
                        {t ? (
                          <button onClick={e => {
                            const r = e.currentTarget.getBoundingClientRect()
                            setToque({ id: t.id, ancora: { top: r.top, left: r.left, bottom: r.bottom, width: r.width } })
                          }}
                            title={`${t.titulo} · ${fmtDataBR(t.due_date)}`} aria-label={`Abrir o toque ${labelD(p.dia_offset)} de ${l.nome}`}
                            className="rounded-md hover:ring-2 hover:ring-indigo-400/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 transition-shadow">
                            <Celula task={t} hoje={hoje} />
                          </button>
                        ) : <Celula hoje={hoje} />}
                      </td>
                    )
                  })}
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <Situacao lead={l} etapa={stage?.nome ?? null} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {linhas.length === 0 && <p className="text-center text-slate-500 text-xs py-8">Nenhum lead{filtro !== 'todos' || q ? ' com esse filtro' : ''}.</p>}
      </div>

      <p className="text-slate-500 text-[11px] flex flex-wrap gap-x-4 gap-y-1">
        <span><Check className="inline w-3 h-3 text-emerald-400" /> feito</span>
        <span><XIcon className="inline w-3 h-3 text-amber-400" /> não atendeu</span>
        <span><Reply className="inline w-3 h-3 text-cyan-300" /> respondeu</span>
        <span><Minus className="inline w-3 h-3 text-slate-500" /> cancelado (saiu da cadência)</span>
        <span><span className="text-red-300 font-bold">!</span> atrasado</span>
        <span>vazio = pendente · · = não se aplica à classe</span>
        <span className="text-slate-400">Clique na célula para abrir o toque e no nome para abrir o lead.</span>
      </p>

      {/* ── Toque aberto pela célula ── */}
      {toque && toqueAberto && leadDoToque && (
        <ToqueDoLote key={toqueAberto.id} task={toqueAberto} lead={leadDoToque} ancora={toque.ancora}
          templates={templates} segmento={segDoLead(leadDoToque)} stages={stages} me={me}
          onMudancas={mud => aplicar(leadDoToque.id, mud)} onClose={() => setToque(null)} />
      )}

      {/* ── Sequência (toques de hoje, selecionados ou um lead) ── */}
      {adicionando && (
        <AdicionarLeadsLote lote={lote} segmentos={segmentos} passos={passos} profiles={profiles} me={me}
          noLote={leads.length} onClose={() => setAdicionando(false)}
          onAdicionados={(novos, novasTarefas) => {
            onAdicionados(novos, novasTarefas)
            setAdicionando(false)
            setAviso(`${novos.length} lead(s) adicionados ao lote.`)
          }} />
      )}

      {sequencia && (
        <Sequencia titulo={sequencia.titulo} tarefas={sequencia.tarefas} templates={templates} segmentos={segmentos}
          stages={stages} me={me} segmentoPadraoId={lote.segmento_id} voltarPara="o lote"
          onMudancas={aplicar} onClose={() => setSequencia(null)} />
      )}

      {/* ── Painel do lead ── */}
      {panelLead && (
        <LeadPanel
          lead={panelLead}
          stages={stages.filter(s => s.funil_id === panelLead.funil_id).sort((a, b) => a.posicao - b.posicao)}
          profiles={profiles}
          me={me}
          onClose={fecharPainel}
          onPatch={patchLead}
          onStageChange={trocarEtapa}
          onDelete={excluirLead}
          onTasksChanged={() => { void onRecarregarLead(panelLead.id) }}
          onToggleTask={alternarToque}
          cadenciaOk
          cadences={[]}
          passosDa={() => []}
          onAplicarCadencia={async () => {}}
          comercialOk
          segmentos={segmentos}
          onRespondeu={() => setRespondeuLead(panelLead)}
          onAgoraNao={async () => aplicar(panelLead.id, await agoraNao(panelLead, ctx))}
          onPediuParar={async () => {
            if (!confirm(`${panelLead.nome} pediu para parar?\n\nO lead vira perdido, sai da cadência e nunca mais entra em lote nem importação.`)) return
            aplicar(panelLead.id, await pediuParar(panelLead, ctx))
          }}
          blocoReunioes={
            <ReunioesDoLead lead={panelLead} ctx={{ ...ctx, responsavel: responsavelDe(panelLead) }}
              mensagemConfirmacao={confirmacaoDoLead(templates, segmentos, panelLead, me?.primeiroNome ?? '')}
              onMudancas={mud => aplicar(panelLead.id, mud)} />
          }
        />
      )}

      {respondeuLead && (
        <RespondeuModal lead={respondeuLead} onClose={() => setRespondeuLead(null)}
          onConfirm={form => confirmarResposta(respondeuLead, form)} />
      )}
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
