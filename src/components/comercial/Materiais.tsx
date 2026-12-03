// Aba "Materiais" de Segmentos e o botão "Materiais" da tela Hoje / painel do lead.
// Admin sobe, edita e arquiva; operador vê, abre, baixa e copia o link.

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText, Presentation, Film, Image as ImageIcon, Sheet, Link2, File, Upload, Search, ExternalLink, Download,
  Copy, Check, Pencil, Archive, ArchiveRestore, Star, Loader2, X, Paperclip, Save, Library,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { CrmMaterialTipo, CrmProfile, CrmSegment, CrmSegmentMaterial, CrmTemplate } from '../../lib/types'
import { fmtDataBR } from '../crm/constants'
import {
  ACCEPT, TIPOS_MATERIAL, VALIDADES, VALIDADE_PADRAO, caminhoDoArquivo, chaveValida, fmtTamanho, limparCacheMateriais,
  linkDeEnvio, linkParaAbrir, materiaisAtivos, materiaisDisponivel, registrarEnvioMaterial, removerArquivo, subirArquivo,
  sugerirChave, tipoDoArquivo, tituloDoArquivo, traduzirErro, validarArquivo,
} from './materiaisApi'
import { MigrationPendente, Vazio, filtroCls, inputCls, rotuloCls, selectCls } from './ui'

const ICONE: Record<CrmMaterialTipo, { Icon: typeof FileText; cor: string }> = {
  pdf:          { Icon: FileText,     cor: 'text-rose-300 bg-rose-500/10 ring-rose-500/20' },
  apresentacao: { Icon: Presentation, cor: 'text-amber-300 bg-amber-500/10 ring-amber-500/20' },
  video:        { Icon: Film,         cor: 'text-sky-300 bg-sky-500/10 ring-sky-500/20' },
  imagem:       { Icon: ImageIcon,    cor: 'text-emerald-300 bg-emerald-500/10 ring-emerald-500/20' },
  planilha:     { Icon: Sheet,        cor: 'text-lime-300 bg-lime-500/10 ring-lime-500/20' },
  link:         { Icon: Link2,        cor: 'text-indigo-300 bg-indigo-500/10 ring-indigo-500/20' },
  outro:        { Icon: File,         cor: 'text-slate-300 bg-white/[0.05] ring-white/10' },
}

export function IconeMaterial({ tipo, tam = 'md' }: { tipo: CrmMaterialTipo; tam?: 'sm' | 'md' }) {
  const { Icon, cor } = ICONE[tipo] ?? ICONE.outro
  const box = tam === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-xl'
  return (
    <span className={`${box} ${cor} ring-1 flex items-center justify-center shrink-0`}>
      <Icon className={tam === 'sm' ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]'} />
    </span>
  )
}

/** Copia; se o navegador não deixar, devolve false (a tela mostra o link para copiar à mão). */
async function copiar(texto: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(texto); return true } catch { return false }
}

/** Abre uma aba já no clique (evita o bloqueio de pop-up) e manda para o link assinado quando ele chega. */
async function abrirEmNovaAba(gerar: () => Promise<string>) {
  const janela = window.open('', '_blank')
  try {
    const url = await gerar()
    if (janela) { janela.opener = null; janela.location.href = url } else window.open(url, '_blank', 'noopener')
  } catch (e) {
    janela?.close()
    throw e
  }
}

// ── Aba Materiais ─────────────────────────────────────────────────────────────

export function MateriaisDoSegmento({ seg, isAdmin, ok, materiais, templates, profiles, onChange, onRetry }: {
  seg: CrmSegment; isAdmin: boolean; ok: boolean
  /** Todos os materiais do segmento, arquivados inclusive. */
  materiais: CrmSegmentMaterial[]
  templates: CrmTemplate[]
  profiles: CrmProfile[]
  onChange: React.Dispatch<React.SetStateAction<CrmSegmentMaterial[]>>
  onRetry: () => void
}) {
  const [tipo, setTipo]         = useState<CrmMaterialTipo | ''>('')
  const [busca, setBusca]       = useState('')
  const [arquivados, setArquivados] = useState(false)
  const [subindo, setSubindo]   = useState(false)
  const [editando, setEditando] = useState<CrmSegmentMaterial | null>(null)
  const [erro, setErro]         = useState('')

  if (!ok) return <MigrationPendente arquivos={['051_comercial_materiais.sql']} onRetry={onRetry} />

  const ativos = materiais.filter(m => !m.arquivado)
  const q = busca.trim().toLowerCase()
  const lista = materiais
    .filter(m => (arquivados ? m.arquivado : !m.arquivado))
    .filter(m => !tipo || m.tipo === tipo)
    .filter(m => !q || m.titulo.toLowerCase().includes(q))
    .sort((a, b) => Number(b.principal) - Number(a.principal) || a.titulo.localeCompare(b.titulo))

  function usoEmMensagens(chave: string | null): number {
    if (!chave) return 0
    const re = new RegExp(`\\{\\{\\s*material:${chave}\\s*\\}\\}`, 'i')
    return templates.filter(t => re.test(t.corpo)).length
  }

  const autor = (id: string | null) => profiles.find(p => p.id === id)?.full_name?.trim() || '—'

  async function salvar(m: CrmSegmentMaterial, changes: Partial<CrmSegmentMaterial>): Promise<boolean> {
    setErro('')
    // "Principal" é um só por segmento: desmarca os outros antes
    if (changes.principal) {
      const outros = materiais.filter(x => x.id !== m.id && x.principal).map(x => x.id)
      if (outros.length) {
        const { error } = await supabase.from('crm_segment_materials').update({ principal: false }).in('id', outros)
        if (error) { setErro(traduzirErro(error.message)); return false }
      }
    }
    const { data, error } = await supabase.from('crm_segment_materials').update(changes).eq('id', m.id).select().single()
    if (error) { setErro(traduzirErro(error.message)); return false }
    limparCacheMateriais()
    onChange(cur => cur.map(x => {
      if (x.id === m.id) return data as CrmSegmentMaterial
      if (changes.principal && x.segmento_id === seg.id) return { ...x, principal: false }
      return x
    }))
    return true
  }

  async function arquivar(m: CrmSegmentMaterial, arquivar: boolean) {
    if (arquivar && !confirm(`Arquivar "${m.titulo}"? Some da lista, mas o arquivo continua guardado.`)) return
    await salvar(m, arquivar ? { arquivado: true, principal: false } : { arquivado: false })
  }

  return (
    <div className="space-y-3">
      {erro && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-300 text-xs">
          <span className="flex-1">{erro}</span>
          <button onClick={() => setErro('')}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className={`${inputCls} pl-8`} placeholder="Buscar pelo título" value={busca} onChange={e => setBusca(e.target.value)} />
        </div>
        <select className={filtroCls} value={tipo} onChange={e => setTipo(e.target.value as CrmMaterialTipo | '')}>
          <option value="">Todos os tipos</option>
          {TIPOS_MATERIAL.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-1.5 text-slate-400 text-xs cursor-pointer select-none">
          <input type="checkbox" className="accent-indigo-500" checked={arquivados} onChange={e => setArquivados(e.target.checked)} />
          Mostrar arquivados
        </label>
        {isAdmin && !subindo && (
          <button onClick={() => setSubindo(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold">
            <Upload className="w-3.5 h-3.5" /> Subir material
          </button>
        )}
      </div>

      {isAdmin && subindo && (
        <SubirMaterial seg={seg} ativos={ativos} onCancelar={() => setSubindo(false)}
          onSubiu={m => {
            limparCacheMateriais()
            onChange(cur => [...cur.map(x => (m.principal && x.segmento_id === seg.id ? { ...x, principal: false } : x)), m])
            setSubindo(false)
          }} />
      )}

      {lista.length === 0 ? (
        materiais.length === 0 || (!arquivados && ativos.length === 0) ? (
          <Vazio Icon={Library} titulo="Materiais"
            texto="Nenhum material ainda. Suba a apresentação da reunião, propostas e depoimentos para usar nas reuniões e nas mensagens." />
        ) : (
          <p className="text-slate-500 text-xs px-1 py-6 text-center">
            {arquivados ? 'Nenhum material arquivado.' : 'Nenhum material com esse filtro.'}
          </p>
        )
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {lista.map(m => (
            <CartaoMaterial key={m.id} m={m} isAdmin={isAdmin} autor={autor(m.user_id)} uso={usoEmMensagens(m.chave)}
              onEditar={() => setEditando(m)} onArquivar={a => arquivar(m, a)} onErro={setErro} />
          ))}
        </div>
      )}

      {editando && (
        <EditarMaterial m={editando} ativos={ativos} onFechar={() => setEditando(null)}
          onSalvar={async c => { if (await salvar(editando, c)) setEditando(null) }} />
      )}
    </div>
  )
}

function CartaoMaterial({ m, isAdmin, autor, uso, onEditar, onArquivar, onErro }: {
  m: CrmSegmentMaterial; isAdmin: boolean; autor: string; uso: number
  onEditar: () => void; onArquivar: (arquivar: boolean) => void; onErro: (e: string) => void
}) {
  const [dias, setDias]       = useState<number>(VALIDADE_PADRAO)
  const [copiando, setCopiando] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [manual, setManual]   = useState('')

  async function abrir(baixar: boolean) {
    try { await abrirEmNovaAba(() => linkParaAbrir(m, baixar)) } catch (e) { onErro((e as Error).message) }
  }

  async function copiarLink() {
    setCopiando(true); setManual('')
    try {
      const url = await linkDeEnvio(m, dias)
      if (await copiar(url)) { setCopiado(true); setTimeout(() => setCopiado(false), 2000) } else setManual(url)
    } catch (e) { onErro((e as Error).message) }
    setCopiando(false)
  }

  const btn = 'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors'

  return (
    <div className={`rounded-2xl border p-3.5 space-y-2.5 ${m.arquivado ? 'border-white/[0.05] bg-slate-900/20 opacity-70' : m.principal
      ? 'border-amber-500/25 bg-amber-500/[0.03]' : 'border-white/[0.07] bg-slate-900/40'}`}>
      <div className="flex items-start gap-3">
        <IconeMaterial tipo={m.tipo} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="text-white text-sm font-semibold truncate">{m.titulo}</p>
            {m.principal && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 ring-1 ring-amber-500/30 text-amber-200 text-[9px] font-semibold uppercase tracking-wide">
                <Star className="w-2.5 h-2.5" /> Principal
              </span>
            )}
            {m.arquivado && <span className="text-[9px] text-slate-500 uppercase tracking-wide">arquivado</span>}
          </div>
          {m.descricao && <p className="text-slate-400 text-[11px] leading-snug mt-0.5 line-clamp-2">{m.descricao}</p>}
          <p className="text-slate-500 text-[10px] mt-1 flex flex-wrap gap-x-2">
            {m.storage_path ? <span>{fmtTamanho(m.tamanho_bytes) || 'arquivo'}</span> : <span>link externo</span>}
            <span>· {autor} em {fmtDataBR(m.created_at)}</span>
            {m.chave && <code className="text-indigo-300/80">{`{{material:${m.chave}}}`}</code>}
            {m.chave && <span>· {uso === 0 ? 'em nenhuma mensagem' : `usado em ${uso} mensage${uso === 1 ? 'm' : 'ns'}`}</span>}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-white/[0.05]">
        <button className={btn} onClick={() => abrir(false)}><ExternalLink className="w-3 h-3" /> Abrir</button>
        {m.storage_path && <button className={btn} onClick={() => abrir(true)}><Download className="w-3 h-3" /> Baixar</button>}
        <span className="inline-flex items-center rounded-lg bg-white/[0.03] ring-1 ring-white/[0.06]">
          <button className={btn} onClick={copiarLink} disabled={copiando}>
            {copiando ? <Loader2 className="w-3 h-3 animate-spin" /> : copiado ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copiado ? 'Copiado' : 'Copiar link'}
          </button>
          {m.storage_path && (
            <select value={dias} onChange={e => setDias(Number(e.target.value))} title="Validade do link"
              className="bg-transparent text-slate-400 text-[10px] pr-1 focus:outline-none [&>option]:bg-slate-900 cursor-pointer">
              {VALIDADES.map(d => <option key={d} value={d}>{d} dias</option>)}
            </select>
          )}
        </span>
        {isAdmin && (
          <span className="ml-auto inline-flex gap-1">
            {!m.arquivado && <button className={btn} onClick={onEditar}><Pencil className="w-3 h-3" /> Editar</button>}
            <button className={btn} onClick={() => onArquivar(!m.arquivado)}>
              {m.arquivado ? <><ArchiveRestore className="w-3 h-3" /> Restaurar</> : <><Archive className="w-3 h-3" /> Arquivar</>}
            </button>
          </span>
        )}
      </div>
      {manual && (
        <div className="space-y-1">
          <p className="text-amber-300 text-[10px]">O navegador não deixou copiar. Selecione e copie:</p>
          <input readOnly className={inputCls} value={manual} onFocus={e => e.currentTarget.select()} autoFocus />
        </div>
      )}
    </div>
  )
}

// ── Subir ─────────────────────────────────────────────────────────────────────

function SubirMaterial({ seg, ativos, onSubiu, onCancelar }: {
  seg: CrmSegment; ativos: CrmSegmentMaterial[]
  onSubiu: (m: CrmSegmentMaterial) => void; onCancelar: () => void
}) {
  const [ehLink, setEhLink]       = useState(false)
  const [arquivo, setArquivo]     = useState<File | null>(null)
  const [url, setUrl]             = useState('')
  const [titulo, setTitulo]       = useState('')
  const [descricao, setDescricao] = useState('')
  const [chave, setChave]         = useState('')
  const [chaveMexida, setChaveMexida] = useState(false)
  const [tipo, setTipo]           = useState<CrmMaterialTipo>('pdf')
  const [principal, setPrincipal] = useState(ativos.length === 0)
  const [arrastando, setArrastando] = useState(false)
  const [progresso, setProgresso] = useState<number | null>(null)
  const [erro, setErro]           = useState('')
  const input = useRef<HTMLInputElement>(null)

  function mudarTitulo(t: string) {
    setTitulo(t)
    if (!chaveMexida) setChave(sugerirChave(t))
  }

  function escolher(f: File | undefined) {
    if (!f) return
    setErro('')
    const problema = validarArquivo(f)
    if (problema) { setErro(problema); return }
    setArquivo(f)
    setTipo(tipoDoArquivo(f.name))
    if (!titulo.trim()) mudarTitulo(tituloDoArquivo(f.name))
  }

  const chaveEmUso = !!chave && ativos.some(m => m.chave === chave)
  const podeSalvar = titulo.trim() && (ehLink ? /^https?:\/\/\S+$/i.test(url.trim()) : !!arquivo)
    && (!chave || chaveValida(chave)) && !chaveEmUso && progresso === null

  async function salvar() {
    if (!podeSalvar) return
    setErro('')
    let path: string | null = null
    let subiu = false
    try {
      if (!ehLink && arquivo) {
        path = caminhoDoArquivo(seg.id, arquivo.name)
        setProgresso(0)
        await subirArquivo(path, arquivo, setProgresso)
        subiu = true
      }
      if (principal) {
        const outros = ativos.filter(m => m.principal).map(m => m.id)
        if (outros.length) await supabase.from('crm_segment_materials').update({ principal: false }).in('id', outros)
      }
      const { data, error } = await supabase.from('crm_segment_materials').insert({
        segmento_id: seg.id, titulo: titulo.trim(), descricao: descricao.trim() || null,
        tipo: ehLink ? 'link' : tipo, chave: chave || null, principal,
        storage_path: path, url_externa: ehLink ? url.trim() : null,
        nome_arquivo: arquivo && !ehLink ? arquivo.name : null,
        mime: arquivo && !ehLink ? (arquivo.type || null) : null,
        tamanho_bytes: arquivo && !ehLink ? arquivo.size : null,
      }).select().single()
      if (error) throw new Error(traduzirErro(error.message))
      onSubiu(data as CrmSegmentMaterial)
    } catch (e) {
      // Subiu o arquivo mas não gravou a linha: não deixa arquivo órfão no bucket
      if (path && subiu) await removerArquivo(path).catch(() => undefined)
      setErro((e as Error).message)
      setProgresso(null)
    }
  }

  return (
    <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/[0.04] p-4 space-y-3">
      <div className="flex items-center gap-2">
        <p className="text-white text-sm font-semibold flex-1">Subir material para {seg.nome}</p>
        <label className="inline-flex items-center gap-1.5 text-slate-300 text-xs cursor-pointer select-none">
          <input type="checkbox" className="accent-indigo-500" checked={ehLink} disabled={progresso !== null}
            onChange={e => { setEhLink(e.target.checked); setErro('') }} />
          É um link
        </label>
        <button onClick={onCancelar} disabled={progresso !== null} className="p-1 rounded-lg text-slate-500 hover:text-white"><X className="w-4 h-4" /></button>
      </div>

      {ehLink ? (
        <div>
          <label className={rotuloCls}>Link</label>
          <input className={inputCls} placeholder="https://… (deck no Claude, reel do Instagram, vídeo no YouTube)" value={url}
            onChange={e => setUrl(e.target.value)} />
        </div>
      ) : (
        <div
          onDragOver={e => { e.preventDefault(); setArrastando(true) }}
          onDragLeave={() => setArrastando(false)}
          onDrop={e => { e.preventDefault(); setArrastando(false); escolher(e.dataTransfer.files[0]) }}
          onClick={() => progresso === null && input.current?.click()}
          className={`rounded-xl border-2 border-dashed px-4 py-6 text-center cursor-pointer transition-colors
            ${arrastando ? 'border-indigo-400 bg-indigo-500/10' : 'border-white/10 hover:border-white/20'}`}>
          <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={e => { escolher(e.target.files?.[0]); e.target.value = '' }} />
          {arquivo ? (
            <div className="flex items-center justify-center gap-2.5">
              <IconeMaterial tipo={tipo} tam="sm" />
              <span className="text-slate-200 text-xs truncate max-w-[260px]">{arquivo.name}</span>
              <span className="text-slate-500 text-[11px]">{fmtTamanho(arquivo.size)}</span>
            </div>
          ) : (
            <>
              <Upload className="w-5 h-5 text-slate-500 mx-auto mb-1.5" />
              <p className="text-slate-300 text-xs">Arraste o arquivo aqui ou clique para escolher</p>
              <p className="text-slate-500 text-[10px] mt-0.5">PDF, PPTX, DOCX, XLSX, PNG, JPG, WEBP ou MP4 · até 50 MB</p>
            </>
          )}
          {progresso !== null && (
            <div className="mt-3 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div className="h-full bg-indigo-400 transition-all" style={{ width: `${progresso}%` }} />
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={rotuloCls}>Título</label>
          <input className={inputCls} value={titulo} placeholder="Apresentação de reunião" onChange={e => mudarTitulo(e.target.value)} />
        </div>
        <div>
          <label className={rotuloCls}>Chave (para as mensagens)</label>
          <input className={`${inputCls} font-mono`} value={chave} placeholder="apresentacao"
            onChange={e => { setChaveMexida(true); setChave(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_')) }} />
          <p className={`text-[10px] mt-1 ${chaveEmUso ? 'text-amber-300' : 'text-slate-500'}`}>
            {chaveEmUso ? 'Já existe um material ativo com essa chave.' : chave ? `Use {{material:${chave}}} na mensagem.` : 'Opcional.'}
          </p>
        </div>
        {!ehLink && (
          <div>
            <label className={rotuloCls}>Tipo</label>
            <select className={selectCls} value={tipo} onChange={e => setTipo(e.target.value as CrmMaterialTipo)}>
              {TIPOS_MATERIAL.filter(t => t.key !== 'link').map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
        )}
        <div className={ehLink ? 'sm:col-span-2' : ''}>
          <label className={rotuloCls}>Quando usar</label>
          <input className={inputCls} value={descricao} placeholder="Ex.: mostrar na reunião e mandar depois" onChange={e => setDescricao(e.target.value)} />
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <label className="inline-flex items-center gap-1.5 text-slate-300 text-xs cursor-pointer select-none">
          <input type="checkbox" className="accent-amber-500" checked={principal} onChange={e => setPrincipal(e.target.checked)} />
          Material principal do segmento
        </label>
        {erro && <p className="text-red-300 text-xs flex-1">{erro}</p>}
        <button onClick={salvar} disabled={!podeSalvar}
          className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold">
          {progresso !== null ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> {progresso < 100 ? `Subindo ${progresso}%` : 'Salvando'}</>
            : <><Save className="w-3.5 h-3.5" /> Salvar</>}
        </button>
      </div>
    </div>
  )
}

// ── Editar ────────────────────────────────────────────────────────────────────

function EditarMaterial({ m, ativos, onSalvar, onFechar }: {
  m: CrmSegmentMaterial; ativos: CrmSegmentMaterial[]
  onSalvar: (c: Partial<CrmSegmentMaterial>) => Promise<void>; onFechar: () => void
}) {
  const [titulo, setTitulo]       = useState(m.titulo)
  const [descricao, setDescricao] = useState(m.descricao ?? '')
  const [chave, setChave]         = useState(m.chave ?? '')
  const [principal, setPrincipal] = useState(m.principal)
  const [salvando, setSalvando]   = useState(false)

  const chaveEmUso = !!chave && ativos.some(x => x.id !== m.id && x.chave === chave)
  const pode = titulo.trim() && (!chave || chaveValida(chave)) && !chaveEmUso && !salvando

  async function salvar() {
    setSalvando(true)
    await onSalvar({ titulo: titulo.trim(), descricao: descricao.trim() || null, chave: chave || null, principal })
    setSalvando(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={onFechar}>
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-5 space-y-3" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <IconeMaterial tipo={m.tipo} tam="sm" />
          <p className="text-white text-sm font-semibold flex-1">Editar material</p>
          <button onClick={onFechar} className="p-1 rounded-lg text-slate-500 hover:text-white"><X className="w-4 h-4" /></button>
        </div>
        <div>
          <label className={rotuloCls}>Título</label>
          <input className={inputCls} value={titulo} onChange={e => setTitulo(e.target.value)} />
        </div>
        <div>
          <label className={rotuloCls}>Quando usar</label>
          <textarea rows={2} className={`${inputCls} resize-none`} value={descricao} onChange={e => setDescricao(e.target.value)} />
        </div>
        <div>
          <label className={rotuloCls}>Chave</label>
          <input className={`${inputCls} font-mono`} value={chave} placeholder={sugerirChave(titulo)}
            onChange={e => setChave(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))} />
          <p className={`text-[10px] mt-1 ${chaveEmUso ? 'text-amber-300' : 'text-slate-500'}`}>
            {chaveEmUso ? 'Já existe um material ativo com essa chave.'
              : m.chave && chave !== m.chave ? `Mensagens com {{material:${m.chave}}} vão mostrar o aviso de material faltando.` : 'Só minúsculas, números e _.'}
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 text-slate-300 text-xs cursor-pointer select-none">
          <input type="checkbox" className="accent-amber-500" checked={principal} onChange={e => setPrincipal(e.target.checked)} />
          Material principal do segmento
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onFechar} className="px-3 py-2 rounded-xl text-slate-400 hover:text-white text-xs">Cancelar</button>
          <button onClick={salvar} disabled={!pode}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-xs font-semibold">
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Salvar
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Botão "Materiais" (Hoje e painel do lead) ────────────────────────────────

/** Lista os materiais do segmento do lead; clicar copia o link de envio e registra no histórico. */
export function BotaoMateriais({ segmentoId, leadId, autor, onRegistrado, className }: {
  segmentoId: string | null | undefined
  leadId: string
  autor: string | null
  onRegistrado?: () => void
  className?: string
}) {
  const [lista, setLista]     = useState<CrmSegmentMaterial[] | null>(null)
  const [aberto, setAberto]   = useState(false)
  const [dias, setDias]       = useState<number>(VALIDADE_PADRAO)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [copiado, setCopiado] = useState<string | null>(null)
  const [manual, setManual]   = useState('')
  const [erro, setErro]       = useState('')
  const caixa = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let vivo = true
    setLista(null)
    if (!segmentoId) return
    materiaisDisponivel().then(ok => (ok ? materiaisAtivos(segmentoId) : [])).then(l => { if (vivo) setLista(l) })
    return () => { vivo = false }
  }, [segmentoId])

  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false) }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])

  const ordenada = useMemo(() => [...(lista ?? [])].sort((a, b) => Number(b.principal) - Number(a.principal)), [lista])
  if (!segmentoId || !lista || lista.length === 0) return null

  async function enviar(m: CrmSegmentMaterial) {
    setOcupado(m.id); setErro(''); setManual('')
    try {
      const url = await linkDeEnvio(m, dias)
      if (await copiar(url)) { setCopiado(m.id); setTimeout(() => setCopiado(c => (c === m.id ? null : c)), 2000) } else setManual(url)
      await registrarEnvioMaterial(leadId, m, autor, dias)
      onRegistrado?.()
    } catch (e) { setErro((e as Error).message) }
    setOcupado(null)
  }

  return (
    <div ref={caixa} className="relative inline-block">
      <button type="button" onClick={() => setAberto(a => !a)}
        className={className ?? 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-fuchsia-500/10 ring-1 ring-fuchsia-500/25 text-fuchsia-200 hover:bg-fuchsia-500/20 text-xs font-medium transition-colors'}>
        <Paperclip className="w-3.5 h-3.5" /> Materiais
      </button>
      {aberto && (
        <div className="absolute z-40 mt-1.5 right-0 w-72 max-w-[calc(100vw-2rem)] max-h-[60vh] overflow-y-auto rounded-xl border border-white/10 bg-slate-900 shadow-2xl p-2 space-y-1">
          <div className="flex items-center justify-between px-1.5 pb-1">
            <p className="text-slate-400 text-[10px]">Clique para copiar o link e colar no WhatsApp</p>
            <select value={dias} onChange={e => setDias(Number(e.target.value))} title="Validade do link"
              className="bg-transparent text-slate-400 text-[10px] focus:outline-none [&>option]:bg-slate-900 cursor-pointer">
              {VALIDADES.map(d => <option key={d} value={d}>{d} dias</option>)}
            </select>
          </div>
          {ordenada.map(m => (
            <button key={m.id} type="button" onClick={() => enviar(m)} disabled={!!ocupado}
              className="w-full flex items-center gap-2 px-1.5 py-1.5 rounded-lg hover:bg-white/[0.05] text-left disabled:opacity-60">
              <IconeMaterial tipo={m.tipo} tam="sm" />
              <span className="flex-1 min-w-0">
                <span className="block text-slate-200 text-xs truncate">{m.titulo}</span>
                {m.principal && <span className="block text-amber-300/80 text-[9px] uppercase tracking-wide">principal</span>}
              </span>
              {ocupado === m.id ? <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin" />
                : copiado === m.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
            </button>
          ))}
          {manual && (
            <div className="px-1.5 pt-1 space-y-1">
              <p className="text-amber-300 text-[10px]">O navegador não deixou copiar. Selecione e copie:</p>
              <input readOnly className={inputCls} value={manual} onFocus={e => e.currentTarget.select()} autoFocus />
            </div>
          )}
          {erro && <p className="px-1.5 text-red-300 text-[10px]">{erro}</p>}
        </div>
      )}
    </div>
  )
}
