import { useState, useEffect, useRef } from 'react'
import { Plus, Pencil, Trash2, X, RefreshCw, Loader2, CheckCircle, PauseCircle, ChevronDown, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { maskBRL, parseBRL, numToMask, formatDate } from '../../lib/utils'
import type { Mensalidade, Client } from '../../lib/types'

const EMPTY: Omit<Mensalidade, 'id'> = {
  client_id: undefined, cliente_nome: '', descricao: '', valor: '',
  dia_vencimento: '', status: 'ativo', data_inicio: '',
}

const inputCls = `w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm
  placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60
  focus:border-indigo-500/40 transition-all hover:border-white/20`
const labelCls = 'block text-xs font-medium text-slate-300 mb-1.5'

function fromDB(r: Record<string, unknown>): Mensalidade {
  return {
    id: r.id as string,
    client_id: (r.client_id as string) || undefined,
    cliente_nome: (r.cliente_nome as string) ?? '',
    descricao: (r.descricao as string) ?? '',
    valor: numToMask(r.valor as number | null),
    dia_vencimento: String(r.dia_vencimento ?? ''),
    status: (r.status as 'ativo' | 'inativo') ?? 'ativo',
    data_inicio: (r.data_inicio as string) ?? '',
  }
}

// ── Seletor de Cliente ────────────────────────────────────────────────────────

function ClientSelect({ value, clienteNome, clients, onChange }: {
  value?: string; clienteNome: string
  clients: Client[]
  onChange: (id: string, nome: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ]       = useState('')
  const ref             = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function h(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    if (open) document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  const filtered = clients.filter(c => c.nome.toLowerCase().includes(q.toLowerCase()))
  const selected = clients.find(c => c.id === value)

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/60 transition-all hover:border-white/20 flex items-center justify-between">
        <span className={selected ? 'text-white' : 'text-slate-300'}>
          {selected ? selected.nome : clienteNome || 'Selecione o cliente…'}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-300 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full bg-slate-800 border border-white/10 rounded-xl shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-white/[0.07]">
            <input autoFocus value={q} onChange={e => setQ(e.target.value)}
              placeholder="Buscar cliente…"
              className="w-full px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white text-xs placeholder-slate-500 focus:outline-none" />
          </div>
          <div className="max-h-44 overflow-y-auto">
            {filtered.length === 0 && (
              <p className="px-4 py-3 text-slate-300 text-xs">Nenhum cliente encontrado</p>
            )}
            {filtered.map(c => (
              <button key={c.id} type="button"
                onClick={() => { onChange(c.id, c.nome); setOpen(false); setQ('') }}
                className={`w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-white/10 ${value === c.id ? 'text-indigo-300' : 'text-slate-300'}`}>
                <span className="block font-medium">{c.nome}</span>
                {c.telefone && <span className="text-slate-300 text-xs">{c.telefone}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Modal ─────────────────────────────────────────────────────────────────────

function MensalidadeModal({ initial, editing, clients, onSave, onClose }: {
  initial: Omit<Mensalidade, 'id'>; editing: boolean; clients: Client[]
  onSave: (d: Omit<Mensalidade, 'id'>) => Promise<void>; onClose: () => void
}) {
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof Omit<Mensalidade, 'id'>, v: string) => setForm(f => ({ ...f, [k]: v }))

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); await onSave(form); setSaving(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative my-auto w-full max-w-lg bg-slate-900 border border-white/[0.09] rounded-3xl shadow-2xl overflow-hidden animate-fade-in-up">
        <div className="flex items-center justify-between px-7 py-5 border-b border-white/[0.07]">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-violet-500/15 ring-1 ring-violet-500/25 flex items-center justify-center">
              <RefreshCw className="w-4 h-4 text-violet-400" />
            </div>
            <h2 className="text-white font-semibold text-base">{editing ? 'Editar Mensalidade' : 'Nova Mensalidade'}</h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.07] transition-colors"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={submit} className="px-7 py-6 space-y-4">
          {/* Cliente */}
          <div>
            <label className={labelCls}>Cliente *</label>
            <ClientSelect
              value={form.client_id}
              clienteNome={form.cliente_nome}
              clients={clients}
              onChange={(id, nome) => setForm(f => ({ ...f, client_id: id, cliente_nome: nome }))}
            />
          </div>
          {/* Descrição */}
          <div>
            <label className={labelCls}>Descrição *</label>
            <input className={inputCls} placeholder="Ex: Manutenção mensal" value={form.descricao} onChange={e => set('descricao', e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={labelCls}>Valor (R$)</label>
              <div className="relative"><span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-300 text-sm">R$</span>
                <input className={inputCls + ' pl-9'} placeholder="0,00" value={form.valor} onChange={e => set('valor', maskBRL(e.target.value))} inputMode="numeric" required /></div></div>
            <div><label className={labelCls}>Dia de Vencimento</label>
              <input type="number" min={1} max={31} className={inputCls} placeholder="Ex: 10" value={form.dia_vencimento} onChange={e => set('dia_vencimento', e.target.value)} required /></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div><label className={labelCls}>Data de Início</label>
              <input type="date" className={inputCls + ' cursor-pointer'} value={form.data_inicio} onChange={e => set('data_inicio', e.target.value)} style={{ colorScheme: 'dark' }} /></div>
            <div><label className={labelCls}>Status</label>
              <div className="flex gap-2 mt-1">
                {(['ativo', 'inativo'] as const).map(s => (
                  <button key={s} type="button" onClick={() => set('status', s)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-all ${form.status === s ? (s === 'ativo' ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-slate-500/20 border-slate-500/40 text-slate-300') : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/20'}`}>
                    {s === 'ativo' ? 'Ativo' : 'Inativo'}
                  </button>
                ))}
              </div></div>
          </div>
          <div className="flex gap-3 pt-1">
            <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-xl text-white text-sm font-semibold btn-shimmer shadow-lg shadow-indigo-500/25 disabled:opacity-60 hover:-translate-y-0.5 transition-all duration-300">
              {saving ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Salvando…</span> : editing ? 'Salvar' : 'Criar'}
            </button>
            <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl text-slate-300 text-sm bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] transition-colors">Cancelar</button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Mensalidades() {
  const [items, setItems]     = useState<Mensalidade[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [modal, setModal]     = useState(false)
  const [editId, setEditId]   = useState<string | null>(null)
  const [initial, setInitial] = useState<Omit<Mensalidade, 'id'>>(EMPTY)
  const [search, setSearch]   = useState('')
  const [statusFilter, setStatusFilter] = useState<'todas' | 'ativo' | 'inativo'>('todas')

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const [{ data: mens, error: e }, { data: cls }] = await Promise.all([
      supabase.from('mensalidades').select('*').order('cliente_nome'),
      supabase.from('clients').select('id,nome,telefone').order('nome'),
    ])
    if (e) setError('Erro ao carregar.')
    else {
      if (mens) setItems(mens.map(fromDB))
      if (cls)  setClients(cls as Client[])
    }
    setLoading(false)
  }

  async function handleSave(data: Omit<Mensalidade, 'id'>) {
    setError('')
    const payload = {
      client_id: data.client_id || null,
      cliente_nome: data.cliente_nome,
      descricao: data.descricao,
      valor: parseBRL(data.valor),
      dia_vencimento: parseInt(data.dia_vencimento),
      status: data.status,
      ...(data.data_inicio ? { data_inicio: data.data_inicio } : {}),
    }
    if (editId) {
      const { error } = await supabase.from('mensalidades').update(payload).eq('id', editId)
      if (error) { setError('Erro ao salvar.'); return }
      setItems(is => is.map(i => i.id === editId ? { ...data, id: editId } : i))
    } else {
      const { data: row, error } = await supabase.from('mensalidades').insert(payload).select().single()
      if (error || !row) { setError('Erro ao criar.'); return }
      setItems(is => [...is, fromDB(row)])
    }
    setModal(false)
  }

  async function del(id: string) {
    const { error } = await supabase.from('mensalidades').delete().eq('id', id)
    if (error) { setError('Erro ao excluir.'); return }
    setItems(is => is.filter(i => i.id !== id))
  }

  async function toggleStatus(item: Mensalidade) {
    const next = item.status === 'ativo' ? 'inativo' : 'ativo'
    const { error } = await supabase.from('mensalidades').update({ status: next }).eq('id', item.id)
    if (!error) setItems(is => is.map(i => i.id === item.id ? { ...i, status: next } : i))
  }

  const totalAtivo   = items.filter(i => i.status === 'ativo').reduce((s, i) => s + (parseBRL(i.valor) ?? 0), 0)
  const totalInativo = items.filter(i => i.status === 'inativo').reduce((s, i) => s + (parseBRL(i.valor) ?? 0), 0)
  const qtdAtivas    = items.filter(i => i.status === 'ativo').length
  const qtdInativas  = items.filter(i => i.status === 'inativo').length
  const filtered     = items
    .filter(i => statusFilter === 'todas' ? true : i.status === statusFilter)
    .filter(i => i.cliente_nome.toLowerCase().includes(search.toLowerCase()))

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-white font-bold text-xl">Mensalidades</h1>
          <p className="text-slate-300 text-sm mt-0.5">
            {loading
              ? 'Carregando…'
              : <>Recorrente mensal: <span className="text-emerald-400 font-semibold">R$ {numToMask(totalAtivo)}</span>
                  {qtdInativas > 0 && (
                    <span className="text-slate-400"> · {qtdInativas} pausada{qtdInativas === 1 ? '' : 's'} (R$ {numToMask(totalInativo)} fora do caixa)</span>
                  )}
                </>}
          </p>
        </div>
        <button onClick={() => { setInitial(EMPTY); setEditId(null); setModal(true) }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-white text-sm font-semibold btn-shimmer shadow-lg shadow-indigo-500/20 hover:-translate-y-0.5 transition-all duration-300">
          <Plus className="w-4 h-4" />Nova Mensalidade
        </button>
      </div>

      {/* Filtros de status */}
      <div className="flex flex-wrap gap-2 mb-4">
        {([
          ['todas',   'Todas',    items.length],
          ['ativo',   'Ativas',   qtdAtivas],
          ['inativo', 'Pausadas', qtdInativas],
        ] as const).map(([key, label, count]) => {
          const active = statusFilter === key
          return (
            <button key={key} onClick={() => setStatusFilter(key)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-all
                ${active
                  ? key === 'inativo'
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                    : 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/20'}`}>
              {label} <span className="opacity-70">· {count}</span>
            </button>
          )
        })}
      </div>
      {/* Busca */}
      <div className="relative mb-5">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar por nome…"
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm
                     placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60
                     focus:border-indigo-500/40 transition-all hover:border-white/20"
        />
        {search && (
          <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {error && <div className="mb-4 flex items-center gap-3 px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}<button onClick={() => setError('')} className="ml-auto"><X className="w-4 h-4" /></button></div>}
      {loading ? (
        <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 text-indigo-400 animate-spin" /></div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-48 text-center">
          <RefreshCw className="w-8 h-8 text-slate-300 mb-3" /><p className="text-slate-300 text-sm">Nenhuma mensalidade cadastrada</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(i => {
            const isAtivo = i.status === 'ativo'
            return (
              <div key={i.id}
                className={`group flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-4 rounded-2xl border transition-all
                  ${isAtivo
                    ? 'bg-slate-900/70 border-white/[0.07] hover:border-white/[0.13]'
                    : 'bg-slate-900/30 border-white/[0.04] hover:border-white/[0.10] opacity-70 hover:opacity-100'}`}>
                <div className={`shrink-0 w-1 h-10 rounded-full ${isAtivo ? 'bg-emerald-400' : 'bg-amber-400/60'}`} />
                <div className="flex-1 min-w-[180px]">
                  <p className="text-white text-sm font-medium truncate">{i.cliente_nome}</p>
                  <p className="text-slate-300 text-xs mt-0.5">
                    {i.descricao} · vence dia {i.dia_vencimento}
                    {i.data_inicio && ` · desde ${formatDate(i.data_inicio)}`}
                    {!isAtivo && <span className="ml-1.5 text-amber-300/90 font-medium">· fora do caixa</span>}
                  </p>
                </div>
                <p className={`font-semibold text-sm shrink-0 ml-auto ${isAtivo ? 'text-emerald-400' : 'text-slate-400 line-through decoration-slate-500/50'}`}>
                  R$ {i.valor}
                </p>
                <button
                  onClick={() => toggleStatus(i)}
                  title={isAtivo ? 'Pausar (não entra no fluxo de caixa)' : 'Reativar'}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all
                    ${isAtivo
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300 hover:bg-amber-500/25'}`}>
                  {isAtivo
                    ? <><CheckCircle className="w-3.5 h-3.5" />Ativa</>
                    : <><PauseCircle className="w-3.5 h-3.5" />Pausada</>}
                </button>
                <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <button onClick={() => { const { id, ...r } = i; setInitial(r); setEditId(id); setModal(true) }} className="p-1.5 rounded-lg text-slate-300 hover:text-indigo-300 hover:bg-indigo-500/10 transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                  <button onClick={() => del(i.id)} className="p-1.5 rounded-lg text-slate-300 hover:text-red-400 hover:bg-red-500/10 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {modal && <MensalidadeModal initial={initial} editing={!!editId} clients={clients} onSave={handleSave} onClose={() => setModal(false)} />}
    </>
  )
}
