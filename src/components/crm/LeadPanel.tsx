import { useEffect, useState } from 'react'
import {
  X, Loader2, Trash2, Phone, Mail, MessageCircle, Plus, Send, Trophy,
  CalendarClock, Square, CheckSquare, History, Tag as TagIcon, Building2, Clock, Repeat,
  Reply, PauseCircle, Ban, BookOpen, ChevronDown, Instagram, MinusSquare,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { maskBRL, parseBRL, numToMask, maskPhone } from '../../lib/utils'
import type {
  CrmLead, CrmStage, CrmProfile, CrmTask, CrmInteraction, CrmInteractionType,
  CrmCadence, CrmCadenceStep, CrmCanal, CrmSegment, CrmClasse,
} from '../../lib/types'
import {
  TEMPERATURAS, ORIGENS, INTERACTION_META, INTERACAO_MANUAL, canaisDisponiveis, canalOf, labelDia,
  iniciais, fmtBRL, fmtDataBR, fmtDataHoraBR, relTime, waLink, soDigitos, diasDesde, diasAte, cancelada,
} from './constants'
import { CLASSES, TRATAMENTOS, FONTES_LEAD } from '../comercial/constants'
import { instagramUrl } from '../comercial/templates'
import { BotaoLigar } from '../comercial/Ligacao'
import { BotaoMateriais } from '../comercial/Materiais'

const inputCls = `w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-xs
  placeholder-slate-500 focus:outline-none focus:border-indigo-500/40 transition-colors`
const selectCls = `${inputCls} [&>option]:bg-slate-900 cursor-pointer`
const rotuloCls = 'block text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1.5'

interface Props {
  lead:           CrmLead
  stages:         CrmStage[]
  profiles:       CrmProfile[]
  me:             { id: string; nome: string } | null
  onClose:        () => void
  onPatch:        (id: string, changes: Partial<CrmLead>) => Promise<void>
  onStageChange:  (lead: CrmLead, stageId: string) => void
  onDelete:       (id: string) => void
  onTasksChanged: () => void
  onToggleTask:   (task: CrmTask, concluida: boolean) => Promise<void>
  /** false enquanto a migration 038 não roda: sem canal/régua nas tarefas. */
  cadenciaOk:        boolean
  cadences:          CrmCadence[]
  passosDa:          (cadenceId: string) => CrmCadenceStep[]
  onAplicarCadencia: (lead: CrmLead, cadenceId: string, base?: string) => Promise<void>
  /** Migration 044 aplicada: qualificação, segmento, playbook e resultados. */
  comercialOk?:  boolean
  segmentos?:    CrmSegment[]
  onRespondeu?:  () => void
  onAgoraNao?:   () => Promise<void>
  onPediuParar?: () => Promise<void>
  /** Bloco de reuniões (Comercial · Fase 2), montado por quem abre o painel. */
  blocoReunioes?: React.ReactNode
}

export default function LeadPanel({
  lead, stages, profiles, me, onClose, onPatch, onStageChange, onDelete,
  onTasksChanged, onToggleTask, cadenciaOk, cadences, passosDa, onAplicarCadencia,
  comercialOk = false, segmentos = [], onRespondeu, onAgoraNao, onPediuParar, blocoReunioes,
}: Props) {
  const [interacoes, setInteracoes] = useState<CrmInteraction[]>([])
  const [tarefas, setTarefas]       = useState<CrmTask[]>([])
  const [carregando, setCarregando] = useState(true)
  const [tipoInt, setTipoInt]       = useState<CrmInteractionType>('ligacao')
  const [textoInt, setTextoInt]     = useState('')
  const [salvandoInt, setSalvandoInt] = useState(false)
  const [novaTarefa, setNovaTarefa] = useState<{ titulo: string; due_date: string; canal: CrmCanal } | null>(null)
  const [aplicando, setAplicando]   = useState(false)
  const [novaTag, setNovaTag]       = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [playbookAberto, setPlaybookAberto] = useState(false)
  const [processando, setProcessando] = useState(false)

  const stage = stages.find(s => s.id === lead.stage_id) ?? null
  const cor   = stage?.cor ?? '#6366f1'

  useEffect(() => { carregar() }, [lead.id, lead.stage_id, lead.status, lead.respondeu_em, lead.retomar_em, lead.nao_contatar])

  async function carregar() {
    setCarregando(true)
    const [{ data: ix }, { data: tk }] = await Promise.all([
      supabase.from('crm_interactions').select('*').eq('lead_id', lead.id).order('created_at', { ascending: false }).limit(200),
      supabase.from('crm_tasks').select('*').eq('lead_id', lead.id).order('due_date', { nullsFirst: false }),
    ])
    setInteracoes((ix ?? []) as CrmInteraction[])
    setTarefas((tk ?? []) as CrmTask[])
    setCarregando(false)
  }

  async function registrarInteracao() {
    const texto = textoInt.trim()
    if (!texto) return
    setSalvandoInt(true)
    const { data } = await supabase.from('crm_interactions').insert({
      lead_id: lead.id, tipo: tipoInt, conteudo: texto, autor_nome: me?.nome ?? null,
    }).select().single()
    if (data) setInteracoes(cur => [data as CrmInteraction, ...cur])
    await onPatch(lead.id, { data_ult_contato: new Date().toISOString() })
    setTextoInt('')
    setSalvandoInt(false)
  }

  async function criarTarefa() {
    if (!novaTarefa || !novaTarefa.titulo.trim()) return
    const { data } = await supabase.from('crm_tasks').insert({
      lead_id:          lead.id,
      titulo:           novaTarefa.titulo.trim(),
      due_date:         novaTarefa.due_date || null,
      ...(cadenciaOk ? { canal: novaTarefa.canal } : {}),
      responsavel_id:   lead.responsavel_id ?? me?.id ?? null,
      responsavel_nome: lead.responsavel_nome ?? me?.nome ?? null,
    }).select().single()
    if (data) {
      setTarefas(cur => [...cur, data as CrmTask])
      await supabase.from('crm_interactions').insert({
        lead_id: lead.id, tipo: 'tarefa', conteudo: `Tarefa criada: ${(data as CrmTask).titulo}`, autor_nome: me?.nome ?? null,
      })
      carregar()
      onTasksChanged()
    }
    setNovaTarefa(null)
  }

  async function alternarTarefa(t: CrmTask) {
    const concluida = !t.concluida
    setTarefas(cur => cur.map(x => (x.id === t.id ? { ...x, concluida, concluida_em: concluida ? new Date().toISOString() : null } : x)))
    await onToggleTask(t, concluida)
    if (concluida) carregar()
  }

  async function aplicarRegua(cadenceId: string) {
    setAplicando(true)
    await onAplicarCadencia(lead, cadenceId)
    await carregar()
    setAplicando(false)
  }

  async function removerTarefa(id: string) {
    setTarefas(cur => cur.filter(t => t.id !== id))
    await supabase.from('crm_tasks').delete().eq('id', id)
    onTasksChanged()
  }

  function adicionarTag() {
    const t = novaTag.trim()
    if (!t || lead.tags.includes(t)) { setNovaTag(''); return }
    onPatch(lead.id, { tags: [...lead.tags, t] })
    setNovaTag('')
  }

  async function rodar(fn?: () => Promise<void>) {
    if (!fn) return
    setProcessando(true)
    await fn()
    setProcessando(false)
  }

  const segmento = segmentos.find(sg => sg.id === lead.segmento_id) ?? null
  const temPlaybook = !!segmento && (segmento.objecoes.length > 0 || segmento.perguntas_diagnostico.length > 0)
  const instaUrl = instagramUrl(lead.instagram)
  const tel = soDigitos(lead.telefone)
  const tarefasFeitas  = tarefas.filter(t => t.concluida && !cancelada(t))
  const tarefasAtivas  = tarefas.filter(t => !cancelada(t))
  const temRegua       = tarefas.some(t => t.cadence_id)
  const statusChip = lead.status === 'ganho'
    ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/25'
    : lead.status === 'perdido'
      ? 'bg-red-500/15 text-red-300 ring-red-500/25'
      : 'bg-indigo-500/15 text-indigo-300 ring-indigo-500/25'

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      <aside className="relative w-full max-w-[440px] h-full bg-[#0b0d13] border-l border-white/[0.08] shadow-2xl shadow-black/60 flex flex-col animate-slide-in-right">

        {/* ── Cabeçalho ── */}
        <div className="px-5 pt-5 pb-4 border-b border-white/[0.06] shrink-0">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
              style={{ background: `${cor}22`, color: cor, boxShadow: `inset 0 0 0 1.5px ${cor}55` }}>
              {iniciais(lead.nome)}
            </div>
            <div className="flex-1 min-w-0">
              <input defaultValue={lead.nome} key={`nome-${lead.id}`}
                onBlur={e => { const v = e.target.value.trim(); if (v && v !== lead.nome) onPatch(lead.id, { nome: v }) }}
                className="w-full bg-transparent text-white font-semibold text-base outline-none focus:bg-white/[0.04] rounded-lg px-1 -ml-1 py-0.5 transition-colors" />
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${statusChip}`}>
                  {lead.status === 'ganho' ? 'Ganho' : lead.status === 'perdido' ? 'Perdido' : 'Em aberto'}
                </span>
                {lead.empresa && (
                  <span className="text-slate-400 text-[11px] inline-flex items-center gap-1 truncate">
                    <Building2 className="w-3 h-3" />{lead.empresa}
                  </span>
                )}
                <span className="text-slate-500 text-[11px] inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" />{diasDesde(lead.data_entrada_etapa)}d na etapa
                </span>
                {lead.nao_contatar && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold bg-red-500/15 text-red-300 ring-red-500/25 inline-flex items-center gap-1">
                    <Ban className="w-3 h-3" /> Não contatar
                  </span>
                )}
                {lead.retomar_em && !lead.nao_contatar && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full ring-1 bg-teal-500/15 text-teal-300 ring-teal-500/25">
                    retomar {fmtDataBR(lead.retomar_em)}
                  </span>
                )}
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Ações rápidas */}
          <div className="flex items-center gap-2 mt-4">
            <a href={tel ? waLink(lead.telefone) : undefined} target="_blank" rel="noopener noreferrer"
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold transition-colors
                ${tel ? 'bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/20 hover:bg-emerald-500/20' : 'bg-white/[0.03] text-slate-600 ring-1 ring-white/[0.06] pointer-events-none'}`}>
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
            {tel ? (
              <BotaoLigar telefone={lead.telefone} leadId={lead.id} autor={me?.nome ?? null} onRegistrada={carregar}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold transition-colors bg-white/[0.04] text-slate-300 ring-1 ring-white/[0.07] hover:bg-white/[0.08]">
                <Phone className="w-3.5 h-3.5" /> Ligar
              </BotaoLigar>
            ) : (
              <span className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold bg-white/[0.03] text-slate-600 ring-1 ring-white/[0.06]">
                <Phone className="w-3.5 h-3.5" /> Ligar
              </span>
            )}
            <a href={lead.email ? `mailto:${lead.email}` : undefined}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold transition-colors
                ${lead.email ? 'bg-white/[0.04] text-slate-300 ring-1 ring-white/[0.07] hover:bg-white/[0.08]' : 'bg-white/[0.03] text-slate-600 ring-1 ring-white/[0.06] pointer-events-none'}`}>
              <Mail className="w-3.5 h-3.5" /> E-mail
            </a>
            {comercialOk && instaUrl && (
              <a href={instaUrl} target="_blank" rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold bg-pink-500/10 text-pink-300 ring-1 ring-pink-500/20 hover:bg-pink-500/20 transition-colors">
                <Instagram className="w-3.5 h-3.5" /> Instagram
              </a>
            )}
            {comercialOk && (
              <BotaoMateriais segmentoId={lead.segmento_id} leadId={lead.id} autor={me?.nome ?? null} onRegistrado={carregar}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-semibold bg-fuchsia-500/10 text-fuchsia-300 ring-1 ring-fuchsia-500/20 hover:bg-fuchsia-500/20 transition-colors" />
            )}
          </div>

          {/* Resultado do contato: tira o lead da cadência */}
          {comercialOk && lead.status === 'aberto' && !lead.nao_contatar && (
            <div className="flex items-center gap-2 mt-2">
              <button onClick={onRespondeu} disabled={processando}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors">
                <Reply className="w-3.5 h-3.5" /> Respondeu
              </button>
              <button onClick={() => rodar(onAgoraNao)} disabled={processando}
                title="Volta para um lote em 30 dias"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold bg-white/[0.04] text-slate-300 ring-1 ring-white/[0.07] hover:bg-white/[0.08] disabled:opacity-50 transition-colors">
                {processando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PauseCircle className="w-3.5 h-3.5" />} Agora não
              </button>
              <button onClick={() => rodar(onPediuParar)} disabled={processando}
                title="Nunca mais contatar (LGPD)"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[11px] font-semibold bg-red-500/10 text-red-300 ring-1 ring-red-500/20 hover:bg-red-500/20 disabled:opacity-50 transition-colors">
                <Ban className="w-3.5 h-3.5" /> Pediu para parar
              </button>
            </div>
          )}
        </div>

        {/* ── Conteúdo ── */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">

          {/* Etapa + temperatura */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={rotuloCls}>Etapa</label>
              <select className={selectCls} value={lead.stage_id ?? ''}
                onChange={e => onStageChange(lead, e.target.value)}>
                {stages.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
              </select>
            </div>
            <div>
              <label className={rotuloCls}>Temperatura</label>
              <div className="flex gap-1.5">
                {TEMPERATURAS.map(t => (
                  <button key={t.key} onClick={() => onPatch(lead.id, { temperatura: t.key })}
                    className={`flex-1 py-2 rounded-xl text-[11px] font-semibold ring-1 transition-all
                      ${lead.temperatura === t.key ? t.chip : 'bg-white/[0.02] text-slate-500 ring-white/[0.06] hover:text-slate-300'}`}>
                    {t.icon}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {blocoReunioes}

          {/* Playbook do segmento: objeções e perguntas para a ligação ou reunião */}
          {comercialOk && temPlaybook && segmento && (
            <div className="rounded-2xl bg-indigo-500/[0.05] border border-indigo-500/20">
              <button onClick={() => setPlaybookAberto(a => !a)} className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left">
                <BookOpen className="w-3.5 h-3.5 text-indigo-300" />
                <span className="flex-1 text-indigo-100 text-xs font-semibold">Playbook · {segmento.nome}</span>
                <span className="text-indigo-300/70 text-[10px]">
                  {segmento.objecoes.length} objeções · {segmento.perguntas_diagnostico.length} perguntas
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-indigo-300 transition-transform ${playbookAberto ? 'rotate-180' : ''}`} />
              </button>
              {playbookAberto && (
                <div className="px-3.5 pb-3.5 space-y-4">
                  {segmento.perguntas_diagnostico.length > 0 && (
                    <div>
                      <p className={rotuloCls}>Perguntas de diagnóstico</p>
                      <ol className="space-y-1 list-decimal list-inside">
                        {segmento.perguntas_diagnostico.map((q, i) => (
                          <li key={i} className="text-slate-300 text-[11px] leading-relaxed">{q}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                  {segmento.objecoes.length > 0 && (
                    <div className="space-y-2">
                      <p className={rotuloCls}>Objeções</p>
                      {segmento.objecoes.map((o, i) => (
                        <details key={i} className="group rounded-xl bg-white/[0.03] border border-white/[0.06]">
                          <summary className="cursor-pointer list-none px-3 py-2 text-white text-[11px] font-medium flex items-center gap-2">
                            <ChevronDown className="w-3 h-3 text-slate-500 group-open:rotate-180 transition-transform" />
                            “{o.objecao}”
                          </summary>
                          <p className="px-3 pb-2.5 text-slate-300 text-[11px] leading-relaxed">{o.resposta}</p>
                        </details>
                      ))}
                    </div>
                  )}
                  {segmento.demo_url && (
                    <a href={segmento.demo_url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex text-indigo-300 text-[11px] hover:text-indigo-200 underline underline-offset-2">
                      Abrir vídeo da demo
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Registrar interação */}
          <div>
            <label className={rotuloCls}>Registrar interação</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {INTERACAO_MANUAL.map(tipo => {
                const meta = INTERACTION_META[tipo]
                const ativo = tipoInt === tipo
                return (
                  <button key={tipo} onClick={() => setTipoInt(tipo)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium ring-1 transition-all
                      ${ativo ? meta.tone : 'bg-white/[0.02] text-slate-400 ring-white/[0.06] hover:text-slate-200'}`}>
                    <meta.Icon className="w-3 h-3" /> {meta.label}
                  </button>
                )
              })}
            </div>
            <textarea value={textoInt} onChange={e => setTextoInt(e.target.value)} rows={2}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) registrarInteracao() }}
              placeholder="O que foi conversado? Qual o próximo passo?"
              className={`${inputCls} resize-none`} />
            <button onClick={registrarInteracao} disabled={salvandoInt || !textoInt.trim()}
              className="mt-2 w-full inline-flex items-center justify-center gap-2 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:hover:bg-indigo-500 text-white text-xs font-semibold transition-colors">
              {salvandoInt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Registrar {INTERACTION_META[tipoInt].label.toLowerCase()}
            </button>
          </div>

          {/* Dados do lead */}
          <div className="space-y-3">
            <label className={rotuloCls}>Dados</label>
            <div className="grid grid-cols-2 gap-3">
              <Campo leadId={lead.id} rotulo="Telefone" valor={lead.telefone ?? ''} mascara={maskPhone}
                onSave={v => onPatch(lead.id, { telefone: v || null })} placeholder="(00) 00000-0000" />
              <Campo leadId={lead.id} rotulo="E-mail" valor={lead.email ?? ''}
                onSave={v => onPatch(lead.id, { email: v || null })} placeholder="email@empresa.com" />
              <Campo leadId={lead.id} rotulo="Empresa" valor={lead.empresa ?? ''}
                onSave={v => onPatch(lead.id, { empresa: v || null })} placeholder="Empresa" />
              <div>
                <label className={rotuloCls}>Origem</label>
                <select className={selectCls} value={lead.origem ?? ''}
                  onChange={e => onPatch(lead.id, { origem: e.target.value || null })}>
                  <option value="">Sem origem</option>
                  {ORIGENS.map(o => <option key={o} value={o}>{o}</option>)}
                  {lead.origem && !ORIGENS.includes(lead.origem) && <option value={lead.origem}>{lead.origem}</option>}
                </select>
              </div>
              <Campo leadId={lead.id} rotulo="Valor (R$)" valor={numToMask(Number(lead.valor || 0))} mascara={maskBRL}
                onSave={v => onPatch(lead.id, { valor: parseBRL(v) ?? 0 })} placeholder="0,00" />
              <Campo leadId={lead.id} rotulo="Mensalidade (R$)" valor={numToMask(Number(lead.valor_recorrente || 0))} mascara={maskBRL}
                onSave={v => onPatch(lead.id, { valor_recorrente: parseBRL(v) ?? 0 })} placeholder="0,00" />
              <div>
                <label className={rotuloCls}>Responsável</label>
                <select className={selectCls} value={lead.responsavel_id ?? ''}
                  onChange={e => {
                    const p = profiles.find(x => x.id === e.target.value)
                    onPatch(lead.id, { responsavel_id: e.target.value || null, responsavel_nome: p?.full_name ?? null })
                  }}>
                  <option value="">Sem responsável</option>
                  {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
                </select>
              </div>
              <div>
                <label className={rotuloCls}>Próximo contato</label>
                <input type="date" className={inputCls} value={lead.proximo_contato?.slice(0, 10) ?? ''}
                  onChange={e => onPatch(lead.id, { proximo_contato: e.target.value || null })} />
              </div>
            </div>

            {/* Qualificação (prospecção em lote) */}
            {comercialOk && (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className={rotuloCls}>Segmento</label>
                  <select className={selectCls} value={lead.segmento_id ?? ''}
                    onChange={e => onPatch(lead.id, { segmento_id: e.target.value || null })}>
                    <option value="">Sem segmento</option>
                    {segmentos.map(sg => <option key={sg.id} value={sg.id}>{sg.nome}</option>)}
                  </select>
                </div>
                <div>
                  <label className={rotuloCls}>Tratamento</label>
                  <select className={selectCls} value={lead.tratamento ?? ''}
                    onChange={e => onPatch(lead.id, { tratamento: e.target.value || null })}>
                    <option value="">—</option>
                    {TRATAMENTOS.map(t => <option key={t} value={t}>{t}</option>)}
                    {lead.tratamento && !TRATAMENTOS.includes(lead.tratamento) && <option value={lead.tratamento}>{lead.tratamento}</option>}
                  </select>
                </div>
                <Campo leadId={lead.id} rotulo="Cidade" valor={lead.cidade ?? ''}
                  onSave={v => onPatch(lead.id, { cidade: v || null })} placeholder="Vilhena" />
                <Campo leadId={lead.id} rotulo="Área de atuação" valor={lead.area_atuacao ?? ''}
                  onSave={v => onPatch(lead.id, { area_atuacao: v || null })} placeholder="Previdenciário" />
                <Campo leadId={lead.id} rotulo="Instagram" valor={lead.instagram ?? ''}
                  onSave={v => onPatch(lead.id, { instagram: v || null })} placeholder="@escritorio" />
                <div>
                  <label className={rotuloCls}>Fonte do lead</label>
                  <select className={selectCls} value={lead.fonte_lead ?? ''}
                    onChange={e => onPatch(lead.id, { fonte_lead: e.target.value || null })}>
                    <option value="">—</option>
                    {FONTES_LEAD.map(f => <option key={f} value={f}>{f}</option>)}
                    {lead.fonte_lead && !FONTES_LEAD.includes(lead.fonte_lead) && <option value={lead.fonte_lead}>{lead.fonte_lead}</option>}
                  </select>
                </div>
                <div>
                  <label className={rotuloCls}>Classe</label>
                  <div className="flex gap-1.5">
                    {CLASSES.map(c => (
                      <button key={c} onClick={() => onPatch(lead.id, { classe: lead.classe === c ? null : c as CrmClasse })}
                        className={`flex-1 py-2 rounded-xl text-[11px] font-semibold ring-1 transition-all
                          ${lead.classe === c ? 'bg-indigo-500/20 text-indigo-200 ring-indigo-500/40' : 'bg-white/[0.02] text-slate-500 ring-white/[0.06] hover:text-slate-300'}`}>
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2 mt-5 cursor-pointer">
                  <input type="checkbox" checked={!!lead.anuncia} onChange={e => onPatch(lead.id, { anuncia: e.target.checked })}
                    className="w-3.5 h-3.5 accent-indigo-500" />
                  <span className="text-slate-300 text-xs">Anuncia (tráfego pago)</span>
                </label>
              </div>
            )}

            {/* Tags */}
            <div>
              <label className={rotuloCls}>Tags</label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {lead.tags.map(t => (
                  <span key={t} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.05] text-slate-300 text-[11px]">
                    <TagIcon className="w-3 h-3 text-slate-500" />{t}
                    <button onClick={() => onPatch(lead.id, { tags: lead.tags.filter(x => x !== t) })}
                      className="text-slate-500 hover:text-red-400 transition-colors"><X className="w-3 h-3" /></button>
                  </span>
                ))}
              </div>
              <input value={novaTag} onChange={e => setNovaTag(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); adicionarTag() } }}
                placeholder="+ adicionar tag e Enter" className={inputCls} />
            </div>

            {/* Observações */}
            <div>
              <label className={rotuloCls}>Observações</label>
              <textarea key={`obs-${lead.id}`} defaultValue={lead.observacoes ?? ''} rows={3}
                onBlur={e => { const v = e.target.value; if (v !== (lead.observacoes ?? '')) onPatch(lead.id, { observacoes: v || null }) }}
                placeholder="Contexto, necessidade, histórico de negociação..."
                className={`${inputCls} resize-none`} />
            </div>

            {lead.status === 'perdido' && lead.motivo_perda && (
              <div className="px-3 py-2.5 rounded-xl bg-red-500/[0.06] border border-red-500/20">
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-red-400/80 mb-1">Motivo da perda</p>
                <p className="text-red-200 text-xs">{lead.motivo_perda}</p>
              </div>
            )}
            {lead.status === 'ganho' && (
              <div className="px-3 py-2.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-500/20 flex items-center gap-2">
                <Trophy className="w-4 h-4 text-emerald-400 shrink-0" />
                <p className="text-emerald-200 text-xs">
                  Venda fechada em {fmtDataBR(lead.data_fechamento)} · {fmtBRL(Number(lead.valor || 0))}
                </p>
              </div>
            )}
          </div>

          {/* Régua de follow-up / tarefas */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className={`${rotuloCls} mb-0`}>
                {temRegua ? 'Régua de follow-up' : 'Tarefas'}
                {tarefasAtivas.length > 0 && ` · ${tarefasFeitas.length}/${tarefasAtivas.length} toques`}
              </label>
              <button onClick={() => setNovaTarefa({ titulo: '', due_date: '', canal: 'whatsapp' })}
                className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 transition-colors">
                <Plus className="w-3 h-3" /> Nova
              </button>
            </div>

            {tarefasAtivas.length > 0 && (
              <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden mb-3">
                <div className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.round((tarefasFeitas.length / tarefasAtivas.length) * 100)}%` }} />
              </div>
            )}

            {/* Aplicar uma régua quando o lead ainda não tem os toques */}
            {!temRegua && cadences.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {cadences.map(c => (
                  <button key={c.id} onClick={() => aplicarRegua(c.id)} disabled={aplicando}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.07] text-slate-300 text-[11px] hover:border-indigo-500/40 hover:text-indigo-200 disabled:opacity-50 transition-colors">
                    {aplicando ? <Loader2 className="w-3 h-3 animate-spin" /> : <Repeat className="w-3 h-3" />}
                    Aplicar {c.nome} · {passosDa(c.id).length} toques
                  </button>
                ))}
              </div>
            )}

            {novaTarefa && (
              <div className="mb-2 p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] space-y-2">
                <input autoFocus value={novaTarefa.titulo} onChange={e => setNovaTarefa({ ...novaTarefa, titulo: e.target.value })}
                  placeholder="Ex.: Enviar proposta revisada" className={inputCls} />
                <div className="flex gap-2">
                  {cadenciaOk && (
                    <select value={novaTarefa.canal} onChange={e => setNovaTarefa({ ...novaTarefa, canal: e.target.value as CrmCanal })}
                      className={`${selectCls} w-[120px] shrink-0`}>
                      {canaisDisponiveis(comercialOk).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                  )}
                  <input type="date" value={novaTarefa.due_date} onChange={e => setNovaTarefa({ ...novaTarefa, due_date: e.target.value })}
                    className={inputCls} />
                  <button onClick={criarTarefa} className="px-4 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors">
                    Criar
                  </button>
                  <button onClick={() => setNovaTarefa(null)} className="px-3 rounded-xl bg-white/5 border border-white/10 text-slate-400 text-xs hover:bg-white/10 transition-colors">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {tarefas.length === 0 && !novaTarefa && (
                <p className="text-slate-500 text-[11px] py-2">
                  Nenhuma tarefa. Aplique uma régua acima ou crie um follow-up avulso.
                </p>
              )}
              {tarefas.map(t => {
                const d = diasAte(t.due_date)
                const atrasada = !t.concluida && d !== null && d < 0
                const canal = canalOf(t.canal)
                const cancel = cancelada(t)
                return (
                  <div key={t.id} className={`group flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-colors
                    ${atrasada ? 'bg-red-500/[0.05] border-red-500/20' : 'bg-white/[0.02] border-white/[0.06]'}`}>
                    {cancel ? (
                      <span title="Cancelado: o lead saiu da cadência" className="shrink-0 text-slate-600">
                        <MinusSquare className="w-4 h-4" />
                      </span>
                    ) : (
                      <button onClick={() => alternarTarefa(t)}
                        title={t.concluida ? 'Reabrir toque' : 'Marcar como feito'}
                        className={`shrink-0 transition-colors ${t.concluida ? 'text-emerald-400 hover:text-slate-400' : 'text-slate-500 hover:text-emerald-400'}`}>
                        {t.concluida ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                      </button>
                    )}

                    {cadenciaOk && (
                      <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg ring-1 shrink-0 ${canal.tone}`}
                        title={canal.label}>
                        <canal.Icon className="w-3 h-3" />
                      </span>
                    )}

                    <div className="flex-1 min-w-0">
                      <p className={`text-xs truncate ${t.concluida ? 'text-slate-500 line-through' : 'text-white'}`}>
                        {t.titulo}
                        {cancel && <span className="no-underline text-slate-600 text-[10px]"> · cancelado</span>}
                        {t.resultado === 'nao_atendeu' && <span className="text-amber-400/80 text-[10px]"> · não atendeu</span>}
                      </p>
                      <p className={`text-[10px] flex items-center gap-1.5 ${atrasada ? 'text-red-300' : 'text-slate-500'}`}>
                        {t.dia_offset != null && <span className="text-slate-600">{labelDia(t.dia_offset)}</span>}
                        {t.due_date && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="w-2.5 h-2.5" />
                            {fmtDataBR(t.due_date)}{atrasada ? ` · ${Math.abs(d!)}d atrasada` : ''}
                          </span>
                        )}
                      </p>
                    </div>

                    <button onClick={() => removerTarefa(t.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-slate-600 hover:text-red-400 transition-all shrink-0">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Histórico */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <History className="w-3.5 h-3.5 text-slate-500" />
              <label className={`${rotuloCls} mb-0`}>Histórico</label>
              {!carregando && <span className="text-slate-600 text-[10px]">{interacoes.length} registro(s)</span>}
            </div>

            {carregando ? (
              <div className="flex justify-center py-6"><Loader2 className="w-4 h-4 text-indigo-400 animate-spin" /></div>
            ) : interacoes.length === 0 ? (
              <p className="text-slate-500 text-[11px] py-2">Nada registrado ainda.</p>
            ) : (
              <div className="relative pl-5 space-y-3">
                <div className="absolute left-[7px] top-1.5 bottom-1 w-px bg-white/[0.07]" />
                {interacoes.map(ix => {
                  const meta = INTERACTION_META[ix.tipo] ?? INTERACTION_META.nota
                  return (
                    <div key={ix.id} className="relative">
                      <span className={`absolute -left-5 top-1.5 w-[7px] h-[7px] rounded-full ring-2 ring-[#0b0d13] ${meta.dot}`} />
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ring-1 ${meta.tone}`}>
                          <meta.Icon className="w-2.5 h-2.5" />{meta.label}
                        </span>
                        <span className="text-slate-500 text-[10px]" title={fmtDataHoraBR(ix.created_at)}>
                          {relTime(ix.created_at)}
                        </span>
                        {ix.autor_nome && <span className="text-slate-600 text-[10px]">· {ix.autor_nome.split(' ')[0]}</span>}
                      </div>
                      {ix.conteudo && <p className="text-slate-300 text-xs mt-1 whitespace-pre-wrap break-words">{ix.conteudo}</p>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* ── Rodapé ── */}
        <div className="px-5 py-3.5 border-t border-white/[0.06] shrink-0 flex items-center gap-3">
          <p className="text-slate-600 text-[10px] flex-1">
            Criado em {fmtDataBR(lead.created_at)}
            {lead.data_ult_contato ? ` · último contato ${relTime(lead.data_ult_contato)}` : ''}
          </p>
          {confirmDel ? (
            <div className="flex items-center gap-2">
              <button onClick={() => setConfirmDel(false)}
                className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-[11px] hover:bg-white/10 transition-colors">
                Cancelar
              </button>
              <button onClick={() => onDelete(lead.id)}
                className="px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-[11px] font-semibold transition-colors">
                Excluir mesmo
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmDel(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 text-[11px] transition-colors">
              <Trash2 className="w-3.5 h-3.5" /> Excluir lead
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}

// ── Campo editável (salva ao sair do campo) ───────────────────────────────────

function Campo({ leadId, rotulo, valor, onSave, placeholder, mascara }: {
  leadId:       string
  rotulo:       string
  valor:        string
  onSave:       (v: string) => void
  placeholder?: string
  mascara?:     (v: string) => string
}) {
  const [v, setV] = useState(valor)
  useEffect(() => { setV(valor) }, [leadId, valor])

  return (
    <div>
      <label className={rotuloCls}>{rotulo}</label>
      <input value={v} placeholder={placeholder} className={inputCls}
        onChange={e => setV(mascara ? mascara(e.target.value) : e.target.value)}
        onBlur={() => { if (v !== valor) onSave(v.trim()) }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </div>
  )
}
