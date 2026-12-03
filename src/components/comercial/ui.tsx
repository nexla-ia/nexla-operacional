import { Loader2, AlertTriangle, X, Target, Lightbulb, HelpCircle, type LucideIcon } from 'lucide-react'
import type { Guia, GuiaEstado } from './guias'

export const inputCls = `w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-xs
  placeholder-slate-500 focus:outline-none focus:border-indigo-500/40 transition-colors`
export const selectCls = `${inputCls} [&>option]:bg-slate-900 cursor-pointer`
export const rotuloCls = 'block text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1.5'
export const filtroCls = `px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 text-xs
  focus:outline-none focus:border-white/20 [&>option]:bg-slate-900`

export function Carregando() {
  return <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 text-indigo-400 animate-spin" /></div>
}

/** Tela de "rode a migration" — o módulo não quebra se o banco ainda não foi atualizado. */
export function MigrationPendente({ arquivos, onRetry }: { arquivos: string[]; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center h-64 text-center gap-3">
      <div className="w-12 h-12 rounded-2xl bg-amber-500/10 ring-1 ring-amber-500/20 flex items-center justify-center">
        <Target className="w-5 h-5 text-amber-400" />
      </div>
      <p className="text-white font-semibold text-sm">Configuração pendente</p>
      <p className="text-slate-300 text-xs max-w-sm">
        Execute no Supabase SQL Editor, nesta ordem:{' '}
        {arquivos.map((a, i) => (
          <span key={a}><span className="text-amber-400 font-mono">{a}</span>{i < arquivos.length - 1 ? ', ' : ''}</span>
        ))}
      </p>
      <button onClick={onRetry} className="mt-2 px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-sm hover:bg-white/10 transition-colors">
        Tentar novamente
      </button>
    </div>
  )
}

export function ErroBanner({ erro, onClose }: { erro: string; onClose: () => void }) {
  if (!erro) return null
  return (
    <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs">
      <AlertTriangle className="w-4 h-4 shrink-0" />
      <span className="flex-1">{erro}</span>
      <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10"><X className="w-3.5 h-3.5" /></button>
    </div>
  )
}

export function Cabecalho({ Icon, titulo, subtitulo, selo, guia, children }: {
  Icon:      LucideIcon
  titulo:    string
  subtitulo?: string
  /** Selo abaixo do título (ex.: "Configuração · só admin edita"). */
  selo?:     React.ReactNode
  /** Com o guia oculto, aparece um "?" que o reabre. */
  guia?:     GuiaEstado
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-indigo-500/15 ring-1 ring-indigo-500/25 flex items-center justify-center">
          <Icon className="w-4 h-4 text-indigo-400" />
        </div>
        <div className="leading-tight">
          <p className="text-white font-semibold text-sm">{titulo}</p>
          {subtitulo && <p className="text-slate-400 text-[11px]">{subtitulo}</p>}
          {selo && <div className="mt-1">{selo}</div>}
        </div>
        {guia && <BotaoGuia guia={guia} />}
      </div>
      <div className="flex-1" />
      {children}
    </div>
  )
}

export function Numero({ label, valor, cor = 'text-white', rodape, dica }: {
  label: string; valor: string | number; cor?: string; rodape?: string
  /** O que o número conta (tooltip). */
  dica?: string
}) {
  return (
    <div title={dica} className={`px-4 py-3 rounded-2xl bg-white/[0.02] border border-white/[0.07] ${dica ? 'cursor-help' : ''}`}>
      <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-slate-500">{label}</p>
      <p className={`text-xl font-bold tabular-nums mt-1 ${cor}`}>{valor}</p>
      {rodape && <p className="text-slate-500 text-[10px] mt-0.5">{rodape}</p>}
    </div>
  )
}

export function Vazio({ Icon, titulo, texto, children }: { Icon: LucideIcon; titulo: string; texto: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center gap-2">
      <div className="w-12 h-12 rounded-2xl bg-white/[0.03] ring-1 ring-white/[0.06] flex items-center justify-center mb-1">
        <Icon className="w-5 h-5 text-slate-500" />
      </div>
      <p className="text-white font-semibold text-sm">{titulo}</p>
      <p className="text-slate-400 text-xs max-w-sm">{texto}</p>
      {children}
    </div>
  )
}

/** "?" discreto que reabre o guia da tela depois do "Entendi, ocultar". */
export function BotaoGuia({ guia }: { guia: GuiaEstado }) {
  if (guia.visivel) return null
  return (
    <button onClick={guia.mostrar} title="Para que serve esta tela"
      className="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors">
      <HelpCircle className="w-4 h-4" />
    </button>
  )
}

/** Cartão do topo de cada tela do Comercial: para que serve, o que fazer e quando. */
export function GuiaDaTela({ estado, guia, operador, acoes }: {
  estado:    GuiaEstado
  guia:      Guia
  /** Mostra a frase do operador (quando a tela tem uma). */
  operador?: boolean
  acoes?:    { label: string; onClick: () => void; Icon?: LucideIcon }[]
}) {
  if (!estado.visivel) return null
  return (
    <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/5 px-4 py-3.5">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-indigo-500/15 flex items-center justify-center shrink-0">
          <Lightbulb className="w-4 h-4 text-indigo-300" />
        </div>
        <div className="flex-1 min-w-0 space-y-2.5">
          <p className="text-slate-200 text-sm">
            <span className="text-white font-semibold">Para que serve: </span>{guia.paraQue}
          </p>
          {operador && guia.operador && <p className="text-indigo-200 text-xs">{guia.operador}</p>}
          <ol className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
            {guia.passos.map((p, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-300 leading-snug">
                <span className="w-5 h-5 rounded-full bg-indigo-500/20 text-indigo-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="pt-0.5">{p}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <p className="text-slate-400 text-[11px] flex-1 min-w-[200px]"><span className="text-slate-300 font-medium">Quando:</span> {guia.quando}</p>
            {acoes?.slice(0, 2).map(a => (
              <button key={a.label} onClick={a.onClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold transition-colors">
                {a.Icon && <a.Icon className="w-3.5 h-3.5" />}{a.label}
              </button>
            ))}
            {estado.podeOcultar && (
              <button onClick={estado.ocultar}
                className="px-3 py-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] text-[11px] font-medium transition-colors">
                Entendi, ocultar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
