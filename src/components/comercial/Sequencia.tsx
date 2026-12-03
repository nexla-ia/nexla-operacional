import { useEffect, useMemo, useState } from 'react'
import {
  X, Copy, MessageCircle, Phone, Instagram, Check, PhoneOff, Reply, PauseCircle, Ban, SkipForward,
  Building2, MapPin, Loader2, Lightbulb, AlertTriangle, ArrowRight, PartyPopper, Megaphone, Sparkles,
} from 'lucide-react'
import type { CrmLead, CrmTask, CrmSegment, CrmTemplate, CrmStage } from '../../lib/types'
import { canalOf, soDigitos } from '../crm/constants'
import ReguaMini from '../crm/ReguaMini'
import { labelD } from './constants'
import { tarefasDosLeads, type Eu } from './dados'
import {
  renderizar, variaveisDoLead, variaveisVazias, templatePrincipal, templateAlternativo,
  templateConfirmacao, waLinkTexto, instagramUrl, rotuloVariavel,
} from './templates'
import { concluirToque, responder, agoraNao, pediuParar, type Mudancas } from './resultados'
import RespondeuModal from './RespondeuModal'
import { BotaoLigar, PosLigacao } from './Ligacao'
import { BotaoMateriais } from './Materiais'
import { useLinksMateriais } from './materiaisApi'

export type TarefaComLead = CrmTask & { lead: CrmLead }

interface Props {
  titulo:     string
  tarefas:    TarefaComLead[]
  templates:  CrmTemplate[]
  segmentos:  CrmSegment[]
  stages:     CrmStage[]
  me:         Eu | null
  /** Segmento do lote (quando o lead ainda não tem segmento próprio). */
  segmentoPadraoId?: string | null
  /** Para onde o botão do fim volta (padrão: "Hoje"). */
  voltarPara?: string
  onMudancas: (leadId: string, m: Mudancas) => void
  onClose:    () => void
}

type Placar = { feito: number; nao_atendeu: number; respondeu: number; agora_nao: number; parou: number; pulado: number }

const TECLAS = 'F feito · N não atendeu · R respondeu · A agora não · P pediu para parar · S pular'

/** Modo sequência: executa um bloco de toques lead a lead, com a mensagem pronta. */
export default function Sequencia({
  titulo, tarefas, templates, segmentos, stages, me, segmentoPadraoId, voltarPara = 'Hoje', onMudancas, onClose,
}: Props) {
  const [fila]                  = useState(tarefas)          // congelada: não muda enquanto executa
  const [idx, setIdx]           = useState(0)
  const [editado, setEditado]   = useState<Record<string, string>>({})
  const [modoAlt, setModoAlt]   = useState(false)           // depois do "não atendeu": plano B
  const [respondeu, setRespondeu] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [copiado, setCopiado]   = useState(false)
  const [ligou, setLigou]       = useState(false)           // clicou em Ligar: mostra o resultado da ligação
  const [toques, setToques]     = useState<Record<string, CrmTask[]>>({})
  const [erro, setErro]         = useState('')
  const [placar, setPlacar]     = useState<Placar>({ feito: 0, nao_atendeu: 0, respondeu: 0, agora_nao: 0, parou: 0, pulado: 0 })

  const atual  = fila[idx] ?? null
  const lead   = atual?.lead ?? null
  const fim    = idx >= fila.length
  const ctx    = { stages, autor: me?.nome ?? null }

  // Régua de cada lead, para a mini-régua do card
  useEffect(() => {
    tarefasDosLeads([...new Set(fila.map(t => t.lead_id))]).then(ts => {
      const m: Record<string, CrmTask[]> = {}
      for (const t of ts) if (t.cadence_id) (m[t.lead_id] ??= []).push(t)
      for (const k of Object.keys(m)) m[k].sort((a, b) => (a.dia_offset ?? 0) - (b.dia_offset ?? 0) || (a.due_date ?? '').localeCompare(b.due_date ?? ''))
      setToques(m)
    })
  }, [fila])

  const segmento = useMemo(() => {
    const id = lead?.segmento_id ?? segmentoPadraoId ?? null
    return segmentos.find(s => s.id === id) ?? null
  }, [lead, segmentoPadraoId, segmentos])

  const tpl    = atual ? templatePrincipal(templates, atual) : null
  const alt    = atual ? templateAlternativo(templates, atual) : null
  // {{material:chave}} vira link assinado de 30 dias, gerado agora (nunca guardado no template)
  const { links, carregando: gerandoLinks } = useLinksMateriais(segmento?.id, tpl?.corpo, alt?.corpo)

  const vars = useMemo(
    () => (lead ? variaveisDoLead({ lead, segmento, vendedor: me?.primeiroNome ?? '', materiais: links }) : {}),
    [lead, segmento, me, links],
  )
  const usado  = modoAlt && alt ? alt : tpl
  const ehInstrucao = !!usado && !usado.corpo.trim()
  // Tarefa do gestor IA: a descrição é o motivo (aparece à parte), não a mensagem
  const doGestor = atual?.origem === 'gestor_ia'
  const mensagemBase = usado && !ehInstrucao ? renderizar(usado.corpo, vars) : (doGestor ? '' : atual?.descricao ?? '')
  const chave  = atual ? `${atual.id}${modoAlt ? ':alt' : ''}` : ''
  const mensagem = editado[chave] ?? mensagemBase
  const vazias = (usado ? variaveisVazias(usado.corpo, vars) : []).filter(v => !(gerandoLinks && v.startsWith('material:')))
  const canal  = canalOf(modoAlt && alt ? alt.canal : atual?.canal)
  const tel    = soDigitos(lead?.telefone)
  const insta  = instagramUrl(lead?.instagram)
  const podeNaoAtender = atual?.canal === 'ligacao' || atual?.canal === 'visita'

  function proximo() {
    setModoAlt(false)
    setCopiado(false)
    setLigou(false)
    setErro('')
    setIdx(i => i + 1)
  }

  function contar(k: keyof Placar) { setPlacar(p => ({ ...p, [k]: p[k] + 1 })) }

  function aplicar(m: Mudancas) {
    if (!lead) return
    if (m.erro) setErro(m.erro)
    onMudancas(lead.id, m)
    setToques(cur => ({
      ...cur,
      [lead.id]: (cur[lead.id] ?? []).map(t => { const c = m.tasks.find(x => x.id === t.id); return c ? { ...t, ...c.changes } : t }),
    }))
  }

  async function executar(acao: 'feito' | 'nao_atendeu' | 'agora_nao' | 'parou' | 'pulado', notaExtra = '') {
    if (!atual || !lead || salvando) return
    if (acao === 'pulado') { contar('pulado'); proximo(); return }
    if (acao === 'parou' && !confirm(`${lead.nome} pediu para parar?\n\nSai da cadência e nunca mais entra em lote nem importação.`)) return
    setSalvando(true)
    const nota = notaExtra || (mensagem.trim() && !ehInstrucao && atual.canal !== 'ligacao' && atual.canal !== 'visita' ? `“${mensagem.trim().slice(0, 280)}”` : '')
    const m = acao === 'feito'       ? await concluirToque(atual, 'feito', ctx.autor, nota)
            : acao === 'nao_atendeu' ? await concluirToque(atual, 'nao_atendeu', ctx.autor, notaExtra)
            : acao === 'agora_nao'   ? await agoraNao(lead, ctx, { task: atual })
            :                          await pediuParar(lead, ctx, { task: atual })
    aplicar(m)
    setSalvando(false)
    if (m.erro) return
    contar(acao)
    // Não atendeu: fica no lead mostrando o plano B (ex.: áudio no WhatsApp)
    if (acao === 'nao_atendeu' && alt) { setModoAlt(true); setCopiado(false); return }
    proximo()
  }

  async function confirmarResposta(form: Parameters<typeof responder>[2]) {
    if (!atual || !lead) return
    const tplConf = templateConfirmacao(templates, segmento?.id)
    const m = await responder(lead, {
      ...ctx, responsavel: { id: atual.responsavel_id ?? me?.id ?? null, nome: atual.responsavel_nome ?? me?.nome ?? null },
    }, form, {
      task: atual,
      mensagemConfirmacao: (dia, hora) => tplConf ? renderizar(tplConf.corpo, { ...vars, dia, hora }) : '',
    })
    aplicar(m)
    setRespondeu(false)
    if (m.erro) return
    contar('respondeu')
    proximo()
  }

  async function copiar() {
    try { await navigator.clipboard.writeText(mensagem); setCopiado(true) } catch { setErro('Não consegui copiar — selecione o texto e copie.') }
  }

  // Atalhos de teclado (fora dos campos de texto)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (respondeu || e.ctrlKey || e.metaKey || e.altKey) return
      const alvo = e.target as HTMLElement | null
      if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) {
        if (e.key === 'Escape') alvo.blur()
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'escape') { onClose(); return }
      if (fim) return
      if (modoAlt) {
        if (k === 'enter' || k === 'arrowright' || k === 'f' || k === 's') { e.preventDefault(); proximo() }
        return
      }
      if (k === 'f') executar('feito')
      else if (k === 'n' && podeNaoAtender) executar('nao_atendeu')
      else if (k === 'r') setRespondeu(true)
      else if (k === 'a') executar('agora_nao')
      else if (k === 'p') executar('parou')
      else if (k === 's' || k === 'arrowright') executar('pulado')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const total = fila.length
  const pct   = total ? Math.round((Math.min(idx, total) / total) * 100) : 100

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6">
      <div className="relative w-full max-w-4xl flex flex-col bg-slate-900 border border-white/[0.09] rounded-3xl shadow-2xl shadow-black/60 overflow-hidden animate-fade-in-up">

        {/* Topo: bloco + progresso */}
        <div className="px-6 pt-5 pb-4 border-b border-white/[0.07] shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-8 h-8 rounded-xl ring-1 flex items-center justify-center ${canal.tone}`}>
              <canal.Icon className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white font-semibold text-sm truncate">{titulo}</p>
              <p className="text-slate-500 text-[11px]">{fim ? 'Bloco concluído' : `${idx + 1} de ${total}`} · {TECLAS}</p>
            </div>
            <button onClick={onClose} title="Fechar (Esc)" className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.07] transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden mt-3">
            <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {fim ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-10 text-center">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/25 flex items-center justify-center">
              <PartyPopper className="w-6 h-6 text-emerald-400" />
            </div>
            <p className="text-white font-semibold text-lg">Bloco concluído</p>
            <div className="flex flex-wrap justify-center gap-2 text-xs">
              <Chip cor="emerald" texto={`${placar.feito} feitos`} />
              {placar.nao_atendeu > 0 && <Chip cor="amber" texto={`${placar.nao_atendeu} não atenderam`} />}
              {placar.respondeu > 0 && <Chip cor="cyan" texto={`${placar.respondeu} responderam`} />}
              {placar.agora_nao > 0 && <Chip cor="slate" texto={`${placar.agora_nao} agora não`} />}
              {placar.parou > 0 && <Chip cor="red" texto={`${placar.parou} pediram para parar`} />}
              {placar.pulado > 0 && <Chip cor="slate" texto={`${placar.pulado} pulados (continuam pendentes)`} />}
            </div>
            <button onClick={onClose} className="mt-3 px-6 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold transition-colors">
              Voltar para {voltarPara}
            </button>
          </div>
        ) : atual && lead && (
          <div className="flex-1 overflow-y-auto px-6 py-5 grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-6">

            {/* Card do lead */}
            <div className="space-y-3">
              <div>
                <p className="text-white font-semibold text-base leading-tight">
                  {lead.tratamento ? <span className="text-slate-400 font-normal">{lead.tratamento} </span> : null}{lead.nome}
                </p>
                {lead.empresa && (
                  <p className="text-slate-400 text-xs mt-1 flex items-center gap-1.5"><Building2 className="w-3 h-3 shrink-0" />{lead.empresa}</p>
                )}
                {lead.cidade && (
                  <p className="text-slate-500 text-xs mt-0.5 flex items-center gap-1.5"><MapPin className="w-3 h-3 shrink-0" />{lead.cidade}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {lead.classe && <Chip cor="indigo" texto={`Classe ${lead.classe}`} />}
                {lead.area_atuacao && <Chip cor="slate" texto={lead.area_atuacao} />}
                {lead.anuncia && <Chip cor="amber" texto="Anuncia" Icon={Megaphone} />}
                {segmento && <Chip cor="slate" texto={segmento.nome} />}
              </div>
              <div className="space-y-1 text-xs">
                {tel && <p className="text-slate-300 tabular-nums">{lead.telefone}</p>}
                {insta && (
                  <a href={insta} target="_blank" rel="noopener noreferrer" className="text-pink-300 hover:text-pink-200 inline-flex items-center gap-1">
                    <Instagram className="w-3 h-3" />{lead.instagram}
                  </a>
                )}
              </div>
              {(toques[lead.id]?.length ?? 0) > 0 && (
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-0.5">Régua</p>
                  <ReguaMini toques={toques[lead.id]} destaqueId={atual.id} />
                </div>
              )}
            </div>

            {/* Toque + mensagem + ações */}
            <div className="space-y-4 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold ring-1 ${canal.tone}`}>
                  <canal.Icon className="w-3.5 h-3.5" />{canal.label}
                </span>
                <span className="text-white text-sm font-medium">
                  {atual.dia_offset != null && <span className="text-slate-500">{labelD(atual.dia_offset)} · </span>}
                  {modoAlt && alt ? alt.titulo : atual.titulo}
                </span>
              </div>

              {doGestor && (atual.motivo || atual.descricao) && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-violet-500/10 border border-violet-500/25 text-violet-100 text-xs">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5 text-violet-300" />
                  <span><span className="font-semibold">Gestor IA:</span> {atual.motivo || atual.descricao}</span>
                </div>
              )}

              {modoAlt && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs">
                  <PhoneOff className="w-3.5 h-3.5" /> Não atendeu — plano B abaixo. Enter ou → para ir ao próximo.
                </div>
              )}

              {usado?.observacao && (
                <div className={`flex items-start gap-2 px-3 py-2.5 rounded-xl text-xs
                  ${ehInstrucao ? 'bg-indigo-500/10 border border-indigo-500/25 text-indigo-100' : 'bg-white/[0.03] border border-white/[0.07] text-slate-300'}`}>
                  <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
                  <span>{usado.observacao}</span>
                </div>
              )}

              {!ehInstrucao && (
                <div>
                  <textarea value={mensagem} rows={atual.canal === 'ligacao' || atual.canal === 'visita' ? 7 : 6}
                    onChange={e => setEditado(cur => ({ ...cur, [chave]: e.target.value }))}
                    placeholder="Sem mensagem pronta para este toque — escreva aqui."
                    className="w-full px-4 py-3 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-white text-sm leading-relaxed placeholder-slate-600 focus:outline-none focus:border-indigo-500/40 resize-y" />
                  {gerandoLinks && <p className="mt-1.5 text-slate-500 text-[11px]">Gerando o link do material…</p>}
                  {vazias.length > 0 && (
                    <p className="mt-1.5 text-amber-300 text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="w-3 h-3" /> Sem {vazias.map(rotuloVariavel).join(', ')} para este lead — confira o texto antes de enviar.
                    </p>
                  )}
                </div>
              )}

              {/* Abrir o canal */}
              <div className="flex flex-wrap gap-2">
                {!ehInstrucao && (
                  <button onClick={copiar}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] ring-1 ring-white/10 text-slate-200 text-xs font-semibold hover:bg-white/10 transition-colors">
                    {copiado ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiado ? 'Copiado' : 'Copiar'}
                  </button>
                )}
                {tel && (
                  <a href={waLinkTexto(lead.telefone, ehInstrucao ? '' : mensagem)} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 ring-1 ring-emerald-500/30 text-emerald-200 text-xs font-semibold hover:bg-emerald-500/25 transition-colors">
                    <MessageCircle className="w-3.5 h-3.5" /> Abrir WhatsApp
                  </a>
                )}
                <BotaoLigar telefone={lead.telefone} leadId={lead.id} autor={ctx.autor}
                  onLigou={() => { if (atual.canal === 'ligacao' && !modoAlt) setLigou(true) }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-500/15 ring-1 ring-blue-500/30 text-blue-200 text-xs font-semibold hover:bg-blue-500/25 transition-colors">
                  <Phone className="w-3.5 h-3.5" /> Ligar
                </BotaoLigar>
                {insta && (
                  <a href={insta} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pink-500/15 ring-1 ring-pink-500/30 text-pink-200 text-xs font-semibold hover:bg-pink-500/25 transition-colors">
                    <Instagram className="w-3.5 h-3.5" /> Abrir Instagram
                  </a>
                )}
                <BotaoMateriais segmentoId={segmento?.id} leadId={lead.id} autor={ctx.autor}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-fuchsia-500/15 ring-1 ring-fuchsia-500/30 text-fuchsia-200 text-xs font-semibold hover:bg-fuchsia-500/25 transition-colors" />
                {!tel && <span className="text-slate-500 text-[11px] self-center">Lead sem telefone</span>}
              </div>

              {erro && <p className="text-red-300 text-xs">{erro}</p>}

              {ligou && !modoAlt && (
                <PosLigacao salvando={salvando} planoB={alt?.titulo}
                  onDecisor={() => setRespondeu(true)}
                  onSecretaria={nota => executar('feito', nota)}
                  onNaoAtendeu={() => executar('nao_atendeu')}
                  onCaixaPostal={() => executar('nao_atendeu', 'Caixa postal')} />
              )}

              {/* Resultado */}
              {modoAlt ? (
                <button onClick={proximo}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-2xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold transition-colors">
                  Próximo lead <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  <Acao tecla="F" Icon={Check} label="Feito" cor="emerald" onClick={() => executar('feito')} disabled={salvando} destaque />
                  {podeNaoAtender && (
                    <Acao tecla="N" Icon={PhoneOff} label="Não atendeu" cor="amber" onClick={() => executar('nao_atendeu')} disabled={salvando} />
                  )}
                  <Acao tecla="R" Icon={Reply} label="Respondeu" cor="cyan" onClick={() => setRespondeu(true)} disabled={salvando} />
                  <Acao tecla="A" Icon={PauseCircle} label="Agora não" cor="slate" onClick={() => executar('agora_nao')} disabled={salvando} />
                  <Acao tecla="P" Icon={Ban} label="Pediu para parar" cor="red" onClick={() => executar('parou')} disabled={salvando} />
                  <Acao tecla="S" Icon={SkipForward} label="Pular" cor="slate" onClick={() => executar('pulado')} disabled={salvando} />
                </div>
              )}
              {salvando && <p className="text-slate-500 text-[11px] flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> salvando…</p>}
            </div>
          </div>
        )}
      </div>

      {respondeu && lead && (
        <RespondeuModal lead={lead} onClose={() => setRespondeu(false)} onConfirm={confirmarResposta} />
      )}
    </div>
  )
}

const CORES = {
  emerald: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/30 hover:bg-emerald-500/25',
  amber:   'bg-amber-500/15 text-amber-200 ring-amber-500/30 hover:bg-amber-500/25',
  cyan:    'bg-cyan-500/15 text-cyan-200 ring-cyan-500/30 hover:bg-cyan-500/25',
  red:     'bg-red-500/10 text-red-300 ring-red-500/25 hover:bg-red-500/20',
  slate:   'bg-white/[0.04] text-slate-300 ring-white/[0.08] hover:bg-white/[0.08]',
  indigo:  'bg-indigo-500/15 text-indigo-200 ring-indigo-500/30 hover:bg-indigo-500/25',
}

function Acao({ tecla, Icon, label, cor, onClick, disabled, destaque }: {
  tecla: string; Icon: typeof Check; label: string; cor: keyof typeof CORES
  onClick: () => void; disabled?: boolean; destaque?: boolean
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-xl ring-1 text-xs font-semibold transition-colors disabled:opacity-50 ${CORES[cor]} ${destaque ? 'sm:col-span-1' : ''}`}>
      <Icon className="w-3.5 h-3.5" />
      <span className="flex-1 text-left">{label}</span>
      <kbd className="px-1.5 py-0.5 rounded-md bg-black/30 text-[10px] font-mono">{tecla}</kbd>
    </button>
  )
}

function Chip({ cor, texto, Icon }: { cor: keyof typeof CORES; texto: string; Icon?: typeof Check }) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${CORES[cor].split(' hover:')[0]}`}>
      {Icon && <Icon className="w-3 h-3" />}{texto}
    </span>
  )
}
