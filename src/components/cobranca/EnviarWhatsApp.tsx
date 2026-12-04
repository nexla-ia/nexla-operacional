// Modal "Enviar pelo WhatsApp": um envio por clique, com o texto à vista
// para revisar. Sem envio em massa.

import { useState } from 'react'
import { X, Loader2, Send, RefreshCw, AlertTriangle, MessageCircle } from 'lucide-react'
import { enviarCobranca, NOME_INSTANCIA, rotuloCobrado, type WhatsappEnvio } from './envio'
import { VARIACOES } from './mensagens'

export default function EnviarWhatsApp({ titulo, subtitulo, telefoneInicial, refId, mes, varianteInicial, gerarTexto, onEnviado, onClose }: {
  titulo:          string
  subtitulo:       string
  telefoneInicial: string
  refId:           string
  mes:             string
  varianteInicial: number
  gerarTexto:      (variante: number) => string
  onEnviado:       (envio: WhatsappEnvio | null) => void
  onClose:         () => void
}) {
  const [telefone, setTelefone] = useState(telefoneInicial)
  const [variante, setVariante] = useState(varianteInicial)
  const [texto, setTexto]       = useState(() => gerarTexto(varianteInicial))
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro]         = useState('')
  const [recente, setRecente]   = useState<string | null>(null)

  const digitos = telefone.replace(/\D/g, '')
  const telOk = digitos.length >= 10 && digitos.length <= 13

  function outraVersao() {
    const v = (variante + 1) % VARIACOES
    setVariante(v)
    setTexto(gerarTexto(v))
    setErro('')
  }

  async function enviar(forcar = false) {
    if (enviando || !telOk || !texto.trim()) return
    setEnviando(true); setErro(''); setRecente(null)
    const r = await enviarCobranca({ telefone: digitos, texto: texto.trim(), ref_id: refId, mes, variante, forcar })
    setEnviando(false)
    if (r.ok) { onEnviado(r.envio ?? null); return }
    if (r.recente) { setRecente(r.recente); return }
    setErro(r.erro ?? 'Erro ao enviar.')
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="fixed inset-0 bg-black/80 backdrop-blur-md" onClick={() => !enviando && onClose()} />
      <div className="relative my-auto w-full max-w-lg bg-[#0a0c11] border border-white/[0.07] rounded-2xl shadow-2xl overflow-hidden animate-fade-in-up">
        <div className="flex items-start justify-between gap-3 px-6 sm:px-7 py-5 border-b border-white/[0.05]">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.25em] text-emerald-300/80">
              WhatsApp · {NOME_INSTANCIA}
            </p>
            <h2 className="font-display text-2xl text-white tracking-tight mt-1 truncate"
                style={{ fontVariationSettings: '"opsz" 96, "SOFT" 30' }}>
              {titulo}
            </h2>
            <p className="text-slate-300/70 text-xs mt-1 truncate">{subtitulo}</p>
          </div>
          <button onClick={onClose} disabled={enviando} className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-white/[0.05] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 sm:px-7 py-6 space-y-4">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-300 mb-2">Telefone</p>
            <input value={telefone} onChange={e => { setTelefone(e.target.value); setRecente(null) }} inputMode="tel"
              placeholder="(69) 99999-1234"
              className="w-full px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-sm placeholder-slate-500 focus:outline-none focus:border-white/20 transition-colors" />
            {!telOk && <p className="text-amber-300 text-[11px] mt-1.5">Informe DDD + número.</p>}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-slate-300">
                Mensagem · versão {variante + 1} de {VARIACOES}
              </p>
              <button type="button" onClick={outraVersao} disabled={enviando}
                className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-300/80 hover:text-white">
                <RefreshCw className="w-3 h-3" /> outra versão
              </button>
            </div>
            <textarea value={texto} onChange={e => setTexto(e.target.value)} rows={11}
              className="w-full px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.07] text-white text-[13px] leading-relaxed focus:outline-none focus:border-white/20 transition-colors resize-y" />
          </div>

          {recente && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 space-y-2">
              <p className="text-amber-200 text-xs flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />
                Esta cobrança já foi enviada ({rotuloCobrado(recente).replace('cobrado ', '')}). Mandar de novo em menos de 12 h pode incomodar o cliente.
              </p>
              <button onClick={() => enviar(true)} disabled={enviando}
                className="text-[11px] font-mono uppercase tracking-wider text-amber-200 underline underline-offset-2 hover:text-white">
                enviar mesmo assim
              </button>
            </div>
          )}
          {erro && (
            <p className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 text-rose-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" /> {erro}
            </p>
          )}

          <p className="text-slate-300/60 text-[11px] leading-relaxed flex items-start gap-1.5">
            <MessageCircle className="w-3 h-3 shrink-0 mt-0.5" />
            Sai pelo número {NOME_INSTANCIA}, só para este cliente. Revise o texto antes de enviar.
          </p>

          <div className="flex gap-3 pt-1">
            <button onClick={() => enviar(false)} disabled={enviando || !telOk || !texto.trim() || !!recente}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-full text-sm font-semibold bg-emerald-500 text-white hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
              {enviando ? <><Loader2 className="w-4 h-4 animate-spin" /> Enviando</> : <><Send className="w-4 h-4" /> Enviar</>}
            </button>
            <button type="button" onClick={onClose} disabled={enviando}
              className="px-5 py-3 rounded-full text-slate-300 text-sm font-medium bg-transparent border border-white/[0.08] hover:border-white/20 transition-colors">
              Cancelar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
