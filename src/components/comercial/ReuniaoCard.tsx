import { useState } from 'react'
import {
  CalendarClock, Check, UserX, CalendarSync, Ban, Loader2, MessageCircle, MapPin, Video, Phone,
} from 'lucide-react'
import type { CrmLead, CrmReuniao, CrmReuniaoFormato } from '../../lib/types'
import { addDias, fmtDataBR, hojeISO } from '../crm/constants'
import { waLinkTexto } from './templates'
import type { ContextoResultado, Mudancas, Responsavel } from './fluxo'
import {
  FORMATOS, STATUS_REUNIAO, partesDataHora, realizarReuniao, noShowReuniao, remarcarReuniao,
  cancelarReuniao, confirmarReuniao,
} from './reunioes'
import { DIAS_SEMANA } from './constants'
import { inputCls, selectCls } from './ui'

const ICONE_FORMATO: Record<CrmReuniaoFormato, typeof MapPin> = { presencial: MapPin, video: Video, telefone: Phone }

interface Props {
  reuniao: CrmReuniao
  lead:    CrmLead | null
  ctx:     ContextoResultado & { responsavel: Responsavel }
  /** Texto da confirmação já com as variáveis (dia, hora). */
  mensagemConfirmacao: (dia: string, hora: string) => string
  onMudancas: (m: Mudancas) => void
  mostrarLead?: boolean
  onAbrirLead?: () => void
}

/** Reunião com as confirmações (D-1 e 2h) e os botões Realizada / No-show / Remarcar / Cancelar. */
export default function ReuniaoCard({ reuniao, lead, ctx, mensagemConfirmacao, onMudancas, mostrarLead, onAbrirLead }: Props) {
  const { data, hora } = partesDataHora(reuniao.data_hora)
  const [modo, setModo]         = useState<null | 'realizar' | 'remarcar'>(null)
  const [texto, setTexto]       = useState('')
  const [novaData, setNovaData] = useState(addDias(hojeISO(), 1))
  const [novaHora, setNovaHora] = useState(hora)
  const [formato, setFormato]   = useState<CrmReuniaoFormato>(reuniao.formato)
  const [salvando, setSalvando] = useState(false)

  const st = STATUS_REUNIAO[reuniao.status]
  const Icone = ICONE_FORMATO[reuniao.formato] ?? CalendarClock
  const agendada = reuniao.status === 'agendada'
  const dow = DIAS_SEMANA[new Date(`${data}T00:00:00`).getDay()]
  const ehHoje = data === hojeISO()

  async function rodar(fn: () => Promise<Mudancas>) {
    if (!lead) return
    setSalvando(true)
    const m = await fn()
    setSalvando(false)
    setModo(null)
    onMudancas(m)
  }

  const msg = () => mensagemConfirmacao(fmtDataBR(data), hora)

  return (
    <div className={`rounded-xl border px-3 py-2.5 space-y-2 ${agendada ? 'bg-white/[0.02] border-white/[0.08]' : 'bg-white/[0.01] border-white/[0.05]'}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <Icone className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
        <span className={`text-xs font-semibold tabular-nums ${ehHoje && agendada ? 'text-amber-300' : 'text-white'}`}>
          {ehHoje ? 'Hoje' : `${dow} ${fmtDataBR(data)}`} · {hora}
        </span>
        {mostrarLead && lead && (
          <button onClick={onAbrirLead} disabled={!onAbrirLead}
            className="text-slate-200 text-xs truncate max-w-[220px] hover:text-white disabled:cursor-default">
            {lead.nome}{lead.empresa ? <span className="text-slate-500"> · {lead.empresa}</span> : null}
          </button>
        )}
        <span className="flex-1" />
        <span className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${st.chip}`}>{st.label}</span>
      </div>

      {agendada && (
        <div className="flex items-center gap-3 flex-wrap text-[11px]">
          {(['d1', '2h'] as const).map(q => {
            const marcado = q === 'd1' ? reuniao.confirmada_d1 : reuniao.confirmada_2h
            return (
              <label key={q} className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input type="checkbox" checked={marcado} disabled={salvando}
                  onChange={e => rodar(() => confirmarReuniao(reuniao, q, e.target.checked))}
                  className="w-3.5 h-3.5 accent-emerald-500" />
                Confirmada {q === 'd1' ? 'na véspera' : '2h antes'}
              </label>
            )
          })}
          {lead?.telefone && (
            <a href={waLinkTexto(lead.telefone, msg())} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200">
              <MessageCircle className="w-3 h-3" /> Mandar confirmação
            </a>
          )}
        </div>
      )}

      {reuniao.resultado && <p className="text-slate-400 text-[11px] whitespace-pre-line">{reuniao.resultado}</p>}

      {modo === 'realizar' && (
        <div className="space-y-2">
          <textarea autoFocus rows={2} value={texto} onChange={e => setTexto(e.target.value)}
            placeholder="Como foi? Próximos passos (ex.: mandar proposta do plano Profissional até sexta)"
            className={`${inputCls} resize-none`} />
          <Acoes salvando={salvando} onCancelar={() => setModo(null)} rotulo="Salvar como realizada"
            onConfirmar={() => rodar(() => realizarReuniao(reuniao, lead!, ctx, texto))} />
        </div>
      )}

      {modo === 'remarcar' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input type="date" className={inputCls} value={novaData} min={hojeISO()} onChange={e => setNovaData(e.target.value)} />
            <input type="time" className={inputCls} value={novaHora} onChange={e => setNovaHora(e.target.value)} />
            <select className={`${selectCls} col-span-2 sm:col-span-1`} value={formato} onChange={e => setFormato(e.target.value as CrmReuniaoFormato)}>
              {FORMATOS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </div>
          <Acoes salvando={salvando} onCancelar={() => setModo(null)} rotulo="Remarcar"
            onConfirmar={() => rodar(() => remarcarReuniao(reuniao, lead!, ctx, {
              data: novaData, hora: novaHora, formato,
              mensagemConfirmacao: mensagemConfirmacao(fmtDataBR(novaData), novaHora),
            }))} />
        </div>
      )}

      {!modo && lead && (agendada || reuniao.status === 'no_show') && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {agendada && (
            <>
              <Botao Icon={Check} cor="emerald" onClick={() => setModo('realizar')}>Realizada</Botao>
              <Botao Icon={UserX} cor="red" disabled={salvando}
                onClick={() => rodar(() => noShowReuniao(reuniao, lead, ctx))}>No-show</Botao>
            </>
          )}
          <Botao Icon={CalendarSync} cor="indigo" onClick={() => setModo('remarcar')}>
            {reuniao.status === 'no_show' ? 'Reagendar' : 'Remarcar'}
          </Botao>
          {agendada && (
            <Botao Icon={Ban} cor="slate" disabled={salvando}
              onClick={() => { if (confirm('Cancelar esta reunião?')) rodar(() => cancelarReuniao(reuniao, lead, ctx)) }}>
              Cancelar
            </Botao>
          )}
          {salvando && <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />}
        </div>
      )}
    </div>
  )
}

const CORES = {
  emerald: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20 hover:bg-emerald-500/20',
  red:     'text-red-300 bg-red-500/10 border-red-500/20 hover:bg-red-500/20',
  indigo:  'text-indigo-300 bg-indigo-500/10 border-indigo-500/20 hover:bg-indigo-500/20',
  slate:   'text-slate-300 bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.08]',
}

function Botao({ Icon, cor, onClick, disabled, children }: {
  Icon: typeof Check; cor: keyof typeof CORES; onClick: () => void; disabled?: boolean; children: React.ReactNode
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors disabled:opacity-50 ${CORES[cor]}`}>
      <Icon className="w-3 h-3" />{children}
    </button>
  )
}

function Acoes({ salvando, onCancelar, onConfirmar, rotulo }: {
  salvando: boolean; onCancelar: () => void; onConfirmar: () => void; rotulo: string
}) {
  return (
    <div className="flex gap-2 justify-end">
      <button onClick={onCancelar} className="px-3 py-1.5 rounded-lg text-slate-400 text-[11px] hover:text-white">Voltar</button>
      <button onClick={onConfirmar} disabled={salvando}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-[11px] font-semibold">
        {salvando && <Loader2 className="w-3 h-3 animate-spin" />}{rotulo}
      </button>
    </div>
  )
}
