// Um toque do lote aberto pela célula da matriz: mensagem pronta, canal,
// resultado e, para toque feito hoje, o desfazer.

import { useEffect, useMemo, useState } from 'react'
import {
  X, Copy, Check, MessageCircle, Phone, Instagram, MapPin, PhoneOff, Reply, PauseCircle, Ban,
  AlertTriangle, Lightbulb, Loader2, Undo2, CalendarClock,
} from 'lucide-react'
import type { CrmLead, CrmSegment, CrmStage, CrmTask, CrmTemplate } from '../../lib/types'
import { canalOf, cancelada, fmtDataBR, fmtDataHoraBR, hojeISO, soDigitos } from '../crm/constants'
import { labelD } from './constants'
import { diaSemana, type Eu } from './dados'
import {
  renderizar, variaveisDoLead, variaveisVazias, templatePrincipal, templateAlternativo,
  templateConfirmacao, waLinkTexto, instagramUrl, rotuloVariavel,
} from './templates'
import { concluirToque, responder, agoraNao, pediuParar, desfazerToque, podeDesfazer, type Mudancas } from './resultados'
import RespondeuModal from './RespondeuModal'
import { BotaoLigar, PosLigacao } from './Ligacao'
import { useLinksMateriais } from './materiaisApi'

export interface Ancora { top: number; left: number; bottom: number; width: number }

const LARGURA = 384

const RESULTADO_LABEL: Record<string, string> = {
  feito: 'feito', nao_atendeu: 'não atendeu', respondeu: 'respondeu', sem_resposta: 'sem resposta',
  pulado: 'pulado', cancelado: 'cancelado',
}

/** "qui 10/12" */
function diaCurto(iso: string): string {
  return `${diaSemana(iso)} ${fmtDataBR(iso).slice(0, 5)}`
}

export default function ToqueDoLote({ task, lead, ancora, templates, segmento, stages, me, onMudancas, onClose }: {
  task:      CrmTask
  lead:      CrmLead
  ancora:    Ancora | null
  templates: CrmTemplate[]
  segmento:  CrmSegment | null
  stages:    CrmStage[]
  me:        Eu | null
  onMudancas: (m: Mudancas) => void
  onClose:   () => void
}) {
  const [editado, setEditado]     = useState<string | null>(null)
  const [copiado, setCopiado]     = useState(false)
  const [ligou, setLigou]         = useState(false)
  const [planoB, setPlanoB]       = useState(false)
  const [respondeu, setRespondeu] = useState(false)
  const [salvando, setSalvando]   = useState(false)
  const [erro, setErro]           = useState('')
  const [largura, setLargura]     = useState(() => window.innerWidth)

  useEffect(() => {
    const onResize = () => setLargura(window.innerWidth)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !respondeu) onClose() }
    window.addEventListener('resize', onResize)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onKey) }
  }, [onClose, respondeu])

  const autor  = me?.nome ?? null
  const ctx    = { stages, autor }
  const hoje   = hojeISO()
  const canal  = canalOf(task.canal)
  const tpl    = templatePrincipal(templates, task)
  const alt    = templateAlternativo(templates, task)
  const { links, carregando: gerandoLinks } = useLinksMateriais(segmento?.id ?? lead.segmento_id, tpl?.corpo, alt?.corpo)
  const vars   = useMemo(() => variaveisDoLead({ lead, segmento, vendedor: me?.primeiroNome ?? '', materiais: links }), [lead, segmento, me, links])
  const ehInstrucao = !!tpl && !tpl.corpo.trim()
  const mensagemBase = tpl && !ehInstrucao ? renderizar(tpl.corpo, vars) : (task.descricao ?? '')
  const mensagem = editado ?? mensagemBase
  const vazias = (tpl ? variaveisVazias(tpl.corpo, vars) : []).filter(v => !(gerandoLinks && v.startsWith('material:')))
  const textoPlanoB = alt?.corpo.trim() ? renderizar(alt.corpo, vars) : ''
  const tel    = soDigitos(lead.telefone)
  const insta  = instagramUrl(lead.instagram)
  const feito  = task.concluida
  const cancel = cancelada(task)
  const dia    = task.due_date ?? hoje
  const status = cancel ? { t: 'cancelado', c: 'bg-slate-500/15 text-slate-300 ring-slate-500/25' }
    : feito ? { t: 'feito', c: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/25' }
    : dia < hoje ? { t: 'atrasado', c: 'bg-red-500/15 text-red-300 ring-red-500/25' }
    : dia === hoje ? { t: 'hoje', c: 'bg-amber-500/15 text-amber-300 ring-amber-500/25' }
    : { t: 'pendente', c: 'bg-white/[0.05] text-slate-300 ring-white/10' }
  const podeNaoAtender = task.canal === 'ligacao' || task.canal === 'visita'
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([lead.empresa, lead.cidade].filter(Boolean).join(' ') || lead.nome)}`

  async function rodar(fn: () => Promise<Mudancas>, fechar = true) {
    if (salvando) return
    setSalvando(true)
    setErro('')
    const m = await fn()
    onMudancas(m)
    setSalvando(false)
    if (m.erro) { setErro(m.erro); return }
    if (fechar) onClose()
  }

  function resultado(acao: 'feito' | 'nao_atendeu' | 'agora_nao' | 'parou', nota = '') {
    if (acao === 'parou' && !confirm(`${lead.nome} pediu para parar?\n\nSai da cadência e nunca mais entra em lote nem importação.`)) return
    const notaMsg = nota || (acao === 'feito' && mensagem.trim() && !ehInstrucao && !podeNaoAtender ? `“${mensagem.trim().slice(0, 280)}”` : '')
    // Não atendeu com plano B (ex.: áudio de 20 s): fica aberto mostrando o plano B
    const ficaNoPlanoB = acao === 'nao_atendeu' && !!textoPlanoB
    rodar(async () => {
      if (acao === 'feito')       return concluirToque(task, 'feito', autor, notaMsg)
      if (acao === 'nao_atendeu') return concluirToque(task, 'nao_atendeu', autor, nota)
      if (acao === 'agora_nao')   return agoraNao(lead, ctx, { task })
      return pediuParar(lead, ctx, { task })
    }, !ficaNoPlanoB).then(() => { if (ficaNoPlanoB) setPlanoB(true) })
  }

  async function confirmarResposta(form: Parameters<typeof responder>[2]) {
    const tplConf = templateConfirmacao(templates, segmento?.id)
    await rodar(() => responder(lead, {
      ...ctx, responsavel: { id: task.responsavel_id ?? me?.id ?? null, nome: task.responsavel_nome ?? me?.nome ?? null },
    }, form, {
      task,
      mensagemConfirmacao: (d, h) => tplConf ? renderizar(tplConf.corpo, { ...vars, dia: d, hora: h }) : '',
    }))
    setRespondeu(false)
  }

  async function copiar(texto: string) {
    try { await navigator.clipboard.writeText(texto); setCopiado(true) } catch { setErro('Não consegui copiar: selecione o texto e copie.') }
  }

  // Posição: ao lado da célula no computador; no celular, centralizado.
  const celular = largura < 640 || !ancora
  const alturaTela = window.innerHeight
  // Abaixo da célula; se sobrar pouco espaço embaixo, sobe (e rola por dentro se precisar).
  const topo = celular ? 0 : Math.max(8, Math.min(ancora.bottom + 6, alturaTela - 520))
  const estilo = celular ? undefined : {
    left: Math.max(8, Math.min(ancora.left + ancora.width / 2 - LARGURA / 2, largura - LARGURA - 8)),
    top:  topo,
    width: LARGURA,
    maxHeight: alturaTela - topo - 8,
  }

  const botaoCls = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl ring-1 text-xs font-semibold transition-colors'

  return (
    <div className={`fixed inset-0 z-50 ${celular ? 'flex items-center justify-center p-3' : ''}`}>
      <div className={`absolute inset-0 ${celular ? 'bg-black/70 backdrop-blur-sm' : 'bg-black/20'}`} onClick={onClose} />
      <div role="dialog" aria-label={`Toque ${task.titulo} · ${lead.nome}`} style={estilo}
        className={`${celular ? 'relative w-full max-w-md' : 'absolute'} max-h-[calc(100vh-24px)] overflow-y-auto
          bg-slate-900 border border-white/[0.1] rounded-2xl shadow-2xl shadow-black/70 animate-fade-in-up`}>

        {/* Cabeçalho */}
        <div className="flex items-start gap-2.5 px-4 pt-4 pb-3 border-b border-white/[0.07] sticky top-0 bg-slate-900 z-10">
          <div className={`w-8 h-8 rounded-xl ring-1 flex items-center justify-center shrink-0 ${canal.tone}`}>
            <canal.Icon className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white text-sm font-semibold leading-tight">
              {task.dia_offset != null && <span className="text-slate-500 font-normal">{labelD(task.dia_offset)} · </span>}{task.titulo}
            </p>
            <p className="text-slate-400 text-[11px] mt-0.5 flex flex-wrap items-center gap-x-1.5">
              <span>{canal.label}</span><span>·</span><span>{diaCurto(dia)}</span>
              <span className={`px-1.5 py-px rounded-full ring-1 text-[10px] font-semibold ${status.c}`}>{status.t}</span>
            </p>
            <p className="text-slate-500 text-[11px] truncate">{lead.tratamento ? `${lead.tratamento} ` : ''}{lead.nome}{lead.empresa ? ` · ${lead.empresa}` : ''}</p>
          </div>
          <button onClick={onClose} title="Fechar (Esc)" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.07] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3.5 space-y-3">
          {feito && !planoB ? (
            // ── Toque já feito ou cancelado ──
            <div className="space-y-3">
              {cancel ? (
                <p className="text-slate-300 text-xs">Cancelado: o lead saiu da cadência (respondeu, agora não, pediu para parar ou saiu do lote).</p>
              ) : (
                <p className="text-slate-300 text-xs">
                  <span className="text-white font-semibold">{RESULTADO_LABEL[task.resultado ?? 'feito'] ?? task.resultado}</span>
                  {task.concluida_em && <> em {fmtDataHoraBR(task.concluida_em)}</>}
                  {task.responsavel_nome && <> · {task.responsavel_nome}</>}
                </p>
              )}
              {podeDesfazer(task) ? (
                <div className="space-y-1.5">
                  <button onClick={() => rodar(() => desfazerToque(task, autor))} disabled={salvando}
                    className={`${botaoCls} bg-white/[0.04] text-slate-200 ring-white/10 hover:bg-white/[0.08] disabled:opacity-50`}>
                    {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />} Desfazer este resultado
                  </button>
                  <p className="text-slate-500 text-[10px]">O toque volta a pendente. Se o lead já saiu da cadência, a situação dele não muda.</p>
                </div>
              ) : !cancel && (
                <p className="text-slate-500 text-[10px]">Só dá para desfazer no mesmo dia em que o toque foi feito.</p>
              )}
            </div>
          ) : planoB ? (
            // ── Não atendeu: plano B do passo ──
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs">
                <PhoneOff className="w-3.5 h-3.5" /> Não atendeu. Plano B: {alt?.titulo}
              </div>
              <textarea readOnly value={textoPlanoB} rows={5}
                className="w-full px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-white text-xs leading-relaxed resize-y" />
              <div className="flex flex-wrap gap-2">
                <button onClick={() => copiar(textoPlanoB)} className={`${botaoCls} bg-white/[0.05] ring-white/10 text-slate-200 hover:bg-white/10`}>
                  {copiado ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiado ? 'Copiado' : 'Copiar'}
                </button>
                {tel && (
                  <a href={waLinkTexto(lead.telefone, textoPlanoB)} target="_blank" rel="noopener noreferrer"
                    className={`${botaoCls} bg-emerald-500/15 ring-emerald-500/30 text-emerald-200 hover:bg-emerald-500/25`}>
                    <MessageCircle className="w-3.5 h-3.5" /> Abrir WhatsApp
                  </a>
                )}
                <button onClick={onClose} className={`${botaoCls} bg-indigo-500 hover:bg-indigo-400 text-white ring-indigo-400/40 ml-auto`}>Fechar</button>
              </div>
            </div>
          ) : (
            // ── Toque pendente ──
            <>
              {dia > hoje && (
                <p className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-200 text-[11px]">
                  <CalendarClock className="w-3.5 h-3.5 shrink-0" /> Este toque estava previsto para {diaCurto(dia)}. Dá para fazer antes.
                </p>
              )}
              {tpl?.observacao && (
                <p className={`flex items-start gap-2 px-3 py-2 rounded-xl text-[11px]
                  ${ehInstrucao ? 'bg-indigo-500/10 border border-indigo-500/25 text-indigo-100' : 'bg-white/[0.03] border border-white/[0.07] text-slate-300'}`}>
                  <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-px text-amber-300" />{tpl.observacao}
                </p>
              )}
              {!ehInstrucao && (
                <div>
                  <textarea value={mensagem} rows={podeNaoAtender ? 6 : 5} onChange={e => { setEditado(e.target.value); setCopiado(false) }}
                    placeholder="Sem mensagem pronta para este toque. Escreva aqui."
                    className="w-full px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-white text-xs leading-relaxed placeholder-slate-600 focus:outline-none focus:border-indigo-500/40 resize-y" />
                  {vazias.length > 0 && (
                    <p className="mt-1 text-amber-300 text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="w-3 h-3 shrink-0" /> Sem {vazias.map(rotuloVariavel).join(', ')} para este lead: confira o texto antes de enviar.
                    </p>
                  )}
                </div>
              )}

              {/* Canal */}
              <div className="flex flex-wrap gap-2">
                {!ehInstrucao && (
                  <button onClick={() => copiar(mensagem)} className={`${botaoCls} bg-white/[0.05] ring-white/10 text-slate-200 hover:bg-white/10`}>
                    {copiado ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copiado ? 'Copiado' : 'Copiar'}
                  </button>
                )}
                {task.canal === 'ligacao' && (
                  <BotaoLigar telefone={lead.telefone} leadId={lead.id} autor={autor} onLigou={() => setLigou(true)}
                    className={`${botaoCls} bg-blue-500/15 ring-blue-500/30 text-blue-200 hover:bg-blue-500/25`}>
                    <Phone className="w-3.5 h-3.5" /> Ligar
                  </BotaoLigar>
                )}
                {(task.canal === 'whatsapp' || task.canal === 'ligacao') && tel && (
                  <a href={waLinkTexto(lead.telefone, task.canal === 'whatsapp' && !ehInstrucao ? mensagem : '')} target="_blank" rel="noopener noreferrer"
                    className={`${botaoCls} bg-emerald-500/15 ring-emerald-500/30 text-emerald-200 hover:bg-emerald-500/25`}>
                    <MessageCircle className="w-3.5 h-3.5" /> Abrir WhatsApp
                  </a>
                )}
                {task.canal === 'instagram' && insta && (
                  <a href={insta} target="_blank" rel="noopener noreferrer"
                    className={`${botaoCls} bg-pink-500/15 ring-pink-500/30 text-pink-200 hover:bg-pink-500/25`}>
                    <Instagram className="w-3.5 h-3.5" /> Abrir Instagram
                  </a>
                )}
                {task.canal === 'visita' && (
                  <a href={maps} target="_blank" rel="noopener noreferrer"
                    className={`${botaoCls} bg-amber-500/15 ring-amber-500/30 text-amber-200 hover:bg-amber-500/25`}>
                    <MapPin className="w-3.5 h-3.5" /> Abrir no Maps
                  </a>
                )}
                {!tel && (task.canal === 'ligacao' || task.canal === 'whatsapp') && <span className="text-slate-500 text-[11px] self-center">Lead sem telefone</span>}
                {task.canal === 'instagram' && !insta && <span className="text-slate-500 text-[11px] self-center">Lead sem Instagram</span>}
              </div>

              {ligou && (
                <PosLigacao salvando={salvando} planoB={alt?.titulo}
                  onDecisor={() => setRespondeu(true)}
                  onSecretaria={nota => resultado('feito', nota)}
                  onNaoAtendeu={() => resultado('nao_atendeu')}
                  onCaixaPostal={() => resultado('nao_atendeu', 'Caixa postal')} />
              )}

              {/* Resultado */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Resultado Icon={Check} label="Feito" cor="emerald" onClick={() => resultado('feito')} disabled={salvando} />
                {podeNaoAtender && <Resultado Icon={PhoneOff} label="Não atendeu" cor="amber" onClick={() => resultado('nao_atendeu')} disabled={salvando} />}
                <Resultado Icon={Reply} label="Respondeu" cor="cyan" onClick={() => setRespondeu(true)} disabled={salvando} />
                <Resultado Icon={PauseCircle} label="Agora não" cor="slate" onClick={() => resultado('agora_nao')} disabled={salvando} />
                <Resultado Icon={Ban} label="Pediu para parar" cor="red" onClick={() => resultado('parou')} disabled={salvando} />
              </div>
            </>
          )}

          {erro && <p className="text-red-300 text-xs">{erro}</p>}
          {salvando && <p className="text-slate-500 text-[11px] flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> salvando…</p>}
        </div>
      </div>

      {respondeu && (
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
}

function Resultado({ Icon, label, cor, onClick, disabled }: {
  Icon: typeof Check; label: string; cor: keyof typeof CORES; onClick: () => void; disabled?: boolean
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-2 px-3 py-2.5 rounded-xl ring-1 text-xs font-semibold transition-colors disabled:opacity-50 ${CORES[cor]}`}>
      <Icon className="w-3.5 h-3.5" />{label}
    </button>
  )
}
