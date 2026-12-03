import { useEffect, useState } from 'react'
import { Sparkles, Check, History, ChevronDown, ChevronRight, Loader2, CalendarRange } from 'lucide-react'
import type { CrmBriefing } from '../../lib/types'
import { fmtDataBR, hojeISO } from '../crm/constants'
import Modal from '../crm/Modal'
import { diaSemana } from './dados'
import { segundaDaSemana } from './metas'
import { briefingsRecentes, marcarLido } from './gestor'
import Markdown from './Markdown'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * Painel › "Briefing do dia" do gestor IA, com o botão "Li" e o histórico.
 * Só é montado para quem está em gestor_ia_usuarios. O semanal fica em destaque na segunda.
 */
export default function BriefingCard() {
  const hoje = hojeISO()
  const segunda = segundaDaSemana(hoje)
  const [lista, setLista]       = useState<CrmBriefing[] | null>(null)
  const [historico, setHistorico] = useState(false)

  useEffect(() => {
    let vivo = true
    briefingsRecentes(60).then(b => { if (vivo) setLista(b) })
    return () => { vivo = false }
  }, [])

  function aoLer(id: string, lidoEm: string) {
    setLista(cur => cur?.map(b => (b.id === id ? { ...b, lido_em: lidoEm } : b)) ?? cur)
  }

  if (!lista) {
    return <div className="h-16 rounded-2xl border border-violet-500/20 bg-violet-500/[0.04] flex items-center justify-center"><Loader2 className="w-4 h-4 text-violet-300 animate-spin" /></div>
  }

  const diario  = lista.find(b => b.tipo === 'diario' && b.dia === hoje) ?? null
  const semanal = lista.find(b => b.tipo === 'semanal' && b.dia >= segunda && b.dia <= hoje) ?? null
  const ehSegunda = hoje === segunda

  return (
    <div className="space-y-2">
      {semanal && ehSegunda && <CartaoBriefing b={semanal} destaque onLido={aoLer} />}

      {diario ? (
        <CartaoBriefing b={diario} onLido={aoLer} />
      ) : (
        <div className="flex items-center gap-3 px-4 py-3 rounded-2xl border border-violet-500/20 bg-violet-500/[0.04]">
          <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
          <p className="text-slate-300 text-xs flex-1">
            O briefing de hoje ainda não foi publicado. O gestor IA publica nos dias úteis por volta das 7h.
          </p>
        </div>
      )}

      {semanal && !ehSegunda && <CartaoBriefing b={semanal} recolhido onLido={aoLer} />}

      <div className="flex justify-end">
        <button onClick={() => setHistorico(true)}
          className="inline-flex items-center gap-1.5 text-[11px] text-violet-300 hover:text-violet-200">
          <History className="w-3.5 h-3.5" /> Briefings anteriores
        </button>
      </div>

      {historico && (
        <Modal titulo="Briefings anteriores" subtitulo="O que o gestor IA publicou, do mais novo para o mais antigo"
          Icon={History} largura="max-w-3xl" onClose={() => setHistorico(false)}>
          {lista.length === 0 ? (
            <p className="text-slate-400 text-sm">Nenhum briefing publicado ainda.</p>
          ) : (
            <div className="space-y-2">
              {lista.map(b => <CartaoBriefing key={b.id} b={b} recolhido mostrarDia onLido={aoLer} />)}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

function CartaoBriefing({ b, destaque, recolhido, mostrarDia, onLido }: {
  b: CrmBriefing
  destaque?: boolean
  recolhido?: boolean
  mostrarDia?: boolean
  onLido: (id: string, lidoEm: string) => void
}) {
  // Já lido = começa recolhido (o título continua visível)
  const [aberto, setAberto] = useState(!recolhido && !b.lido_em)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const semanal = b.tipo === 'semanal'

  async function li() {
    setSalvando(true)
    const r = await marcarLido(b.id)
    setSalvando(false)
    if (r.erro || !r.lidoEm) { setErro(r.erro ?? 'Não foi possível marcar como lido.'); return }
    onLido(b.id, r.lidoEm)
    setAberto(false)
  }

  return (
    <div className={`rounded-2xl border ${destaque
      ? 'border-violet-400/40 bg-violet-500/[0.09] shadow-lg shadow-violet-500/10'
      : 'border-violet-500/20 bg-violet-500/[0.04]'}`}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button onClick={() => setAberto(a => !a)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
          <div className="w-8 h-8 rounded-xl bg-violet-500/15 flex items-center justify-center shrink-0">
            {semanal ? <CalendarRange className="w-4 h-4 text-violet-300" /> : <Sparkles className="w-4 h-4 text-violet-300" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-violet-300/80">
              {semanal ? 'Revisão da semana' : 'Briefing do dia'}
              {mostrarDia && <span className="text-slate-500"> · {diaSemana(b.dia)} {fmtDataBR(b.dia)}</span>}
            </p>
            <p className="text-white text-sm font-semibold truncate">{b.titulo}</p>
          </div>
          {aberto ? <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />}
        </button>
        {b.lido_em ? (
          <span className="inline-flex items-center gap-1 text-emerald-300/80 text-[11px] shrink-0" title={`Lido em ${fmtDataBR(b.lido_em)} ${hora(b.lido_em)}`}>
            <Check className="w-3.5 h-3.5" /> Lido às {hora(b.lido_em)}
          </span>
        ) : (
          <button onClick={li} disabled={salvando}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-60 text-white text-[11px] font-semibold shrink-0">
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Li
          </button>
        )}
      </div>
      {erro && <p className="px-4 pb-2 text-red-300 text-[11px]">{erro}</p>}
      {aberto && (
        <div className="px-4 pb-4 pl-[60px]">
          <Markdown texto={b.conteudo} />
          <p className="text-slate-600 text-[10px] mt-3">{b.autor} · publicado em {fmtDataBR(b.updated_at)} {hora(b.updated_at)}</p>
        </div>
      )}
    </div>
  )
}
