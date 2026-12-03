import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Search, Loader2, Save, MessageCircle, Star, Globe, MapPin, History, UserPlus, Layers, Trash2,
  CheckCircle2, XCircle, HelpCircle, AlertTriangle, ExternalLink, RefreshCw,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmBusca, CrmBuscaResultado, CrmCadence, CrmCadenceStep, CrmClasse, CrmLote, CrmProfile, CrmSegment,
} from '../../lib/types'
import { fmtDataHoraBR } from '../crm/constants'
import { normalizarTexto } from '../crm/planilha'
import { carregarEu, comercialDisponivel, type Eu } from './dados'
import { CLASSES } from './constants'
import {
  CHAMADAS_POR_TERMO, MAX_TERMOS, adicionarABase, buscadorDisponivel, buscar, descartar, historico,
  linhasDeBusca, mudarClasse, ordenarResultados, resultadosDaBusca, usoHoje,
} from './buscadorApi'
import NovoLoteModal from './NovoLoteModal'
import { DICAS, GUIAS, useGuia } from './guias'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Numero, Vazio, GuiaDaTela, inputCls, selectCls, rotuloCls, filtroCls } from './ui'

type Aba = 'busca' | 'historico'

const fmtTelefone = (d: string | null) => {
  if (!d) return '—'
  if (d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`
  if (d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`
  return d
}

const TIPO_TEL: Record<string, { label: string; cls: string }> = {
  celular: { label: 'celular', cls: 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/20' },
  fixo:    { label: 'fixo',    cls: 'bg-amber-500/10 text-amber-300 ring-amber-500/20' },
  outro:   { label: '0800',    cls: 'bg-red-500/10 text-red-300 ring-red-500/20' },
}

/** Comercial › Buscador: busca empresas no Google, confere WhatsApp e traz para a base sem duplicar. */
export default function Buscador({ role, onAbrirLead }: {
  role: 'admin' | 'operator'
  /** Abre o lead no Pipeline (selo "No CRM"). */
  onAbrirLead?: (leadId: string) => void
}) {
  const isAdmin = role === 'admin'
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState(false)
  const [erro, setErro]           = useState('')
  const [info, setInfo]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [cadences, setCadences]   = useState<CrmCadence[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])
  const [lotes, setLotes]         = useState<CrmLote[]>([])
  const [uso, setUso]             = useState<{ limite: number; usado: number } | null>(null)

  // Formulário
  const [segmentoId, setSegmentoId] = useState('')
  const [cidade, setCidade]       = useState('Vilhena')
  const [uf, setUf]               = useState('RO')
  const [termosTexto, setTermosTexto] = useState('')
  const [minA, setMinA]           = useState('50')
  const [buscando, setBuscando]   = useState(false)
  const [salvandoTermos, setSalvandoTermos] = useState(false)

  // Resultados
  const [aba, setAba]             = useState<Aba>('busca')
  const [busca, setBusca]         = useState<CrmBusca | null>(null)
  const [resultados, setResultados] = useState<CrmBuscaResultado[]>([])
  const [lista, setLista]         = useState<CrmBusca[]>([])
  const [soWhats, setSoWhats]     = useState(false)
  const [filtroClasse, setFiltroClasse] = useState<'todas' | CrmClasse>('todas')
  const [filtroArea, setFiltroArea] = useState('todas')
  const [esconderNoCrm, setEsconderNoCrm] = useState(true)
  const [texto, setTexto]         = useState('')
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [respId, setRespId]       = useState('')
  const [agindo, setAgindo]       = useState(false)
  const [novoLote, setNovoLote]   = useState<{ segmentoId: string | null; cidade: string; leadIds: string[] } | null>(null)

  const atualizarUso = useCallback(async () => setUso(await usoHoje()), [])

  const carregar = useCallback(async () => {
    setLoading(true)
    const [ok, okCom] = await Promise.all([buscadorDisponivel(), comercialDisponivel()])
    if (!ok || !okCom.segmentos || !okCom.lotes) { setPendente(true); setLoading(false); return }
    setPendente(false)
    const [eu, sg, cd, st, lt, hist] = await Promise.all([
      carregarEu(),
      supabase.from('crm_segments').select('*').order('nome'),
      supabase.from('crm_cadences').select('*').order('created_at'),
      supabase.from('crm_cadence_steps').select('*').order('posicao'),
      supabase.from('crm_lotes').select('*'),
      historico(),
    ])
    const segs = (sg.data ?? []) as CrmSegment[]
    setMe(eu.me)
    setProfiles(eu.profiles)
    setRespId(cur => cur || eu.me?.id || '')
    setSegmentos(segs)
    setCadences((cd.data ?? []) as CrmCadence[])
    setPassos((st.data ?? []) as CrmCadenceStep[])
    setLotes((lt.data ?? []) as CrmLote[])
    setLista(hist)
    setSegmentoId(cur => {
      if (cur) return cur
      const primeiro = segs.find(s => s.ativo) ?? segs[0]
      if (primeiro) setTermosTexto((primeiro.termos_busca ?? []).join('\n'))
      return primeiro?.id ?? ''
    })
    await atualizarUso()
    setLoading(false)
  }, [atualizarUso])

  useEffect(() => { carregar() }, [carregar])

  const segmento = segmentos.find(s => s.id === segmentoId) ?? null
  const linhas = linhasDeBusca(termosTexto)
  const chamadasMax = linhas.length * CHAMADAS_POR_TERMO
  const estoura = !!uso && uso.usado + chamadasMax > uso.limite

  function trocarSegmento(id: string) {
    setSegmentoId(id)
    const s = segmentos.find(x => x.id === id)
    setTermosTexto((s?.termos_busca ?? []).join('\n'))
  }

  async function salvarComoPadrao() {
    if (!segmento) return
    setSalvandoTermos(true)
    const { error } = await supabase.from('crm_segments').update({ termos_busca: linhas }).eq('id', segmento.id)
    setSalvandoTermos(false)
    if (error) { setErro('Erro ao salvar as buscas do segmento: ' + error.message); return }
    setSegmentos(cur => cur.map(s => (s.id === segmento.id ? { ...s, termos_busca: linhas } : s)))
    setInfo(`Buscas salvas como padrão de ${segmento.nome}.`)
  }

  async function abrirBusca(id: string) {
    const [{ data: b }, r] = await Promise.all([
      supabase.from('crm_buscas').select('*').eq('id', id).single(),
      resultadosDaBusca(id),
    ])
    if (r.erro) setErro('Erro ao carregar os resultados: ' + r.erro)
    setBusca((b ?? null) as CrmBusca | null)
    setResultados(r.data)
    setSelecionados(new Set())
    setAba('busca')
  }

  async function executar() {
    setErro(''); setInfo('')
    if (!cidade.trim() || !uf.trim()) { setErro('Informe a cidade e a UF.'); return }
    if (linhas.length === 0) { setErro('Informe pelo menos uma busca.'); return }
    if (linhas.length > MAX_TERMOS) { setErro(`No máximo ${MAX_TERMOS} buscas por vez.`); return }
    setBuscando(true)
    const r = await buscar({
      segmento_id: segmentoId || null, cidade: cidade.trim(), uf: uf.trim().toUpperCase(),
      termos: linhas, min_avaliacoes_a: Number(minA) || 0,
    })
    setBuscando(false)
    await atualizarUso()
    setLista(await historico())
    if (r.erro || !r.data) { setErro(r.erro ?? 'A busca não retornou nada.'); return }
    await abrirBusca(r.data.busca_id)
    setInfo(`${r.data.encontrados} encontrados · ${r.data.novos} novos · ${r.data.com_whatsapp} com WhatsApp · ${r.data.chamadas_google} chamadas ao Google.`)
  }

  // ── Filtros e seleção ───────────────────────────────────────────────────────

  const areas = useMemo(() => [...new Set(resultados.map(r => r.area_atuacao).filter(Boolean) as string[])].sort(), [resultados])

  const visiveis = useMemo(() => {
    const q = normalizarTexto(texto)
    return ordenarResultados(resultados.filter(r => {
      if (r.status === 'descartado') return false
      if (esconderNoCrm && r.status === 'ja_no_crm') return false
      if (soWhats && r.whatsapp !== true) return false
      if (filtroClasse !== 'todas' && r.classe !== filtroClasse) return false
      if (filtroArea !== 'todas' && r.area_atuacao !== filtroArea) return false
      if (q && !normalizarTexto(`${r.nome} ${r.endereco ?? ''}`).includes(q)) return false
      return true
    }))
  }, [resultados, texto, esconderNoCrm, soWhats, filtroClasse, filtroArea])

  const selecionavel = (r: CrmBuscaResultado) => r.status === 'novo' || r.status === 'adicionado'
  const marcados = visiveis.filter(r => selecionados.has(r.id))
  const todosMarcados = visiveis.filter(selecionavel).length > 0 && visiveis.filter(selecionavel).every(r => selecionados.has(r.id))

  function alternar(id: string) {
    setSelecionados(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }
  function marcarTodos(on: boolean) {
    setSelecionados(on ? new Set(visiveis.filter(selecionavel).map(r => r.id)) : new Set())
  }

  async function trocarClasse(r: CrmBuscaResultado, classe: CrmClasse) {
    setResultados(cur => cur.map(x => (x.id === r.id ? { ...x, classe } : x)))
    const e = await mudarClasse([r.id], classe)
    if (e) setErro('Erro ao mudar a classe: ' + e)
  }

  async function recarregarResultados() {
    if (!busca) return
    const r = await resultadosDaBusca(busca.id)
    setResultados(r.data)
  }

  async function acaoAdicionar(criarLote: boolean) {
    const ids = marcados.map(r => r.id)
    if (ids.length === 0) return
    setAgindo(true); setErro(''); setInfo('')
    const r = await adicionarABase(ids, respId || null)
    setAgindo(false)
    if (r.erro) { setErro('Erro ao adicionar: ' + r.erro); return }
    await recarregarResultados()
    setSelecionados(new Set())
    setInfo(`${r.criados} lead(s) criado(s)${r.existentes ? ` · ${r.existentes} já estavam no CRM` : ''}.`)
    if (criarLote) setNovoLote({ segmentoId: busca?.segmento_id ?? segmentoId ?? null, cidade: busca?.cidade ?? cidade, leadIds: r.leadIds })
  }

  async function acaoDescartar() {
    const ids = marcados.filter(r => r.status === 'novo').map(r => r.id)
    if (ids.length === 0) { setErro('Só dá para descartar resultados novos.'); return }
    const motivo = prompt(`Descartar ${ids.length} lugar(es)? Eles não voltam nas próximas buscas.\n\nMotivo (opcional):`, '')
    if (motivo === null) return
    setAgindo(true)
    const e = await descartar(ids, motivo)
    setAgindo(false)
    if (e) { setErro('Erro ao descartar: ' + e); return }
    setResultados(cur => cur.map(x => (ids.includes(x.id) ? { ...x, status: 'descartado' } : x)))
    setSelecionados(new Set())
    setInfo(`${ids.length} descartado(s).`)
  }

  // Sem nenhuma busca feita ainda, o guia aparece sempre
  const guia = useGuia('com-buscador', !loading && !pendente && lista.length === 0 && !busca)

  if (loading) return <Carregando />
  if (pendente) return <MigrationPendente arquivos={['049_comercial_buscador_leads.sql']} onRetry={carregar} />

  const nomeDe = (id: string | null) => profiles.find(p => p.id === id)?.full_name?.trim() || '—'
  const segNome = (id: string | null) => segmentos.find(s => s.id === id)?.nome ?? '—'
  const naoDescartados = resultados.filter(r => r.status !== 'descartado')

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto pb-6">
      <ErroBanner erro={erro} onClose={() => setErro('')} />
      {info && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" /><span className="flex-1">{info}</span>
          <button onClick={() => setInfo('')} className="text-emerald-300/70 hover:text-white">ok</button>
        </div>
      )}

      <Cabecalho Icon={Search} titulo="Buscador de leads"
        subtitulo="Empresas do Google com WhatsApp conferido, sem duplicar o que já está no CRM" guia={guia}>
        <div className="flex gap-1 p-1 rounded-xl bg-white/[0.02] border border-white/[0.06]">
          {([['busca', 'Busca', Search], ['historico', 'Buscas anteriores', History]] as const).map(([id, label, Icon]) => (
            <button key={id} onClick={() => setAba(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                aba === id ? 'bg-indigo-500/20 text-indigo-200' : 'text-slate-400 hover:text-white'}`}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
      </Cabecalho>

      <GuiaDaTela estado={guia} guia={GUIAS['com-buscador']} />

      {aba === 'busca' && (
        <>
          {/* ── Formulário ── */}
          <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/[0.07] space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="col-span-2">
                <label className={rotuloCls}>Segmento</label>
                <select className={selectCls} value={segmentoId} onChange={e => trocarSegmento(e.target.value)}>
                  <option value="">Sem segmento</option>
                  {segmentos.filter(s => s.ativo || s.id === segmentoId).map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
              </div>
              <div>
                <label className={rotuloCls}>Cidade</label>
                <input className={inputCls} value={cidade} onChange={e => setCidade(e.target.value)} />
              </div>
              <div>
                <label className={rotuloCls}>UF</label>
                <input className={inputCls} value={uf} maxLength={2} onChange={e => setUf(e.target.value.toUpperCase())} />
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <label className={rotuloCls + ' !mb-0'}>Buscas · uma por linha, "termo | área"</label>
                <span className="flex-1" />
                {isAdmin && segmento && (
                  <button onClick={salvarComoPadrao} disabled={salvandoTermos}
                    className="inline-flex items-center gap-1.5 text-[11px] text-indigo-300 hover:text-indigo-200 disabled:opacity-50">
                    {salvandoTermos ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                    Salvar como padrão do segmento
                  </button>
                )}
              </div>
              <textarea rows={6} value={termosTexto} onChange={e => setTermosTexto(e.target.value)}
                placeholder={'escritório de advocacia\nadvogado trabalhista | Trabalhista'}
                className={`${inputCls} font-mono resize-y`} />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300">
                Classe A a partir de
                <input className={`${inputCls} !w-20 text-center`} inputMode="numeric" value={minA}
                  onChange={e => setMinA(e.target.value.replace(/\D/g, ''))} />
                avaliações
              </label>
              <span className="flex-1" />
              <span className={`text-[11px] ${estoura ? 'text-red-300' : 'text-slate-400'}`}>
                Até {chamadasMax} chamadas ao Google
                {uso && <> · já usadas hoje: {uso.usado} de {uso.limite}</>}
              </span>
              <button onClick={executar} disabled={buscando || linhas.length === 0 || estoura}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-xs font-semibold transition-colors shadow-lg shadow-indigo-500/20">
                {buscando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar
              </button>
            </div>
            {estoura && (
              <p className="text-red-300 text-[11px]">
                Esta busca passaria do limite diário. Tire algumas buscas, tente amanhã{isAdmin ? ' ou aumente o limite em Configurações' : ''}.
              </p>
            )}
          </div>

          {buscando && (
            <div className="flex flex-col items-center gap-3 py-12 rounded-2xl border border-indigo-500/20 bg-indigo-500/[0.04]">
              <Loader2 className="w-7 h-7 text-indigo-400 animate-spin" />
              <p className="text-white text-sm font-semibold">Buscando no Google e conferindo WhatsApp…</p>
              <p className="text-slate-400 text-xs">Pode levar 1–2 minutos. Não feche esta tela.</p>
            </div>
          )}

          {/* ── Resultados ── */}
          {!buscando && busca && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span>
                  Busca de {fmtDataHoraBR(busca.iniciado_em)} · {segNome(busca.segmento_id)} · {busca.cidade}/{busca.uf}
                </span>
                {busca.status === 'erro' && <span className="text-red-300">· erro: {busca.erro}</span>}
                <button onClick={recarregarResultados} title="Atualizar" className="p-1 rounded hover:text-white"><RefreshCw className="w-3 h-3" /></button>
              </div>
              {busca.avisos?.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-500/[0.06] border border-amber-500/20 text-amber-200/90 text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{busca.avisos.join(' · ')}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <Numero label="Encontrados" valor={naoDescartados.length} dica={DICAS.encontrados} />
                <Numero label="Já no CRM" valor={naoDescartados.filter(r => r.status === 'ja_no_crm').length} cor="text-slate-300" dica={DICAS.jaNoCrm} />
                <Numero label="Novos" valor={naoDescartados.filter(r => r.status === 'novo').length} cor="text-indigo-200" dica={DICAS.novos}
                  rodape={`${naoDescartados.filter(r => r.status === 'adicionado').length} já adicionados`} />
                <Numero label="Com WhatsApp" valor={naoDescartados.filter(r => r.whatsapp === true).length} cor="text-emerald-300" dica={DICAS.comWhatsapp} />
                <Numero label="Classe A" valor={naoDescartados.filter(r => r.classe === 'A').length} cor="text-amber-300" dica={DICAS.classeA} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Buscar por nome"
                    className={`${filtroCls} pl-8 w-48`} />
                </div>
                <select value={filtroClasse} onChange={e => setFiltroClasse(e.target.value as typeof filtroClasse)} className={filtroCls}>
                  <option value="todas">Todas as classes</option>
                  {CLASSES.map(c => <option key={c} value={c}>Classe {c}</option>)}
                </select>
                <select value={filtroArea} onChange={e => setFiltroArea(e.target.value)} className={filtroCls}>
                  <option value="todas">Todas as áreas</option>
                  {areas.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
                <Toggle on={soWhats} onChange={setSoWhats}>Só com WhatsApp</Toggle>
                <Toggle on={esconderNoCrm} onChange={setEsconderNoCrm}>Esconder "já no CRM"</Toggle>
              </div>

              {/* Barra de ações */}
              {marcados.length > 0 && (
                <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 px-4 py-3 rounded-2xl bg-slate-900/95 border border-indigo-500/30 shadow-lg shadow-black/40">
                  <span className="text-white text-xs font-semibold">{marcados.length} selecionado(s)</span>
                  <span className="flex-1" />
                  <select value={respId} onChange={e => setRespId(e.target.value)} className={filtroCls} title="Responsável pelos leads">
                    {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
                  </select>
                  <BotaoAcao Icon={UserPlus} onClick={() => acaoAdicionar(false)} disabled={agindo} cor="indigo">Adicionar à base</BotaoAcao>
                  <BotaoAcao Icon={Layers} onClick={() => acaoAdicionar(true)} disabled={agindo} cor="emerald">Criar lote com selecionados</BotaoAcao>
                  <BotaoAcao Icon={Trash2} onClick={acaoDescartar} disabled={agindo} cor="red">Descartar</BotaoAcao>
                  {agindo && <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />}
                </div>
              )}

              {visiveis.length === 0 ? (
                <Vazio Icon={Search} titulo="Nada com esses filtros" texto="Mude os filtros ou mostre os que já estão no CRM." />
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
                  <table className="w-full text-xs">
                    <thead className="bg-white/[0.02]">
                      <tr className="text-slate-500 text-[10px] font-mono uppercase tracking-[0.1em]">
                        <th className="py-2.5 px-3 w-8">
                          <input type="checkbox" checked={todosMarcados} onChange={e => marcarTodos(e.target.checked)} className="w-3.5 h-3.5 accent-indigo-500" />
                        </th>
                        {['Nome', 'Área', 'Classe', 'Telefone', 'WhatsApp', 'Google', 'Endereço', ''].map(h => (
                          <th key={h} className="py-2.5 px-2 text-left font-medium whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visiveis.map(r => {
                        const tipo = r.telefone_tipo ? TIPO_TEL[r.telefone_tipo] : null
                        return (
                          <tr key={r.id} className={`border-t border-white/[0.05] ${selecionados.has(r.id) ? 'bg-indigo-500/[0.06]' : ''}`}>
                            <td className="py-2 px-3">
                              {selecionavel(r) && (
                                <input type="checkbox" checked={selecionados.has(r.id)} onChange={() => alternar(r.id)} className="w-3.5 h-3.5 accent-indigo-500" />
                              )}
                            </td>
                            <td className="py-2 px-2 min-w-[180px]">
                              <p className="text-white font-medium">{r.nome}</p>
                              {r.status === 'ja_no_crm' && (
                                <button onClick={() => r.lead_id && onAbrirLead?.(r.lead_id)} disabled={!r.lead_id || !onAbrirLead}
                                  className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-500/15 text-slate-300 ring-1 ring-slate-500/25 hover:text-white">
                                  No CRM {r.lead_id && onAbrirLead && <ExternalLink className="w-2.5 h-2.5" />}
                                </button>
                              )}
                              {r.status === 'adicionado' && (
                                <button onClick={() => r.lead_id && onAbrirLead?.(r.lead_id)} disabled={!r.lead_id || !onAbrirLead}
                                  className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25">
                                  Adicionado {r.lead_id && onAbrirLead && <ExternalLink className="w-2.5 h-2.5" />}
                                </button>
                              )}
                            </td>
                            <td className="py-2 px-2 text-slate-300 whitespace-nowrap">{r.area_atuacao ?? '—'}</td>
                            <td className="py-2 px-2">
                              <div className="flex gap-0.5">
                                {CLASSES.map(c => (
                                  <button key={c} disabled={r.status !== 'novo'} onClick={() => trocarClasse(r, c)}
                                    className={`w-6 h-6 rounded-md text-[10px] font-bold transition-colors ${
                                      r.classe === c ? (c === 'A' ? 'bg-amber-500/25 text-amber-200' : 'bg-indigo-500/25 text-indigo-200')
                                        : 'text-slate-600 hover:text-slate-300 disabled:hover:text-slate-600'}`}>
                                    {c}
                                  </button>
                                ))}
                              </div>
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <span className="text-slate-200 tabular-nums">{fmtTelefone(r.telefone)}</span>
                              {tipo && <span className={`ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full ring-1 ${tipo.cls}`}>{tipo.label}</span>}
                            </td>
                            <td className="py-2 px-2">
                              {r.whatsapp === true ? <span title="Tem WhatsApp"><CheckCircle2 className="w-4 h-4 text-emerald-400" /></span>
                                : r.whatsapp === false ? <span title="Sem WhatsApp"><XCircle className="w-4 h-4 text-red-400/80" /></span>
                                  : <span title="Não verificado"><HelpCircle className="w-4 h-4 text-slate-500" /></span>}
                            </td>
                            <td className="py-2 px-2 whitespace-nowrap text-slate-300 tabular-nums">
                              {r.nota !== null ? <><Star className="w-3 h-3 text-amber-400 inline -mt-0.5" /> {Number(r.nota).toFixed(1)}</> : '—'}
                              <span className="text-slate-500"> · {r.avaliacoes}</span>
                            </td>
                            <td className="py-2 px-2 text-slate-400 max-w-[240px] truncate" title={r.endereco ?? ''}>{r.endereco ?? '—'}</td>
                            <td className="py-2 px-2 whitespace-nowrap">
                              <div className="flex gap-2 text-slate-500">
                                {r.site && <a href={r.site} target="_blank" rel="noreferrer" title="Site" className="hover:text-white"><Globe className="w-3.5 h-3.5" /></a>}
                                {r.maps_url && <a href={r.maps_url} target="_blank" rel="noreferrer" title="Google Maps" className="hover:text-white"><MapPin className="w-3.5 h-3.5" /></a>}
                                {r.telefone && r.whatsapp !== false && (
                                  <a href={`https://wa.me/${r.telefone}`} target="_blank" rel="noreferrer" title="Abrir no WhatsApp" className="hover:text-emerald-300">
                                    <MessageCircle className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {!buscando && !busca && (
            <Vazio Icon={Search} titulo="Nenhuma busca aberta"
              texto="Escolha o segmento e a cidade e clique em Buscar. Buscas anteriores ficam na outra aba." />
          )}
        </>
      )}

      {aba === 'historico' && (
        lista.length === 0 ? (
          <Vazio Icon={History} titulo="Nenhuma busca ainda" texto="As buscas feitas aparecem aqui para você voltar e adicionar o que ficou pendente." />
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/[0.07]">
            <table className="w-full text-xs">
              <thead className="bg-white/[0.02]">
                <tr className="text-slate-500 text-[10px] font-mono uppercase tracking-[0.1em]">
                  {['Data', 'Quem', 'Segmento', 'Cidade', 'Encontrados', 'No CRM', 'WhatsApp', 'Chamadas', 'Status'].map((h, i) => (
                    <th key={h} className={`py-2.5 px-3 font-medium ${i >= 4 && i <= 7 ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lista.map(b => (
                  <tr key={b.id} onClick={() => abrirBusca(b.id)} className="border-t border-white/[0.05] cursor-pointer hover:bg-white/[0.03]">
                    <td className="py-2 px-3 text-slate-200 whitespace-nowrap">{fmtDataHoraBR(b.iniciado_em)}</td>
                    <td className="py-2 px-3 text-slate-300">{nomeDe(b.user_id)}</td>
                    <td className="py-2 px-3 text-slate-300">{segNome(b.segmento_id)}</td>
                    <td className="py-2 px-3 text-slate-300">{b.cidade}/{b.uf}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-white">{b.encontrados}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-400">{b.ja_no_crm}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-300">{b.com_whatsapp}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-400">{b.chamadas_google}</td>
                    <td className="py-2 px-3">
                      <span title={b.erro ?? b.avisos?.join(' · ') ?? ''}
                        className={`text-[10px] px-2 py-0.5 rounded-full ring-1 font-semibold ${
                          b.status === 'ok' ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/25'
                            : b.status === 'erro' ? 'bg-red-500/15 text-red-300 ring-red-500/25'
                              : 'bg-sky-500/15 text-sky-300 ring-sky-500/25'}`}>
                        {b.status === 'ok' ? 'ok' : b.status === 'erro' ? 'erro' : 'rodando'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {novoLote && (
        <NovoLoteModal
          segmentos={segmentos}
          cadences={cadences}
          passos={passos}
          profiles={profiles}
          lotes={lotes}
          me={me}
          inicial={novoLote}
          onClose={() => setNovoLote(null)}
          onCreated={lote => {
            setNovoLote(null)
            setLotes(cur => [...cur, lote])
            setInfo(`Lote "${lote.nome}" criado. Os toques já aparecem na tela Hoje nos dias de cada passo.`)
          }}
        />
      )}
    </div>
  )
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button onClick={() => onChange(!on)}
      className={`px-3 py-2 rounded-xl text-xs border transition-colors ${
        on ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200' : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-white'}`}>
      {children}
    </button>
  )
}

const CORES_ACAO = {
  indigo:  'bg-indigo-500 hover:bg-indigo-400 text-white',
  emerald: 'bg-emerald-500 hover:bg-emerald-400 text-white',
  red:     'bg-red-500/15 hover:bg-red-500/25 text-red-200 ring-1 ring-red-500/30',
}

function BotaoAcao({ Icon, onClick, disabled, cor, children }: {
  Icon: typeof Search; onClick: () => void; disabled?: boolean; cor: keyof typeof CORES_ACAO; children: React.ReactNode
}) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${CORES_ACAO[cor]}`}>
      <Icon className="w-3.5 h-3.5" />{children}
    </button>
  )
}
