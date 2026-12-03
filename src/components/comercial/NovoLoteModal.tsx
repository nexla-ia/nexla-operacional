import { useEffect, useMemo, useState } from 'react'
import {
  Layers, Loader2, Search, FileSpreadsheet, AlertTriangle, ArrowRight, ArrowLeft, CalendarDays, Check,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type {
  CrmLead, CrmLote, CrmSegment, CrmCadence, CrmCadenceStep, CrmProfile, CrmStage, CrmFunnel, CrmClasse,
} from '../../lib/types'
import { addDias, canalOf, fmtDataBR, hojeISO } from '../crm/constants'
import { normalizarTexto } from '../crm/planilha'
import Modal from '../crm/Modal'
import ImportarModal from '../crm/ImportarModal'
import { ETAPA, LIMITE_LOTE, labelD } from './constants'
import {
  buscarTodos, garantirFunilProspeccao, proximaTerca, diaSemana, passoValeParaClasse,
  montarTarefasLote, cancelarToquesPendentes, type Eu,
} from './dados'
import ClassificarSemClasse from './ClassificarSemClasse'
import { inputCls, selectCls, rotuloCls } from './ui'

interface Props {
  segmentos: CrmSegment[]
  cadences:  CrmCadence[]
  passos:    CrmCadenceStep[]
  profiles:  CrmProfile[]
  lotes:     CrmLote[]
  me:        Eu | null
  onClose:   () => void
  onCreated: (lote: CrmLote) => void
  /** Abrir já preenchido (Buscador › "Criar lote com selecionados"). */
  inicial?:  { segmentoId?: string | null; cidade?: string | null; leadIds?: string[] }
}

type FiltroSeg = 'segmento' | 'sem' | 'todos'

function emPedacos<T>(itens: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < itens.length; i += n) out.push(itens.slice(i, i + n))
  return out
}

/** Criar lote: dados → leads → confirmar (gera os toques de todo mundo de uma vez). */
export default function NovoLoteModal({ segmentos, cadences, passos, profiles, lotes, me, onClose, onCreated, inicial }: Props) {
  const ativos = segmentos.filter(s => s.ativo)
  const segInicial = segmentos.find(s => s.id === inicial?.segmentoId) ?? ativos[0] ?? segmentos[0] ?? null

  const [etapa, setEtapa]         = useState<'dados' | 'leads'>('dados')
  const [segmentoId, setSegmentoId] = useState(segInicial?.id ?? '')
  const [cadenceId, setCadenceId] = useState(segInicial?.cadence_id ?? '')
  const [cidade, setCidade]       = useState(inicial?.cidade ?? '')
  const [respId, setRespId]       = useState(me?.id ?? '')
  const [disparo, setDisparo]     = useState(proximaTerca())
  const [nome, setNome]           = useState('')
  const [nomeEditado, setNomeEditado] = useState(false)

  const [prosp, setProsp]         = useState<{ funil: CrmFunnel; stages: CrmStage[] } | null>(null)
  const [base, setBase]           = useState<CrmLead[]>([])
  const [carregando, setCarregando] = useState(false)
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())
  const [busca, setBusca]         = useState('')
  const [filtroSeg, setFiltroSeg] = useState<FiltroSeg>('segmento')
  const [filtroCidade, setFiltroCidade] = useState(true)
  const [importar, setImportar]   = useState(false)
  const [classificando, setClassificando] = useState(false)
  const [salvando, setSalvando]   = useState(false)
  const [erro, setErro]           = useState('')

  const segmento = segmentos.find(s => s.id === segmentoId) ?? null
  const resp     = profiles.find(p => p.id === respId) ?? null
  const hoje     = hojeISO()

  // Nome sugerido: "Advocacia · Vilhena · #3"
  const nomeSugerido = useMemo(() => {
    const doSeg = lotes.filter(l => (l.segmento_id ?? '') === segmentoId && (l.cidade ?? '').toLowerCase() === cidade.trim().toLowerCase())
    return [segmento?.nome ?? 'Lote', cidade.trim() || null, `#${doSeg.length + 1}`].filter(Boolean).join(' · ')
  }, [lotes, segmentoId, cidade, segmento])
  useEffect(() => { if (!nomeEditado) setNome(nomeSugerido) }, [nomeSugerido, nomeEditado])

  const passosRegua = useMemo(
    () => passos.filter(p => p.cadence_id === cadenceId).sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao),
    [passos, cadenceId],
  )

  function trocarSegmento(id: string) {
    setSegmentoId(id)
    const s = segmentos.find(x => x.id === id)
    if (s?.cadence_id) setCadenceId(s.cadence_id)
  }

  async function irParaLeads() {
    if (!cadenceId) { setErro('Escolha a régua do lote.'); return }
    if (passosRegua.length === 0) { setErro('Essa régua não tem toques.'); return }
    if (!disparo) { setErro('Escolha a data do disparo.'); return }
    setErro('')
    setEtapa('leads')
    setCarregando(true)
    const [p, ld] = await Promise.all([
      garantirFunilProspeccao(),
      buscarTodos<CrmLead>((de, ate) => supabase.from('crm_leads').select('*').order('nome').order('id').range(de, ate)),
    ])
    if (!p) setErro('Não consegui criar o funil Prospecção.')
    setProsp(p)
    setBase(ld.data)
    // Leads que vieram pré-escolhidos (só os que podem entrar num lote)
    if (inicial?.leadIds?.length && selecionados.size === 0) {
      const ids = new Set(inicial.leadIds)
      setSelecionados(new Set(ld.data
        .filter(l => ids.has(l.id) && l.status === 'aberto' && !l.nao_contatar
          && (!l.lote_id || (!!l.retomar_em && l.retomar_em <= hoje)))
        .map(l => l.id)))
    }
    setCarregando(false)
  }

  // Quem pode entrar: aberto, não bloqueado, sem lote (ou "agora não" já vencido)
  const elegiveis = useMemo(() => base.filter(l =>
    l.status === 'aberto' && !l.nao_contatar
    && (!l.lote_id || (!!l.retomar_em && l.retomar_em <= hoje))), [base, hoje])

  const visiveis = useMemo(() => {
    const q = normalizarTexto(busca)
    const cid = normalizarTexto(cidade)
    return elegiveis.filter(l => {
      if (filtroSeg === 'segmento' && segmentoId && l.segmento_id !== segmentoId) return false
      if (filtroSeg === 'sem' && l.segmento_id) return false
      if (filtroCidade && cid && normalizarTexto(l.cidade ?? '') !== cid) return false
      if (q && !normalizarTexto(`${l.nome} ${l.empresa ?? ''} ${l.telefone ?? ''} ${l.cidade ?? ''}`).includes(q)) return false
      return true
    })
  }, [elegiveis, busca, filtroSeg, segmentoId, filtroCidade, cidade])

  const escolhidos = useMemo(() => base.filter(l => selecionados.has(l.id)), [base, selecionados])
  const semClasse  = escolhidos.filter(l => !l.classe)
  const todosVisiveisMarcados = visiveis.length > 0 && visiveis.every(l => selecionados.has(l.id))

  function alternar(id: string) {
    setSelecionados(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }
  function marcarVisiveis(on: boolean) {
    setSelecionados(cur => {
      const n = new Set(cur)
      for (const l of visiveis) { if (on) n.add(l.id); else n.delete(l.id) }
      return n
    })
  }

  async function classificar(ids: string[], classe: CrmClasse) {
    setClassificando(true)
    for (const pedaco of emPedacos(ids, 100)) {
      const { error } = await supabase.from('crm_leads').update({ classe }).in('id', pedaco)
      if (error) { setErro('Erro ao classificar: ' + error.message); break }
    }
    setBase(cur => cur.map(l => (ids.includes(l.id) ? { ...l, classe } : l)))
    setClassificando(false)
  }

  async function aoImportar(novos: CrmLead[]) {
    setBase(cur => [...novos, ...cur])
    setSelecionados(cur => { const n = new Set(cur); for (const l of novos) n.add(l.id); return n })
  }

  // Quantos leads recebem cada toque (a visita só vai para classe A)
  const previa = useMemo(() => passosRegua.map(p => ({
    passo: p,
    data:  addDias(disparo, p.dia_offset),
    qtd:   escolhidos.filter(l => passoValeParaClasse(p, l.classe)).length,
  })), [passosRegua, disparo, escolhidos])
  const totalToques = previa.reduce((s, x) => s + x.qtd, 0)

  async function criar() {
    if (escolhidos.length === 0 || !prosp) return
    const naCadencia = prosp.stages.find(s => s.nome === ETAPA.naCadencia) ?? prosp.stages[0]
    setSalvando(true)
    setErro('')

    const { data: novo, error } = await supabase.from('crm_lotes').insert({
      nome: nome.trim() || nomeSugerido,
      segmento_id: segmentoId || null,
      cadence_id: cadenceId,
      cidade: cidade.trim() || null,
      data_disparo: disparo,
      responsavel_id: respId || null,
      status: 'preparando',
    }).select().single()
    if (error || !novo) { setErro('Erro ao criar o lote: ' + (error?.message ?? '')); setSalvando(false); return }
    const lote = novo as CrmLote
    const ids = escolhidos.map(l => l.id)

    // Quem estava numa régua do CRM sai dela antes de entrar no lote
    const erroCancel = await cancelarToquesPendentes(ids)
    if (erroCancel) { setErro('Lote criado, mas falhou ao limpar réguas antigas: ' + erroCancel); setSalvando(false); return }

    const agora = new Date().toISOString()
    for (const pedaco of emPedacos(ids, 100)) {
      const { error: e1 } = await supabase.from('crm_leads').update({
        lote_id: lote.id, funil_id: prosp.funil.id, stage_id: naCadencia?.id ?? null,
        data_entrada_etapa: agora, status: 'aberto', retomar_em: null,
        responsavel_id: respId || null, responsavel_nome: resp?.full_name ?? null,
      }).in('id', pedaco)
      if (e1) { setErro('Lote criado, mas falhou ao mover os leads: ' + e1.message); setSalvando(false); return }
      if (segmentoId) {
        await supabase.from('crm_leads').update({ segmento_id: segmentoId }).in('id', pedaco).is('segmento_id', null)
      }
    }

    // Todos os toques de uma vez: data_disparo + dia_offset, respeitando a classe
    const linhas = montarTarefasLote(lote, escolhidos, passosRegua, { id: respId || null, nome: resp?.full_name ?? null })
    for (const pedaco of emPedacos(linhas, 1000)) {
      const { error: e2 } = await supabase.from('crm_tasks').insert(pedaco)
      if (e2) { setErro('Lote criado, mas falhou ao gerar os toques: ' + e2.message); setSalvando(false); return }
    }

    const texto = `Entrou no lote "${lote.nome}" · disparo ${diaSemana(disparo)} ${fmtDataBR(disparo)}`
    for (const pedaco of emPedacos(ids, 200)) {
      await supabase.from('crm_interactions').insert(pedaco.map(id => ({
        lead_id: id, tipo: 'tarefa', conteudo: texto, autor_nome: me?.nome ?? null,
      })))
    }

    setSalvando(false)
    onCreated(lote)
  }

  const cadSel = cadences.find(c => c.id === cadenceId)

  return (
    <Modal titulo="Novo lote de prospecção" Icon={Layers} largura="max-w-4xl"
      subtitulo={etapa === 'dados' ? '1 de 2 · segmento, régua e disparo' : `2 de 2 · leads do lote "${nome}"`}
      onClose={onClose}>

      {erro && (
        <div className="mb-4 flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
        </div>
      )}

      {etapa === 'dados' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={rotuloCls}>Segmento</label>
              <select className={selectCls} value={segmentoId} onChange={e => trocarSegmento(e.target.value)}>
                <option value="">Sem segmento</option>
                {segmentos.map(s => <option key={s.id} value={s.id}>{s.nome}{s.ativo ? '' : ' (inativo)'}</option>)}
              </select>
            </div>
            <div>
              <label className={rotuloCls}>Régua</label>
              <select className={selectCls} value={cadenceId} onChange={e => setCadenceId(e.target.value)}>
                <option value="">Escolha a régua</option>
                {cadences.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </div>
            <div>
              <label className={rotuloCls}>Cidade</label>
              <input className={inputCls} value={cidade} onChange={e => setCidade(e.target.value)} placeholder="Vilhena" />
            </div>
            <div>
              <label className={rotuloCls}>Responsável</label>
              <select className={selectCls} value={respId} onChange={e => setRespId(e.target.value)}>
                <option value="">Sem responsável</option>
                {profiles.map(p => <option key={p.id} value={p.id}>{p.full_name || 'Sem nome'}</option>)}
              </select>
            </div>
            <div>
              <label className={rotuloCls}>Disparo (D0)</label>
              <input type="date" className={inputCls} value={disparo} onChange={e => setDisparo(e.target.value)} />
              <p className="text-slate-500 text-[10px] mt-1">
                {disparo ? `${diaSemana(disparo)} · ` : ''}sugestão: a próxima terça — o D-1 (preparação) cai na segunda
              </p>
            </div>
            <div>
              <label className={rotuloCls}>Nome do lote</label>
              <input className={inputCls} value={nome} onChange={e => { setNome(e.target.value); setNomeEditado(true) }} />
            </div>
          </div>

          {cadSel && passosRegua.length > 0 && (
            <div>
              <label className={rotuloCls}>Toques · {cadSel.nome}</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {passosRegua.map(p => {
                  const c = canalOf(p.canal)
                  const d = addDias(disparo, p.dia_offset)
                  return (
                    <div key={p.id} className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/[0.02] border border-white/[0.05] text-[11px]">
                      <span className="w-12 text-slate-500 tabular-nums">{diaSemana(d)} {fmtDataBR(d).slice(0, 5)}</span>
                      <span className="w-9 text-slate-400 font-mono">{labelD(p.dia_offset)}</span>
                      <c.Icon className="w-3 h-3 shrink-0" style={{ color: c.hex }} />
                      <span className="text-slate-200 truncate flex-1">{p.titulo}</span>
                      {p.somente_classes?.length ? <span className="text-indigo-300 text-[10px]">só {p.somente_classes.join('/')}</span> : null}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-sm font-medium hover:bg-white/10 transition-colors">
              Cancelar
            </button>
            <button onClick={irParaLeads}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2">
              Escolher os leads <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {etapa === 'leads' && (
        carregando ? (
          <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 text-indigo-400 animate-spin" /></div>
        ) : (
          <div className="space-y-4">
            {/* Filtros da base */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar na base..."
                  className={`${inputCls} pl-9`} />
              </div>
              <select value={filtroSeg} onChange={e => setFiltroSeg(e.target.value as FiltroSeg)} className={`${selectCls} w-auto`}>
                {segmento && <option value="segmento">Do segmento {segmento.nome}</option>}
                <option value="sem">Sem segmento</option>
                <option value="todos">Todos os segmentos</option>
              </select>
              {cidade.trim() && (
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={filtroCidade} onChange={e => setFiltroCidade(e.target.checked)} className="w-3.5 h-3.5 accent-indigo-500" />
                  só de {cidade.trim()}
                </label>
              )}
              <button onClick={() => setImportar(true)}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 text-xs font-medium hover:text-white hover:border-white/20 transition-colors">
                <FileSpreadsheet className="w-3.5 h-3.5" /> Importar planilha
              </button>
            </div>

            {/* Lista */}
            <div className="rounded-2xl border border-white/[0.07] overflow-hidden">
              <div className="flex items-center gap-3 px-3 py-2 bg-white/[0.03] text-[11px] text-slate-400">
                <input type="checkbox" checked={todosVisiveisMarcados} onChange={e => marcarVisiveis(e.target.checked)}
                  className="w-3.5 h-3.5 accent-indigo-500" />
                <span className="flex-1">{visiveis.length} disponíveis na base (sem lote, sem "não contatar" ou com "agora não" vencido)</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04]">
                {visiveis.length === 0 && (
                  <p className="px-4 py-6 text-center text-slate-500 text-xs">Nenhum lead disponível com esses filtros. Importe uma planilha.</p>
                )}
                {visiveis.map(l => (
                  <label key={l.id} className="flex items-center gap-3 px-3 py-2 hover:bg-white/[0.02] cursor-pointer">
                    <input type="checkbox" checked={selecionados.has(l.id)} onChange={() => alternar(l.id)} className="w-3.5 h-3.5 accent-indigo-500" />
                    <span className="flex-1 min-w-0">
                      <span className="text-slate-200 text-xs truncate block">{l.tratamento ? `${l.tratamento} ` : ''}{l.nome}</span>
                      <span className="text-slate-500 text-[10px] truncate block">{[l.empresa, l.cidade, l.area_atuacao].filter(Boolean).join(' · ') || '—'}</span>
                    </span>
                    {l.retomar_em && <span className="text-teal-300 text-[10px]">retomar</span>}
                    <span className={`w-6 text-center text-[11px] font-semibold ${l.classe ? 'text-indigo-300' : 'text-slate-600'}`}>{l.classe ?? '–'}</span>
                  </label>
                ))}
              </div>
            </div>

            {escolhidos.length > LIMITE_LOTE && (
              <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {escolhidos.length} leads: acima de {LIMITE_LOTE} por dia aumenta o risco de bloqueio do número. Considere dividir em dois lotes.
              </div>
            )}

            <ClassificarSemClasse salvando={classificando}
              itens={semClasse.map(l => ({ key: l.id, nome: l.nome, empresa: l.empresa, cidade: l.cidade }))}
              onClassificar={(keys, c) => classificar(keys, c)} />

            {/* Prévia dos toques */}
            {escolhidos.length > 0 && (
              <div className="rounded-2xl bg-white/[0.02] border border-white/[0.07] px-4 py-3">
                <p className="text-slate-300 text-xs mb-2 flex items-center gap-2">
                  <CalendarDays className="w-3.5 h-3.5 text-indigo-300" />
                  <span className="text-white font-semibold">{escolhidos.length} leads</span> · {totalToques} toques serão criados
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {previa.map(({ passo, data, qtd }) => {
                    const c = canalOf(passo.canal)
                    return (
                      <span key={passo.id} title={passo.titulo}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/[0.03] text-[10px] text-slate-300">
                        <c.Icon className="w-3 h-3" style={{ color: c.hex }} />
                        {labelD(passo.dia_offset)} {diaSemana(data)} {fmtDataBR(data).slice(0, 5)} · {qtd}
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <button onClick={() => setEtapa('dados')}
                className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-sm font-medium hover:bg-white/10 transition-colors inline-flex items-center gap-2">
                <ArrowLeft className="w-4 h-4" /> Voltar
              </button>
              <button onClick={criar} disabled={salvando || escolhidos.length === 0 || !prosp}
                className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2">
                {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Criar lote com {escolhidos.length} lead(s)
              </button>
            </div>
          </div>
        )
      )}

      {importar && prosp && (
        <ImportarModal
          funilId={prosp.funil.id}
          stages={prosp.stages}
          profiles={profiles}
          cadences={[]}
          leads={base}
          me={me}
          comercialOk
          segmentos={segmentos}
          modoLote={{ segmentoId: segmentoId || null }}
          onClose={() => setImportar(false)}
          onImported={novos => aoImportar(novos)}
        />
      )}
    </Modal>
  )
}
