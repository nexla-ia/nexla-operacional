import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Shapes, Plus, Trash2, Loader2, Save, BookOpen, MessageSquareText, Wallet, Repeat, Eye, Lock, Settings2, AlertTriangle, Paperclip,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { maskBRL, parseBRL, numToMask } from '../../lib/utils'
import type {
  CrmSegment, CrmPlano, CrmTemplate, CrmCadence, CrmCadenceStep, CrmLead, CrmDor, CrmObjecao, CrmCanal,
  CrmProfile, CrmSegmentMaterial,
} from '../../lib/types'
import { STAGE_COLORS, canalOf, canaisDisponiveis, fmtBRL, addDias } from '../crm/constants'
import CadenciaModal from '../crm/CadenciaModal'
import { VARIAVEIS, labelD } from './constants'
import { buscarTodos, carregarEu, comercialDisponivel, diaSemana, proximaTerca, type Eu } from './dados'
import { renderizar, variaveisDoLead } from './templates'
import { GUIAS, useGuia } from './guias'
import { MateriaisDoSegmento } from './Materiais'
import { materiaisDisponivel } from './materiaisApi'
import { Carregando, MigrationPendente, ErroBanner, Cabecalho, Vazio, GuiaDaTela, inputCls, selectCls, rotuloCls } from './ui'

type Aba = 'playbook' | 'mensagens' | 'planos' | 'regua' | 'materiais'

type LeadExemplo = Pick<CrmLead, 'nome' | 'empresa' | 'tratamento' | 'area_atuacao' | 'cidade'>

/** Dados fictícios da prévia, quando o segmento ainda não tem lead. */
const LEAD_EXEMPLO: LeadExemplo = {
  nome: 'Carlos Mendes', empresa: 'Mendes Advocacia', tratamento: 'Dr.', area_atuacao: 'Previdenciário', cidade: 'Vilhena',
}

/** Onde a variável clicada é inserida: a última mensagem em que o cursor esteve. */
type Inserir = (texto: string) => void

/** Comercial › Segmentos: playbook, mensagens, planos e régua de cada nicho. */
export default function Segmentos({ role }: { role: 'admin' | 'operator' }) {
  const isAdmin = role === 'admin'
  const [loading, setLoading]     = useState(true)
  const [pendente, setPendente]   = useState(false)
  const [templatesOk, setTemplatesOk] = useState(false)
  const [lotesOk, setLotesOk]     = useState(false)
  const [erro, setErro]           = useState('')
  const [me, setMe]               = useState<Eu | null>(null)
  const [segmentos, setSegmentos] = useState<CrmSegment[]>([])
  const [planos, setPlanos]       = useState<CrmPlano[]>([])
  const [templates, setTemplates] = useState<CrmTemplate[]>([])
  const [cadences, setCadences]   = useState<CrmCadence[]>([])
  const [passos, setPassos]       = useState<CrmCadenceStep[]>([])
  const [leadsPorSeg, setLeadsPorSeg] = useState<Record<string, number>>({})
  const [profiles, setProfiles]   = useState<CrmProfile[]>([])
  const [materiais, setMateriais] = useState<CrmSegmentMaterial[]>([])
  const [materiaisOk, setMateriaisOk] = useState(false)
  const [selId, setSelId]         = useState<string | null>(null)
  const [aba, setAba]             = useState<Aba>('playbook')
  const [editandoRegua, setEditandoRegua] = useState(false)

  async function carregar() {
    setLoading(true)
    const ok = await comercialDisponivel()
    if (!ok.segmentos) { setPendente(true); setLoading(false); return }
    setPendente(false)
    setTemplatesOk(ok.templates)
    setLotesOk(ok.lotes)
    const [{ me: eu, profiles: pf }, sg, pl, tp, cd, st, ld, mt] = await Promise.all([
      carregarEu(),
      supabase.from('crm_segments').select('*').order('nome'),
      supabase.from('crm_planos').select('*').order('posicao'),
      ok.templates ? supabase.from('crm_templates').select('*').order('posicao') : Promise.resolve({ data: [] }),
      supabase.from('crm_cadences').select('*').order('created_at'),
      supabase.from('crm_cadence_steps').select('*').order('posicao'),
      buscarTodos<{ segmento_id: string }>((de, ate) => supabase.from('crm_leads').select('segmento_id')
        .not('segmento_id', 'is', null).order('id').range(de, ate)),
      // Sem a 051 a aba Materiais mostra "Configuração pendente"; o resto segue normal
      materiaisDisponivel().then(async okM => okM
        ? { ok: true, data: (await supabase.from('crm_segment_materials').select('*').order('titulo')).data ?? [] }
        : { ok: false, data: [] }),
    ])
    setMe(eu)
    setProfiles(pf)
    setMateriaisOk(mt.ok)
    setMateriais(mt.data as CrmSegmentMaterial[])
    const segs = (sg.data ?? []) as CrmSegment[]
    setSegmentos(segs)
    setPlanos((pl.data ?? []) as CrmPlano[])
    setTemplates((tp.data ?? []) as CrmTemplate[])
    setCadences((cd.data ?? []) as CrmCadence[])
    setPassos((st.data ?? []) as CrmCadenceStep[])
    const cont: Record<string, number> = {}
    for (const r of ld.data) cont[r.segmento_id] = (cont[r.segmento_id] ?? 0) + 1
    setLeadsPorSeg(cont)
    setSelId(cur => cur ?? segs[0]?.id ?? null)
    setLoading(false)
  }

  useEffect(() => { carregar() }, [])

  async function recarregarReguas() {
    const [cd, st] = await Promise.all([
      supabase.from('crm_cadences').select('*').order('created_at'),
      supabase.from('crm_cadence_steps').select('*').order('posicao'),
    ])
    setCadences((cd.data ?? []) as CrmCadence[])
    setPassos((st.data ?? []) as CrmCadenceStep[])
  }

  async function novoSegmento() {
    const nome = prompt('Nome do segmento (ex.: Clínicas, Barbearias):')?.trim()
    if (!nome) return
    const cor = STAGE_COLORS[segmentos.length % STAGE_COLORS.length]
    const { data, error } = await supabase.from('crm_segments').insert({ nome, cor }).select().single()
    if (error) { setErro('Erro ao criar segmento: ' + error.message); return }
    setSegmentos(cur => [...cur, data as CrmSegment].sort((a, b) => a.nome.localeCompare(b.nome)))
    setSelId((data as CrmSegment).id)
  }

  async function salvarSegmento(id: string, changes: Partial<CrmSegment>) {
    const { error } = await supabase.from('crm_segments').update(changes).eq('id', id)
    if (error) { setErro('Erro ao salvar: ' + error.message); return false }
    setSegmentos(cur => cur.map(s => (s.id === id ? { ...s, ...changes } : s)))
    return true
  }

  async function excluirSegmento(s: CrmSegment) {
    if (!confirm(`Excluir o segmento "${s.nome}"? Os leads continuam, só perdem o segmento. Planos e mensagens dele são apagados.`)) return
    const { error } = await supabase.from('crm_segments').delete().eq('id', s.id)
    if (error) { setErro('Erro ao excluir: ' + error.message); return }
    setSegmentos(cur => cur.filter(x => x.id !== s.id))
    setSelId(segmentos.find(x => x.id !== s.id)?.id ?? null)
  }

  const sel = segmentos.find(s => s.id === selId) ?? null
  // Sem segmento nenhum, o guia aparece sempre
  const guia = useGuia('com-segmentos', !loading && !pendente && segmentos.length === 0)

  if (loading) return <Carregando />
  if (pendente) return <MigrationPendente arquivos={['044_comercial_segmentos.sql', '045_comercial_lotes.sql', '046_comercial_templates.sql', '048_comercial_seed_advocacia.sql']} onRetry={carregar} />

  const ABAS: { id: Aba; label: string; Icon: typeof BookOpen }[] = [
    { id: 'playbook',  label: 'Playbook',  Icon: BookOpen },
    { id: 'mensagens', label: 'Mensagens', Icon: MessageSquareText },
    { id: 'planos',    label: 'Planos',    Icon: Wallet },
    { id: 'regua',     label: 'Régua',     Icon: Repeat },
    { id: 'materiais', label: 'Materiais', Icon: Paperclip },
  ]

  return (
    <div className="flex flex-col gap-4 max-w-6xl mx-auto">
      <ErroBanner erro={erro} onClose={() => setErro('')} />
      <Cabecalho Icon={Shapes} titulo="Segmentos" subtitulo="Nichos de prospecção: playbook, mensagens prontas, planos, régua e materiais"
        guia={guia}
        selo={isAdmin ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/10 ring-1 ring-indigo-500/25 text-indigo-200 text-[10px] font-medium">
            <Settings2 className="w-3 h-3" /> Configuração · só admin edita
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.04] ring-1 ring-white/[0.08] text-slate-300 text-[10px] font-medium">
            <Lock className="w-3 h-3" /> Modo consulta
          </span>
        )}>
        {isAdmin && (
          <button onClick={novoSegmento}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold transition-colors">
            <Plus className="w-4 h-4" /> Novo segmento
          </button>
        )}
      </Cabecalho>

      <GuiaDaTela estado={guia} guia={GUIAS['com-segmentos']} operador={!isAdmin} />

      {segmentos.length === 0 ? (
        <Vazio Icon={Shapes} titulo="Nenhum segmento"
          texto="Rode a migration 048_comercial_seed_advocacia.sql para criar o segmento Advocacia com o playbook completo, ou crie um segmento novo." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-4">
          {/* Lista */}
          <div className="space-y-1.5">
            {segmentos.map(s => (
              <button key={s.id} onClick={() => setSelId(s.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors
                  ${selId === s.id ? 'bg-indigo-500/15 ring-1 ring-indigo-500/30' : 'hover:bg-white/[0.04]'}`}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.cor }} />
                <span className={`flex-1 truncate text-xs font-medium ${s.ativo ? 'text-slate-100' : 'text-slate-500'}`}>{s.nome}</span>
                <span className="text-slate-500 text-[10px] tabular-nums">{leadsPorSeg[s.id] ?? 0}</span>
                {!s.ativo && <span className="text-[9px] text-slate-600">inativo</span>}
              </button>
            ))}
          </div>

          {/* Detalhe */}
          {sel && (
            <div className="min-w-0 space-y-4">
              <CabecalhoSegmento key={sel.id} seg={sel} cadences={cadences} isAdmin={isAdmin}
                onSalvar={c => salvarSegmento(sel.id, c)} onExcluir={() => excluirSegmento(sel)} />

              <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.06] w-fit max-w-full overflow-x-auto">
                {ABAS.map(a => (
                  <button key={a.id} onClick={() => setAba(a.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 whitespace-nowrap
                      ${aba === a.id ? 'bg-white/[0.07] text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                    <a.Icon className="w-3.5 h-3.5" /> {a.label}
                  </button>
                ))}
              </div>

              {aba === 'playbook' && (
                <Playbook key={sel.id} seg={sel} isAdmin={isAdmin} onSalvar={c => salvarSegmento(sel.id, c)} />
              )}
              {aba === 'mensagens' && (
                templatesOk ? (
                  <Mensagens seg={sel} isAdmin={isAdmin} me={me}
                    passos={passos.filter(p => p.cadence_id === sel.cadence_id)}
                    templates={templates.filter(t => t.segmento_id === sel.id)}
                    materiais={materiais.filter(m => m.segmento_id === sel.id && !m.arquivado)}
                    onChange={setTemplates} onErro={setErro} />
                ) : <MigrationPendente arquivos={['046_comercial_templates.sql']} onRetry={carregar} />
              )}
              {aba === 'planos' && (
                <Planos seg={sel} isAdmin={isAdmin} planos={planos.filter(p => p.segmento_id === sel.id)}
                  onChange={setPlanos} onErro={setErro} />
              )}
              {aba === 'regua' && (
                <Regua seg={sel} isAdmin={isAdmin}
                  cadencia={cadences.find(c => c.id === sel.cadence_id) ?? null}
                  passos={passos.filter(p => p.cadence_id === sel.cadence_id)}
                  onEditar={() => setEditandoRegua(true)} />
              )}
              {aba === 'materiais' && (
                <MateriaisDoSegmento seg={sel} isAdmin={isAdmin} ok={materiaisOk}
                  materiais={materiais.filter(m => m.segmento_id === sel.id)}
                  templates={templates.filter(t => t.segmento_id === sel.id)}
                  profiles={profiles} onChange={setMateriais} onRetry={carregar} />
              )}
            </div>
          )}
        </div>
      )}

      {editandoRegua && (
        <CadenciaModal cadences={cadences} steps={passos} comercialOk={lotesOk} inicialId={sel?.cadence_id ?? null}
          onClose={() => setEditandoRegua(false)} onChanged={recarregarReguas} />
      )}
    </div>
  )
}

// ── Cabeçalho do segmento ─────────────────────────────────────────────────────

function CabecalhoSegmento({ seg, cadences, isAdmin, onSalvar, onExcluir }: {
  seg: CrmSegment; cadences: CrmCadence[]; isAdmin: boolean
  onSalvar: (c: Partial<CrmSegment>) => Promise<boolean>; onExcluir: () => void
}) {
  const [nome, setNome] = useState(seg.nome)
  const [descricao, setDescricao] = useState(seg.descricao ?? '')
  const salvarTexto = (campo: 'nome' | 'descricao', v: string) => {
    const atual = campo === 'nome' ? seg.nome : seg.descricao ?? ''
    if (v.trim() === atual || (campo === 'nome' && !v.trim())) return
    onSalvar(campo === 'nome' ? { nome: v.trim() } : { descricao: v.trim() || null })
  }

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/[0.07] p-4 space-y-3">
      <div className="flex items-center gap-3">
        {isAdmin ? (
          <input type="color" value={seg.cor} onChange={e => onSalvar({ cor: e.target.value })}
            className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer" title="Cor do segmento" />
        ) : <span className="w-3 h-3 rounded-full" style={{ background: seg.cor }} />}
        <input value={nome} disabled={!isAdmin} onChange={e => setNome(e.target.value)} onBlur={e => salvarTexto('nome', e.target.value)}
          className="flex-1 bg-transparent text-white font-semibold text-base outline-none focus:bg-white/[0.04] rounded-lg px-1 disabled:opacity-100" />
        {isAdmin && (
          <>
            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input type="checkbox" checked={seg.ativo} onChange={e => onSalvar({ ativo: e.target.checked })} className="w-3.5 h-3.5 accent-indigo-500" />
              em foco
            </label>
            <button onClick={onExcluir} title="Excluir segmento"
              className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className={rotuloCls}>Descrição</label>
          <input className={inputCls} value={descricao} disabled={!isAdmin} onChange={e => setDescricao(e.target.value)}
            onBlur={e => salvarTexto('descricao', e.target.value)} placeholder="Para quem é e o que a Nexla resolve" />
        </div>
        <div>
          <label className={rotuloCls}>Régua padrão do segmento</label>
          <select className={selectCls} value={seg.cadence_id ?? ''} disabled={!isAdmin}
            onChange={e => onSalvar({ cadence_id: e.target.value || null })}>
            <option value="">Sem régua</option>
            {cadences.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </div>
        <div>
          <CampoTexto rotulo="Link do vídeo de demo" valor={seg.demo_url ?? ''} disabled={!isAdmin}
            placeholder="https://..." onSalvar={v => onSalvar({ demo_url: v || null })} />
          {!seg.demo_url?.trim() && (
            <p className="flex items-center gap-1.5 mt-1.5 text-amber-300 text-[11px]">
              <AlertTriangle className="w-3 h-3 shrink-0" /> Sem vídeo de demo: o toque D2 vai sair sem o link
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function CampoTexto({ rotulo, valor, disabled, placeholder, onSalvar }: {
  rotulo: string; valor: string; disabled?: boolean; placeholder?: string; onSalvar: (v: string) => void
}) {
  const [v, setV] = useState(valor)
  useEffect(() => { setV(valor) }, [valor])
  return (
    <div>
      <label className={rotuloCls}>{rotulo}</label>
      <input className={inputCls} value={v} disabled={disabled} placeholder={placeholder}
        onChange={e => setV(e.target.value)} onBlur={() => { if (v.trim() !== valor) onSalvar(v.trim()) }} />
    </div>
  )
}

// ── Playbook ──────────────────────────────────────────────────────────────────

function Playbook({ seg, isAdmin, onSalvar }: {
  seg: CrmSegment; isAdmin: boolean; onSalvar: (c: Partial<CrmSegment>) => Promise<boolean>
}) {
  const [dores, setDores]         = useState<CrmDor[]>(seg.dores ?? [])
  const [objecoes, setObjecoes]   = useState<CrmObjecao[]>(seg.objecoes ?? [])
  const [perguntas, setPerguntas] = useState((seg.perguntas_diagnostico ?? []).join('\n'))
  const [salvando, setSalvando]   = useState(false)
  const [salvo, setSalvo]         = useState(false)

  async function salvar() {
    setSalvando(true)
    const ok = await onSalvar({
      dores: dores.filter(d => d.dor.trim()),
      objecoes: objecoes.filter(o => o.objecao.trim()),
      perguntas_diagnostico: perguntas.split('\n').map(p => p.trim()).filter(Boolean),
    })
    setSalvando(false)
    setSalvo(ok)
  }

  const ro = !isAdmin
  const celula = `${inputCls} resize-y min-w-0 break-words`

  return (
    <div className="space-y-5" onChange={() => setSalvo(false)}>
      <section>
        <p className={rotuloCls}>Dores · como aparece · o que a IA faz</p>
        <div className="space-y-2">
          {dores.map((d, i) => (
            <div key={i} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_auto] gap-2 pb-2 lg:pb-0 border-b border-white/[0.04] lg:border-0">
              {(['dor', 'como_aparece', 'o_que_a_ia_faz'] as const).map(k => (
                <textarea key={k} rows={2} className={celula} value={d[k]} disabled={ro}
                  placeholder={k === 'dor' ? 'Dor' : k === 'como_aparece' ? 'Como aparece' : 'O que a IA faz'}
                  onChange={e => setDores(cur => cur.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
              ))}
              {isAdmin && (
                <button onClick={() => setDores(cur => cur.filter((_, j) => j !== i))}
                  className="p-2 self-start rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></button>
              )}
            </div>
          ))}
          {isAdmin && (
            <button onClick={() => setDores(cur => [...cur, { dor: '', como_aparece: '', o_que_a_ia_faz: '' }])}
              className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"><Plus className="w-3 h-3" /> Adicionar dor</button>
          )}
        </div>
      </section>

      <section>
        <p className={rotuloCls}>Perguntas de diagnóstico (uma por linha)</p>
        <textarea rows={Math.max(5, perguntas.split('\n').length + 1)} className={celula} value={perguntas} disabled={ro}
          onChange={e => setPerguntas(e.target.value)} />
      </section>

      <section>
        <p className={rotuloCls}>Objeções e respostas</p>
        <div className="space-y-2">
          {objecoes.map((o, i) => (
            <div key={i} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-2 pb-2 lg:pb-0 border-b border-white/[0.04] lg:border-0">
              <textarea rows={2} className={celula} value={o.objecao} disabled={ro} placeholder="Objeção"
                onChange={e => setObjecoes(cur => cur.map((x, j) => (j === i ? { ...x, objecao: e.target.value } : x)))} />
              <textarea rows={3} className={celula} value={o.resposta} disabled={ro} placeholder="Resposta"
                onChange={e => setObjecoes(cur => cur.map((x, j) => (j === i ? { ...x, resposta: e.target.value } : x)))} />
              {isAdmin && (
                <button onClick={() => setObjecoes(cur => cur.filter((_, j) => j !== i))}
                  className="p-2 self-start rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></button>
              )}
            </div>
          ))}
          {isAdmin && (
            <button onClick={() => setObjecoes(cur => [...cur, { objecao: '', resposta: '' }])}
              className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200"><Plus className="w-3 h-3" /> Adicionar objeção</button>
          )}
        </div>
      </section>

      {isAdmin && (
        <button onClick={salvar} disabled={salvando}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-60 text-white text-sm font-semibold transition-colors">
          {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {salvo ? 'Salvo' : 'Salvar playbook'}
        </button>
      )}
    </div>
  )
}

// ── Mensagens ─────────────────────────────────────────────────────────────────

function Mensagens({ seg, isAdmin, me, passos, templates, materiais, onChange, onErro }: {
  seg: CrmSegment; isAdmin: boolean; me: Eu | null
  passos: CrmCadenceStep[]; templates: CrmTemplate[]
  /** Materiais ativos do segmento: viram variáveis {{material:chave}}. */
  materiais: CrmSegmentMaterial[]
  onChange: React.Dispatch<React.SetStateAction<CrmTemplate[]>>; onErro: (e: string) => void
}) {
  const [exemplo, setExemplo] = useState<LeadExemplo>(LEAD_EXEMPLO)
  const [deVerdade, setDeVerdade] = useState(false)
  const inserir = useRef<Inserir | null>(null)
  const [comAlvo, setComAlvo] = useState(false)

  // Prévia com um lead real do segmento, quando houver
  useEffect(() => {
    let vivo = true
    setExemplo(LEAD_EXEMPLO)
    setDeVerdade(false)
    supabase.from('crm_leads').select('nome, empresa, tratamento, area_atuacao, cidade')
      .eq('segmento_id', seg.id).not('area_atuacao', 'is', null).order('created_at').limit(1)
      .then(({ data }) => {
        const l = (data ?? [])[0] as LeadExemplo | undefined
        if (vivo && l?.nome) { setExemplo(l); setDeVerdade(true) }
      })
    return () => { vivo = false }
  }, [seg.id])

  const focar = (fn: Inserir) => { inserir.current = fn; setComAlvo(true) }

  const comChave = materiais.filter(m => m.chave)
  // Na prévia o material aparece pelo nome: o link de verdade só é gerado ao copiar a mensagem
  const vars = useMemo(
    () => variaveisDoLead({
      lead: exemplo, segmento: seg, vendedor: me?.primeiroNome ?? 'Vendedor', dia: '12/12', hora: '09:00',
      materiais: Object.fromEntries(materiais.filter(m => m.chave).map(m => [`material:${m.chave}`, `[link: ${m.titulo}]`])),
    }),
    [exemplo, seg, me, materiais],
  )
  const ordenados = [...passos].sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao)
  const avulsos = templates.filter(t => !t.step_id || !passos.some(p => p.id === t.step_id))

  async function adicionar(step: CrmCadenceStep | null) {
    const { data, error } = await supabase.from('crm_templates').insert({
      segmento_id: seg.id, step_id: step?.id ?? null, canal: step?.canal ?? 'whatsapp',
      titulo: step ? `${labelD(step.dia_offset)} · ${step.titulo}` : 'Nova mensagem', corpo: '',
      posicao: templates.filter(t => t.step_id === (step?.id ?? null)).length,
    }).select().single()
    if (error) { onErro('Erro ao criar mensagem: ' + error.message); return }
    onChange(cur => [...cur, data as CrmTemplate])
  }

  async function salvar(id: string, changes: Partial<CrmTemplate>) {
    const { error } = await supabase.from('crm_templates').update(changes).eq('id', id)
    if (error) { onErro('Erro ao salvar mensagem: ' + error.message); return }
    onChange(cur => cur.map(t => (t.id === id ? { ...t, ...changes } : t)))
  }

  async function excluir(id: string) {
    if (!confirm('Excluir esta mensagem?')) return
    await supabase.from('crm_templates').delete().eq('id', id)
    onChange(cur => cur.filter(t => t.id !== id))
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px] gap-4">
      <div className="space-y-4 min-w-0">
        {!seg.cadence_id && (
          <p className="text-amber-300 text-xs">Escolha a régua padrão do segmento para ver as mensagens de cada passo.</p>
        )}
        {ordenados.map(p => {
          const c = canalOf(p.canal)
          const doPasso = templates.filter(t => t.step_id === p.id).sort((a, b) => a.posicao - b.posicao)
          return (
            <div key={p.id} className="rounded-2xl border border-white/[0.07] bg-slate-900/40">
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-white/[0.05]">
                <span className="font-mono text-slate-400 text-xs w-10">{labelD(p.dia_offset)}</span>
                <c.Icon className="w-3.5 h-3.5" style={{ color: c.hex }} />
                <span className="text-white text-xs font-semibold flex-1 truncate">{p.titulo}</span>
                {p.somente_classes?.length ? <span className="text-indigo-300 text-[10px]">só classe {p.somente_classes.join('/')}</span> : null}
                {isAdmin && (
                  <button onClick={() => adicionar(p)} className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200">
                    <Plus className="w-3 h-3" /> mensagem
                  </button>
                )}
              </div>
              <div className="p-3 space-y-3">
                {doPasso.length === 0 && <p className="text-slate-600 text-[11px] px-1">Sem mensagem pronta para este passo.</p>}
                {doPasso.map(t => (
                  <CartaoTemplate key={t.id} t={t} vars={vars} isAdmin={isAdmin} onFocar={focar} onSalvar={c => salvar(t.id, c)} onExcluir={() => excluir(t.id)} />
                ))}
              </div>
            </div>
          )
        })}

        <div className="rounded-2xl border border-white/[0.07] bg-slate-900/40">
          <div className="flex items-center gap-2 px-4 py-2.5 border-b border-white/[0.05]">
            <span className="text-white text-xs font-semibold flex-1">Mensagens avulsas (confirmação de reunião etc.)</span>
            {isAdmin && (
              <button onClick={() => adicionar(null)} className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200">
                <Plus className="w-3 h-3" /> mensagem
              </button>
            )}
          </div>
          <div className="p-3 space-y-3">
            {avulsos.length === 0 && <p className="text-slate-600 text-[11px] px-1">Nenhuma.</p>}
            {avulsos.map(t => (
              <CartaoTemplate key={t.id} t={t} vars={vars} isAdmin={isAdmin} onFocar={focar} onSalvar={c => salvar(t.id, c)} onExcluir={() => excluir(t.id)} />
            ))}
          </div>
        </div>
      </div>

      {/* Variáveis + lead de exemplo */}
      <div className="space-y-4">
        <div className="rounded-2xl border border-white/[0.07] bg-slate-900/40 p-3 space-y-2">
          <p className={rotuloCls}><Eye className="inline w-3 h-3 mr-1" />Lead de exemplo</p>
          <p className="text-slate-500 text-[10px] -mt-1">{deVerdade ? 'Um lead deste segmento. Edite para testar.' : 'Dados fictícios. Edite para testar.'}</p>
          {(['tratamento', 'nome', 'empresa', 'area_atuacao', 'cidade'] as const).map(k => (
            <input key={k} className={inputCls} value={exemplo[k] ?? ''} placeholder={k}
              onChange={e => setExemplo(cur => ({ ...cur, [k]: e.target.value }))} />
          ))}
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-slate-900/40 p-3">
          <p className={rotuloCls}>Variáveis</p>
          {isAdmin && (
            <p className="text-slate-500 text-[10px] -mt-1 mb-2">
              {comAlvo ? 'Clique para inserir onde está o cursor.' : 'Clique numa mensagem e depois na variável para inserir.'}
            </p>
          )}
          <div className="space-y-1">
            {VARIAVEIS.map(v => (
              <button key={v.chave} type="button" disabled={!isAdmin || !comAlvo}
                onMouseDown={e => e.preventDefault()}
                onClick={() => inserir.current?.(`{{${v.chave}}}`)}
                className="block w-full text-left px-1.5 py-1 rounded-lg enabled:hover:bg-indigo-500/10 disabled:cursor-default transition-colors">
                <code className="text-indigo-300 text-[11px]">{`{{${v.chave}}}`}</code>
                <span className="block text-slate-500 text-[10px] leading-snug">{v.descricao}</span>
              </button>
            ))}
            {comChave.length > 0 && <p className="pt-2 text-[9px] font-mono uppercase tracking-[0.18em] text-fuchsia-300/70">Materiais</p>}
            {comChave.map(m => (
              <button key={m.id} type="button" disabled={!isAdmin || !comAlvo}
                onMouseDown={e => e.preventDefault()}
                onClick={() => inserir.current?.(`{{material:${m.chave}}}`)}
                className="block w-full text-left px-1.5 py-1 rounded-lg enabled:hover:bg-fuchsia-500/10 disabled:cursor-default transition-colors">
                <code className="text-fuchsia-300 text-[11px] break-all">{`{{material:${m.chave}}}`}</code>
                <span className="block text-slate-500 text-[10px] leading-snug">Link de 30 dias para {m.titulo}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function CartaoTemplate({ t, vars, isAdmin, onFocar, onSalvar, onExcluir }: {
  t: CrmTemplate; vars: Record<string, string>; isAdmin: boolean
  onFocar: (inserir: Inserir) => void
  onSalvar: (c: Partial<CrmTemplate>) => void; onExcluir: () => void
}) {
  const [titulo, setTitulo] = useState(t.titulo)
  const [corpo, setCorpo]   = useState(t.corpo)
  const area = useRef<HTMLTextAreaElement>(null)

  /** Insere o texto na posição do cursor e devolve o foco à mensagem. */
  function inserirNoCursor(texto: string) {
    const el = area.current
    if (!el) return
    const ini = el.selectionStart ?? el.value.length
    const fim = el.selectionEnd ?? ini
    setCorpo(el.value.slice(0, ini) + texto + el.value.slice(fim))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(ini + texto.length, ini + texto.length) })
  }
  const [obs, setObs]       = useState(t.observacao ?? '')
  const [canal, setCanal]   = useState<CrmCanal>(t.canal)
  const mudou = titulo !== t.titulo || corpo !== t.corpo || obs !== (t.observacao ?? '') || canal !== t.canal
  const previa = corpo.trim() ? renderizar(corpo, vars) : ''

  return (
    <div className="rounded-xl bg-white/[0.02] border border-white/[0.06] p-3 space-y-2">
      <div className="flex items-center gap-2">
        <input className={`${inputCls} flex-1`} value={titulo} disabled={!isAdmin} onChange={e => setTitulo(e.target.value)} />
        <select className={`${selectCls} w-32`} value={canal} disabled={!isAdmin} onChange={e => setCanal(e.target.value as CrmCanal)}>
          {canaisDisponiveis(true).map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        {isAdmin && (
          <button onClick={onExcluir} className="p-1.5 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></button>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        <div className="space-y-2 min-w-0">
          <textarea ref={area} rows={6} className={`${inputCls} resize-y font-mono text-[11px] leading-relaxed`} value={corpo} disabled={!isAdmin}
            placeholder="Texto da mensagem (vazio = só instrução, use a dica abaixo)" onChange={e => setCorpo(e.target.value)}
            onFocus={() => onFocar(inserirNoCursor)} />
          <input className={inputCls} value={obs} disabled={!isAdmin} placeholder="Dica de uso (ex.: não atendeu → mande áudio de 20s)"
            onChange={e => setObs(e.target.value)} />
        </div>
        <div className="px-3 py-2 rounded-lg bg-emerald-500/[0.05] border border-emerald-500/15 min-w-0">
          <p className="text-[9px] font-mono uppercase tracking-[0.18em] text-emerald-400/70 mb-1">Prévia</p>
          {previa
            ? <p className="text-slate-200 text-xs whitespace-pre-wrap break-words leading-relaxed">{previa}</p>
            : <p className="text-slate-500 text-[11px]">{obs.trim() || 'Sem texto: este passo é só uma instrução.'}</p>}
        </div>
      </div>
      {isAdmin && mudou && (
        <button onClick={() => onSalvar({ titulo: titulo.trim() || t.titulo, corpo, observacao: obs.trim() || null, canal })}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold">
          <Save className="w-3 h-3" /> Salvar
        </button>
      )}
    </div>
  )
}

// ── Planos ────────────────────────────────────────────────────────────────────

function Planos({ seg, isAdmin, planos, onChange, onErro }: {
  seg: CrmSegment; isAdmin: boolean; planos: CrmPlano[]
  onChange: React.Dispatch<React.SetStateAction<CrmPlano[]>>; onErro: (e: string) => void
}) {
  async function adicionar() {
    const { data, error } = await supabase.from('crm_planos').insert({
      segmento_id: seg.id, nome: 'Novo plano', posicao: planos.length,
    }).select().single()
    if (error) { onErro('Erro ao criar plano: ' + error.message); return }
    onChange(cur => [...cur, data as CrmPlano])
  }

  async function salvar(id: string, changes: Partial<CrmPlano>) {
    const { error } = await supabase.from('crm_planos').update(changes).eq('id', id)
    if (error) { onErro('Erro ao salvar plano: ' + error.message); return }
    onChange(cur => cur.map(p => (p.id === id ? { ...p, ...changes } : p)))
  }

  async function excluir(p: CrmPlano) {
    if (!confirm(`Excluir o plano "${p.nome}"?`)) return
    await supabase.from('crm_planos').delete().eq('id', p.id)
    onChange(cur => cur.filter(x => x.id !== p.id))
  }

  const ordenados = [...planos].sort((a, b) => a.posicao - b.posicao)

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {ordenados.map(p => <CartaoPlano key={p.id} p={p} isAdmin={isAdmin} onSalvar={c => salvar(p.id, c)} onExcluir={() => excluir(p)} />)}
      </div>
      {ordenados.length === 0 && <p className="text-slate-500 text-xs">Nenhum plano neste segmento.</p>}
      {isAdmin && (
        <button onClick={adicionar} className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200">
          <Plus className="w-3 h-3" /> Adicionar plano
        </button>
      )}
    </div>
  )
}

function CartaoPlano({ p, isAdmin, onSalvar, onExcluir }: {
  p: CrmPlano; isAdmin: boolean; onSalvar: (c: Partial<CrmPlano>) => void; onExcluir: () => void
}) {
  const [nome, setNome]   = useState(p.nome)
  const [impl, setImpl]   = useState(numToMask(Number(p.implantacao)))
  const [mens, setMens]   = useState(numToMask(Number(p.mensalidade)))
  const [inclui, setInclui] = useState(p.inclui ?? '')
  const [prazo, setPrazo] = useState(p.prazo_dias != null ? String(p.prazo_dias) : '')
  const mudou = nome !== p.nome || (parseBRL(impl) ?? 0) !== Number(p.implantacao) || (parseBRL(mens) ?? 0) !== Number(p.mensalidade)
    || inclui !== (p.inclui ?? '') || prazo !== (p.prazo_dias != null ? String(p.prazo_dias) : '')

  if (!isAdmin) {
    return (
      <div className="rounded-2xl bg-slate-900/60 border border-white/[0.07] p-4">
        <p className="text-white font-semibold text-sm">{p.nome}</p>
        <p className="text-emerald-300 text-lg font-bold mt-1">{fmtBRL(p.implantacao)} <span className="text-slate-500 text-xs font-normal">implantação</span></p>
        <p className="text-slate-200 text-sm">{fmtBRL(p.mensalidade)} <span className="text-slate-500 text-xs">/mês</span></p>
        {p.prazo_dias != null && <p className="text-slate-500 text-[11px] mt-1">no ar em {p.prazo_dias} dias</p>}
        {p.inclui && <p className="text-slate-300 text-xs mt-2 whitespace-pre-wrap">{p.inclui}</p>}
      </div>
    )
  }

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/[0.07] p-4 space-y-2">
      <div className="flex items-center gap-2">
        <input className={`${inputCls} font-semibold`} value={nome} onChange={e => setNome(e.target.value)} />
        <button onClick={onExcluir} className="p-1.5 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={rotuloCls}>Implantação</label>
          <input className={inputCls} value={impl} inputMode="numeric" onChange={e => setImpl(maskBRL(e.target.value))} placeholder="0,00" />
        </div>
        <div>
          <label className={rotuloCls}>Mensalidade</label>
          <input className={inputCls} value={mens} inputMode="numeric" onChange={e => setMens(maskBRL(e.target.value))} placeholder="0,00" />
        </div>
      </div>
      <div>
        <label className={rotuloCls}>Prazo (dias)</label>
        <input className={inputCls} value={prazo} inputMode="numeric" onChange={e => setPrazo(e.target.value.replace(/\D/g, ''))} placeholder="7" />
      </div>
      <div>
        <label className={rotuloCls}>O que inclui</label>
        <textarea rows={3} className={`${inputCls} resize-none`} value={inclui} onChange={e => setInclui(e.target.value)} />
      </div>
      {mudou && (
        <button onClick={() => onSalvar({
          nome: nome.trim() || p.nome, implantacao: parseBRL(impl) ?? 0, mensalidade: parseBRL(mens) ?? 0,
          inclui: inclui.trim() || null, prazo_dias: prazo ? Number(prazo) : null,
        })} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-semibold">
          <Save className="w-3 h-3" /> Salvar
        </button>
      )}
    </div>
  )
}

// ── Régua ─────────────────────────────────────────────────────────────────────

function Regua({ seg, isAdmin, cadencia, passos, onEditar }: {
  seg: CrmSegment; isAdmin: boolean; cadencia: CrmCadence | null; passos: CrmCadenceStep[]; onEditar: () => void
}) {
  if (!seg.cadence_id || !cadencia) {
    return <p className="text-slate-400 text-xs">Este segmento ainda não tem régua padrão. {isAdmin ? 'Escolha uma no cabeçalho acima.' : ''}</p>
  }
  // Mostra em que dia da semana cada toque cai com um disparo numa terça
  const terca = proximaTerca()
  const ordenados = [...passos].sort((a, b) => a.dia_offset - b.dia_offset || a.posicao - b.posicao)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <p className="text-white text-sm font-semibold flex-1">{cadencia.nome}
          {cadencia.descricao && <span className="text-slate-500 text-xs font-normal"> · {cadencia.descricao}</span>}
        </p>
        {isAdmin && (
          <button onClick={onEditar}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.07] text-slate-300 text-xs font-medium hover:text-white hover:border-white/20 transition-colors">
            <Repeat className="w-3.5 h-3.5" /> Editar régua
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {ordenados.map(p => {
          const c = canalOf(p.canal)
          return (
            <div key={p.id} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs">
              <span className="w-10 font-mono text-slate-400">{labelD(p.dia_offset)}</span>
              <span className="w-8 text-slate-500">{diaSemana(addDias(terca, p.dia_offset))}</span>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ring-1 text-[10px] font-semibold ${c.tone}`}>
                <c.Icon className="w-3 h-3" />{c.label}
              </span>
              <span className="text-slate-200 flex-1 truncate">{p.titulo}</span>
              {p.somente_classes?.length ? <span className="text-indigo-300 text-[10px]">só classe {p.somente_classes.join('/')}</span> : null}
            </div>
          )
        })}
      </div>
      <p className="text-slate-500 text-[11px]">Dia da semana considerando o disparo numa terça.</p>
    </div>
  )
}
