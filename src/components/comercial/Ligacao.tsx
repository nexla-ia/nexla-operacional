// Ligar pelo computador: o link sai sempre em tel:+55… (o Vincular ao Celular do
// Windows atende esse formato) e cada clique fica no histórico do lead.

import { useState, type ReactNode } from 'react'
import { UserCheck, Users, PhoneOff, Voicemail, Check } from 'lucide-react'
import { telLink } from '../crm/constants'
import { registrarLigacao } from './resultados'

/** <a href="tel:+55…"> que registra "Ligação iniciada pelo sistema" no histórico. */
export function BotaoLigar({ telefone, leadId, autor, onLigou, onRegistrada, className, title = 'Ligar', children }: {
  telefone: string | null | undefined
  leadId:   string
  autor:    string | null
  onLigou?: () => void
  /** Depois de gravar no histórico (para quem mostra o histórico recarregar). */
  onRegistrada?: () => void
  className?: string
  title?:   string
  children: ReactNode
}) {
  const href = telLink(telefone)
  if (!href) return null
  return (
    <a href={href} title={title} className={className}
      onClick={e => { e.stopPropagation(); void registrarLigacao(leadId, autor).then(() => onRegistrada?.()); onLigou?.() }}>
      {children}
    </a>
  )
}

const BTN = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl ring-1 text-xs font-semibold transition-colors disabled:opacity-50'

/** Resultado da ligação, logo abaixo do "Ligar" num toque de ligação. */
export function PosLigacao({ salvando, planoB, onDecisor, onSecretaria, onNaoAtendeu, onCaixaPostal }: {
  salvando:      boolean
  /** Título do segundo template do passo (ex.: áudio de 20 s), mostrado como dica do "Não atendeu". */
  planoB?:       string | null
  onDecisor:     () => void
  onSecretaria:  (nota: string) => void
  onNaoAtendeu:  () => void
  onCaixaPostal: () => void
}) {
  const [secretaria, setSecretaria] = useState(false)
  const [nome, setNome]             = useState('')
  const [horario, setHorario]       = useState('')

  function salvarSecretaria() {
    const partes = [`Falou com a secretária${nome.trim() ? ` ${nome.trim()}` : ''}`]
    if (horario.trim()) partes.push(`melhor horário: ${horario.trim()}`)
    onSecretaria(partes.join(' · '))
  }

  return (
    <div className="rounded-2xl border border-blue-500/25 bg-blue-500/[0.06] p-3 space-y-2.5">
      <p className="text-blue-200 text-[11px] font-semibold">Como foi a ligação?</p>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onDecisor} disabled={salvando}
          className={`${BTN} bg-emerald-500/15 text-emerald-200 ring-emerald-500/30 hover:bg-emerald-500/25`}>
          <UserCheck className="w-3.5 h-3.5" /> Falei com o decisor
        </button>
        <button onClick={() => setSecretaria(v => !v)} disabled={salvando}
          className={`${BTN} ${secretaria ? 'bg-indigo-500/25 ring-indigo-400/50' : 'bg-indigo-500/15 ring-indigo-500/30'} text-indigo-200 hover:bg-indigo-500/25`}>
          <Users className="w-3.5 h-3.5" /> Secretária
        </button>
        <button onClick={onNaoAtendeu} disabled={salvando}
          className={`${BTN} bg-amber-500/15 text-amber-200 ring-amber-500/30 hover:bg-amber-500/25`}>
          <PhoneOff className="w-3.5 h-3.5" /> Não atendeu
        </button>
        <button onClick={onCaixaPostal} disabled={salvando}
          className={`${BTN} bg-white/[0.04] text-slate-300 ring-white/[0.08] hover:bg-white/[0.08]`}>
          <Voicemail className="w-3.5 h-3.5" /> Caixa postal
        </button>
      </div>
      {planoB && (
        <p className="text-amber-200/80 text-[11px]">Se não atender: {planoB}.</p>
      )}
      {secretaria && (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 pt-1">
          <input autoFocus value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome da secretária"
            className="min-w-0 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500/40" />
          <input value={horario} onChange={e => setHorario(e.target.value)} placeholder="Melhor horário (ex.: 14h)"
            onKeyDown={e => { if (e.key === 'Enter') salvarSecretaria() }}
            className="min-w-0 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500/40" />
          <button onClick={salvarSecretaria} disabled={salvando}
            className={`${BTN} bg-indigo-500 hover:bg-indigo-400 text-white ring-indigo-400/40`}>
            <Check className="w-3.5 h-3.5" /> Salvar e concluir
          </button>
        </div>
      )}
    </div>
  )
}
