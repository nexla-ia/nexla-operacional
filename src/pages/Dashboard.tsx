import { useCallback, useEffect, useState } from 'react'
import {
  LogOut, Menu, LayoutGrid, FolderKanban, ChevronDown,
  Users, UserCog, CalendarDays, Receipt, RefreshCw, ArrowDownCircle, MessageCircle,
  LayoutDashboard, AlertTriangle, Wallet, FileText, Activity, Heart, Lock, Clock, Target, Star, Radar,
  CalendarCheck, Layers, Shapes, GitMerge, Gauge, BarChart3, Search, BookOpen, Settings, Briefcase, Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { signOut } from '../lib/auth'
import { supabase } from '../lib/supabase'
import LogoIcon from '../components/LogoIcon'
import KanbanBoard from '../components/KanbanBoard'
import Projects from '../components/Projects'
import Clientes from '../components/cadastros/Clientes'
import Usuarios from '../components/cadastros/Usuarios'
import Financeiro from '../components/cadastros/Financeiro'
import Calendario from '../components/cadastros/Calendario'
import Despesas from '../components/cadastros/Despesas'
import Mensalidades from '../components/cadastros/Mensalidades'
import EntradasProjetos from '../components/cadastros/EntradasProjetos'
import Cobranca from '../components/Cobranca'
import Propostas from '../components/Propostas'
import FluxoCaixa from '../components/FluxoCaixa'
import NPS from '../components/NPS'
import Acessos from '../components/Acessos'
import Ponto from '../components/Ponto'
import DashboardHome from '../components/DashboardHome'
import CRM from '../components/crm/CRM'
import Hoje from '../components/comercial/Hoje'
import Lotes from '../components/comercial/Lotes'
import Segmentos from '../components/comercial/Segmentos'
import PainelComercial from '../components/comercial/Painel'
import DesempenhoComercial from '../components/comercial/Desempenho'
import Buscador from '../components/comercial/Buscador'
import ComoFunciona from '../components/comercial/ComoFunciona'
import ErrosN8n from '../components/ErrosN8n'
import SushiTime from '../components/SushiTime'
import RadarEditais from '../components/RadarEditais'
import Configuracoes from '../components/Configuracoes'
import type { User } from '@supabase/supabase-js'
import type { Project, Client } from '../lib/types'

// ── Nav types ─────────────────────────────────────────────────────────────────

interface NavLeaf {
  type:  'leaf'
  id:    string
  label: string
  icon:  LucideIcon
}

interface NavGroup {
  type:     'group'
  id:       string
  label:    string
  icon:     LucideIcon
  children: NavLeaf[]
}

type NavItem = NavLeaf | NavGroup

// ── Nav structure ─────────────────────────────────────────────────────────────

const COMO_FUNCIONA = 'com-como-funciona'

// Módulo Comercial: a operação de prospecção em lote + o CRM (Pipeline)
// O Buscador só aparece para admin ou para quem tem a tela 'com-buscador' (crm_pode_buscar).
const grupoComercial = (comBuscador: boolean): NavGroup => ({
  type: 'group', id: 'grp-comercial', label: 'Comercial', icon: Target,
  children: [
    { type: 'leaf', id: 'com-painel',    label: 'Painel',    icon: Gauge         },
    { type: 'leaf', id: 'com-hoje',      label: 'Hoje',      icon: CalendarCheck },
    { type: 'leaf', id: 'com-lotes',     label: 'Lotes',     icon: Layers        },
    ...(comBuscador ? [{ type: 'leaf' as const, id: 'com-buscador', label: 'Buscador', icon: Search }] : []),
    { type: 'leaf', id: 'crm',           label: 'Pipeline',  icon: GitMerge      },
    { type: 'leaf', id: 'com-segmentos', label: 'Segmentos', icon: Shapes        },
    { type: 'leaf', id: 'com-desempenho', label: 'Desempenho', icon: BarChart3   },
    // Abre um modal, não é uma tela (ver selectLeaf)
    { type: 'leaf', id: COMO_FUNCIONA,   label: 'Como funciona', icon: BookOpen  },
  ],
})
const COMERCIAL = grupoComercial(true)

const NAV: NavItem[] = [
  { type: 'leaf', id: 'dashboard',  label: 'Dashboard',   icon: LayoutDashboard },
  COMERCIAL,
  {
    type: 'group', id: 'grp-projetos', label: 'Projetos', icon: FolderKanban,
    children: [
      { type: 'leaf', id: 'projetos',  label: 'Projetos',  icon: FolderKanban },
      { type: 'leaf', id: 'propostas', label: 'Propostas', icon: FileText     },
      { type: 'leaf', id: 'kanban',    label: 'Kanban',    icon: LayoutGrid   },
      { type: 'leaf', id: 'erros-n8n', label: 'Erros N8N', icon: AlertTriangle },
    ],
  },
  {
    type: 'group', id: 'grp-operacao', label: 'Operação', icon: Briefcase,
    children: [
      { type: 'leaf', id: 'calendario', label: 'Calendários', icon: CalendarDays },
      { type: 'leaf', id: 'ponto',      label: 'Ponto',       icon: Clock        },
      { type: 'leaf', id: 'nps',        label: 'NPS',         icon: Heart        },
      { type: 'leaf', id: 'acessos',    label: 'Acessos',     icon: Lock         },
    ],
  },
  {
    type: 'group', id: 'cadastros', label: 'Cadastros', icon: Users,
    children: [
      { type: 'leaf', id: 'clientes', label: 'Clientes', icon: Users   },
      { type: 'leaf', id: 'usuarios', label: 'Usuários', icon: UserCog },
    ],
  },
  {
    type: 'group', id: 'financeiro', label: 'Financeiro', icon: Wallet,
    children: [
      { type: 'leaf', id: 'fluxo-caixa',  label: 'Fluxo de Caixa',       icon: Activity        },
      { type: 'leaf', id: 'despesas',     label: 'Despesas',             icon: Receipt         },
      { type: 'leaf', id: 'mensalidades', label: 'Mensalidades',         icon: RefreshCw       },
      { type: 'leaf', id: 'entradas',     label: 'Entradas de Projetos', icon: ArrowDownCircle },
      { type: 'leaf', id: 'cobranca',     label: 'Cobranças',            icon: MessageCircle   },
    ],
  },
]

// Só admin: cotação do dólar, limite do Buscador e usuários do gestor IA. Fica fixo no rodapé do menu.
const CONFIGURACOES: NavLeaf = { type: 'leaf', id: 'configuracoes', label: 'Configurações', icon: Settings }

const SECTION_LABELS: Record<string, string> = {
  dashboard: 'Dashboard', crm: 'Comercial · Pipeline', 'com-hoje': 'Comercial · Hoje',
  'com-lotes': 'Comercial · Lotes', 'com-segmentos': 'Comercial · Segmentos',
  'com-painel': 'Comercial · Painel', 'com-desempenho': 'Comercial · Desempenho', 'com-buscador': 'Comercial · Buscador', projetos: 'Projetos', propostas: 'Propostas', calendario: 'Calendários',
  kanban: 'Kanban', 'erros-n8n': 'Erros N8N', nps: 'NPS', acessos: 'Acessos', ponto: 'Ponto',
  sushi_time: 'Sushi Time', radar_editais: 'Radar de Editais',
  clientes: 'Clientes', usuarios: 'Usuários',
  'fluxo-caixa': 'Fluxo de Caixa',
  despesas: 'Despesas', mensalidades: 'Mensalidades',
  entradas: 'Entradas de Projetos', cobranca: 'Cobranças', configuracoes: 'Configurações',
}

// ── Component ─────────────────────────────────────────────────────────────────

let _audioCtx: AudioContext | null = null

function playAlert() {
  try {
    if (!_audioCtx) _audioCtx = new AudioContext()
    const ctx = _audioCtx

    const doPlay = () => {
      const t = ctx.currentTime
      ;[
        { freq: 880, start: 0,    dur: 0.12 },
        { freq: 660, start: 0.15, dur: 0.12 },
        { freq: 880, start: 0.30, dur: 0.18 },
      ].forEach(({ freq, start, dur }) => {
        const osc  = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.connect(gain); gain.connect(ctx.destination)
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, t + start)
        gain.gain.setValueAtTime(0.25, t + start)
        gain.gain.exponentialRampToValueAtTime(0.001, t + start + dur)
        osc.start(t + start); osc.stop(t + start + dur)
      })
    }

    if (ctx.state === 'suspended') ctx.resume().then(doPlay)
    else doPlay()
  } catch { /* navegador sem suporte */ }
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [user, setUser]                   = useState<User | null>(null)
  const [role, setRole]                   = useState<'admin' | 'operator' | null>(null)
  const [profileName, setProfileName]     = useState('')
  const [avatarFailed, setAvatarFailed]   = useState(false)
  // Telas restritas a usuários específicos (nexla_tela_acesso)
  const [hasSushi, setHasSushi]           = useState(false)
  const [hasRadar, setHasRadar]           = useState(false)
  const [hasBuscador, setHasBuscador]     = useState(false)
  // Lead a abrir no Pipeline (ex.: selo "No CRM" do Buscador)
  const [pendingLeadId, setPendingLeadId] = useState<string | null>(null)
  const limparLeadPendente = useCallback(() => setPendingLeadId(null), [])
  // Abrir a importação de planilha no Pipeline (tela vazia de Lotes)
  const [pendingImportar, setPendingImportar] = useState(false)
  const limparImportar = useCallback(() => setPendingImportar(false), [])
  const [comoFunciona, setComoFunciona]   = useState(false)
  const [activeSection, setActiveSection] = useState('dashboard')
  const [sidebarOpen, setSidebarOpen]     = useState(false)
  const [openGroups, setOpenGroups]       = useState<Set<string>>(new Set([COMERCIAL.id]))
  const [pendingKanbanTask, setPendingKanbanTask] = useState<{ title: string; subtitle?: string; project_id?: string } | null>(null)
  const [pendingProjectClient, setPendingProjectClient] = useState<Client | null>(null)
  const [unreadErrors, setUnreadErrors]   = useState(0)

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) { navigate('/'); return }
      setUser(data.user)
      const { data: profile } = await supabase
        .from('nexla_profiles')
        .select('role, full_name')
        .eq('id', data.user.id)
        .maybeSingle()
      // Conta de outro sistema (auth compartilhado) sem cadastro na Nexla: expulsa.
      if (!profile) { await signOut(); navigate('/', { replace: true }); return }
      const r = profile.role as 'admin' | 'operator'
      setProfileName((profile.full_name as string | null)?.trim() ?? '')
      const { data: sushi } = await supabase.rpc('nexla_tem_tela', { p_tela: 'sushi_time' })
      setHasSushi(sushi === true)
      const { data: radar } = await supabase.rpc('nexla_tem_tela', { p_tela: 'radar_editais' })
      setHasRadar(radar === true)
      const { data: buscador, error: errBuscador } = await supabase.rpc('crm_pode_buscar')
      setHasBuscador(!errBuscador && buscador === true)
      setRole(r)
      if (r === 'operator') setActiveSection('crm')
    })
  }, [navigate])

  // Atualiza título da aba com contagem de erros
  useEffect(() => {
    if (unreadErrors > 0)
      document.title = `(${unreadErrors}) Nexla Operacional`
    else
      document.title = 'Nexla Operacional'
  }, [unreadErrors])

  // Realtime: badge + som ao chegar novo erro n8n (só admin — o operador não vê a tela)
  useEffect(() => {
    if (role !== 'admin') { setUnreadErrors(0); return }

    // contagem inicial de erros abertos
    supabase.from('n8n_errors').select('id', { count: 'exact', head: true })
      .eq('resolved', false)
      .then(({ count }) => setUnreadErrors(count ?? 0))

    const ch = supabase.channel('dashboard_n8n_badge')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'n8n_errors' }, () => {
        setUnreadErrors(n => n + 1)
        playAlert()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'n8n_errors' }, payload => {
        if (payload.new.resolved) setUnreadErrors(n => Math.max(0, n - 1))
      })
      .subscribe()

    return () => { supabase.removeChannel(ch) }
  }, [role])

  async function handleLogout() { await signOut(); navigate('/') }

  function handleClientCreated(client: Client) {
    setPendingProjectClient(client)
    setActiveSection('projetos')
  }

  function handleProjectCreated(project: Project) {
    if (!project.client_id) return
    setPendingKanbanTask({
      title:      project.nome_projeto,
      subtitle:   project.nome_cliente || undefined,
      project_id: project.id,
    })
  }

  function toggleGroup(id: string) {
    setOpenGroups(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  }

  function selectLeaf(id: string) {
    if (id === COMO_FUNCIONA) { setComoFunciona(true); setSidebarOpen(false); return }
    setActiveSection(id)
    setSidebarOpen(false)
    if (id === 'erros-n8n') setUnreadErrors(0)
  }

  const podeBuscar = role === 'admin' || hasBuscador

  /** Navegação entre telas a partir de dentro delas (estado vazio, guia, Como funciona). */
  function irPara(secao: string, opcoes?: { importar?: boolean }) {
    if (opcoes?.importar) setPendingImportar(true)
    selectLeaf(secao)
  }

  const OPERATOR_NAV: NavItem[] = [
    grupoComercial(hasBuscador),
    {
      type: 'group', id: 'grp-operacao', label: 'Operação', icon: Briefcase,
      children: [
        { type: 'leaf', id: 'calendario', label: 'Calendários', icon: CalendarDays },
        { type: 'leaf', id: 'ponto',      label: 'Ponto',       icon: Clock        },
        { type: 'leaf', id: 'kanban',     label: 'Kanban',      icon: LayoutGrid   },
        { type: 'leaf', id: 'clientes',   label: 'Clientes',    icon: Users        },
      ],
    },
  ]
  const SUSHI_LEAF: NavLeaf = { type: 'leaf', id: 'sushi_time', label: 'Sushi Time', icon: Star }
  const RADAR_LEAF: NavLeaf = { type: 'leaf', id: 'radar_editais', label: 'Radar de Editais', icon: Radar }
  // Telas extras liberadas por usuário (nexla_tela_acesso): agrupadas em "Extras"
  const extras: NavLeaf[] = [...(hasSushi ? [SUSHI_LEAF] : []), ...(hasRadar ? [RADAR_LEAF] : [])]
  const extraNav: NavItem[] = extras.length
    ? [{ type: 'group', id: 'grp-extras', label: 'Extras', icon: Sparkles, children: extras }]
    : []
  const operatorNav: NavItem[] = [...OPERATOR_NAV, ...extraNav]
  const operatorIds = operatorNav.flatMap(i => (i.type === 'leaf' ? [i.id] : i.children.map(c => c.id)))
  const visibleNav: NavItem[] = role === 'operator' ? operatorNav : [...NAV, ...extraNav]

  // Operador só renderiza o que está no menu dele — sem isso, uma seção antiga
  // no estado (ou um atalho interno) abriria uma tela sem acesso.
  const section = role === 'operator' && !operatorIds.includes(activeSection)
    ? 'crm'
    : activeSection

  // Nome e foto: perfil da Nexla primeiro, depois os metadados da conta
  // (login com Google traz full_name/name e avatar_url/picture).
  const meta        = (user?.user_metadata ?? {}) as Record<string, unknown>
  const metaStr     = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string).trim() : '')
  const displayName = profileName || metaStr('full_name') || metaStr('name')
  const avatarUrl   = metaStr('avatar_url') || metaStr('picture')
  const userInitials = displayName
    ? displayName.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
    : user?.email ? user.email.slice(0, 2).toUpperCase() : '??'

  const leafCls = (id: string, filho = false) => `
    relative w-full flex items-center gap-2.5 rounded-xl text-sm font-medium
    ${filho ? 'px-2.5 py-2' : 'px-3 py-2.5 gap-3'}
    transition-all duration-150
    ${section === id
      ? 'nav-active bg-indigo-500/10 text-indigo-300'
      : 'text-slate-300 hover:bg-white/[0.04] hover:text-slate-200'
    }
  `

  // Nada do sistema é renderizado até confirmar que a conta é membro da Nexla
  // (o auth é compartilhado com outros sistemas).
  if (!role) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#060709]">
        <div className="w-6 h-6 rounded-full border-2 border-indigo-400/30 border-t-indigo-400 animate-spin" />
      </div>
    )
  }

  return (
    <div className="grain flex h-screen bg-[#060709] overflow-hidden">

      {sidebarOpen && (
        <div className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* ── Sidebar ── */}
      <aside className={`
        fixed lg:static inset-y-0 left-0 z-30 lg:z-auto flex flex-col w-60 shrink-0
        bg-[#080a0f]/95 backdrop-blur-2xl border-r border-white/[0.05]
        transition-transform duration-300 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 pt-6 pb-5 border-b border-white/[0.05]">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-indigo-500/10 ring-1 ring-indigo-500/20 shrink-0">
            <LogoIcon className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <p className="text-white font-bold text-sm tracking-tight">Nexla</p>
            <p className="text-slate-300 text-[11px] font-medium">Operacional</p>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-0.5">
          {visibleNav.map(item => {
            if (item.type === 'leaf') {
              const Icon = item.icon
              const isActive = section === item.id
              return (
                <button key={item.id} onClick={() => selectLeaf(item.id)} className={leafCls(item.id)}>
                  <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors
                    ${isActive ? 'bg-indigo-500/20' : 'bg-transparent group-hover:bg-white/5'}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span className="flex-1 text-left">{item.label}</span>
                  {item.id === 'erros-n8n' && unreadErrors > 0 && (
                    <span className="ml-auto flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold animate-pulse">
                      {unreadErrors > 99 ? '99+' : unreadErrors}
                    </span>
                  )}
                </button>
              )
            }

            const group = item as NavGroup
            const isOpen = openGroups.has(group.id)
            const GroupIcon = group.icon
            const hasActive = group.children.some(c => c.id === section)

            return (
              <div key={group.id} className="pt-2">
                <button
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isOpen}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[11px] font-semibold uppercase tracking-wider transition-colors duration-150 hover:bg-white/[0.03]
                    ${hasActive ? 'text-indigo-300' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  <GroupIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="flex-1 text-left">{group.label}</span>
                  {!isOpen && hasActive && <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" aria-hidden />}
                  <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpen && (
                  // Recuo + linha guia: deixa claro o que pertence ao grupo
                  <div className="ml-[18px] pl-2 border-l border-white/[0.1] space-y-0.5 mt-0.5">
                    {group.children.map(child => {
                      const ChildIcon = child.icon
                      const isActive = section === child.id
                      return (
                        <button key={child.id} onClick={() => selectLeaf(child.id)} className={leafCls(child.id, true)}>
                          <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors
                            ${isActive ? 'bg-indigo-500/20' : ''}`}>
                            <ChildIcon className="w-3.5 h-3.5" />
                          </div>
                          <span className="flex-1 text-left truncate">{child.label}</span>
                          {child.id === 'erros-n8n' && unreadErrors > 0 && (
                            <span className="ml-auto flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold animate-pulse">
                              {unreadErrors > 99 ? '99+' : unreadErrors}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        {/* User / Logout */}
        <div className="px-2.5 py-4 border-t border-white/[0.05]">
          {role !== 'operator' && (
            <button onClick={() => selectLeaf(CONFIGURACOES.id)} className={`${leafCls(CONFIGURACOES.id)} mb-1.5`}>
              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${section === CONFIGURACOES.id ? 'bg-indigo-500/20' : ''}`}>
                <Settings className="w-3.5 h-3.5" />
              </div>
              <span className="flex-1 text-left">{CONFIGURACOES.label}</span>
            </button>
          )}
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/[0.02] border border-white/[0.04] mb-1">
            {avatarUrl && !avatarFailed ? (
              <img
                src={avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-7 h-7 rounded-lg object-cover ring-1 ring-indigo-500/20 shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-indigo-500/30 to-violet-500/20 ring-1 ring-indigo-500/20 flex items-center justify-center shrink-0">
                <span className="text-indigo-200 text-[10px] font-bold">{userInitials}</span>
              </div>
            )}
            <div className="flex-1 min-w-0">
              {displayName && (
                <p className="text-slate-200 text-xs font-medium truncate">{displayName}</p>
              )}
              <p className={`truncate ${displayName ? 'text-slate-500 text-[10px]' : 'text-slate-300 text-xs font-medium'}`}>
                {user?.email}
              </p>
            </div>
          </div>
          <button onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-300 hover:bg-red-500/8 hover:text-red-400 transition-all duration-150">
            <LogOut className="w-3.5 h-3.5 shrink-0" />Sair
          </button>
        </div>
      </aside>

      {/* ── Main ── */}
      <div className="flex flex-col flex-1 min-w-0">
        <header className="flex items-center gap-3 px-4 sm:px-6 py-3.5 border-b border-white/[0.05] shrink-0 bg-[#080a0f]/60 backdrop-blur-sm">
          <button onClick={() => setSidebarOpen(true)} className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors lg:hidden">
            <Menu className="w-5 h-5" />
          </button>
          <h2 className="text-white font-semibold text-sm tracking-tight truncate">{SECTION_LABELS[section] ?? 'Dashboard'}</h2>
        </header>

        <main className="flex-1 overflow-auto p-3 sm:p-4 lg:p-6 relative">
          <div className="pointer-events-none fixed -top-32 -right-32 w-[600px] h-[600px] bg-indigo-800 rounded-full mix-blend-screen filter blur-[160px] opacity-8" />
          <div className="pointer-events-none fixed bottom-0 left-1/3 w-[500px] h-[500px] bg-violet-800 rounded-full mix-blend-screen filter blur-[160px] opacity-8" />
          <div className="pointer-events-none fixed inset-0 opacity-[0.018]"
            style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)', backgroundSize: '52px 52px' }} />

          <div className="relative z-10 animate-fade-in-up h-full">
            {section === 'dashboard'    && <DashboardHome role={role ?? undefined} />}
            {section === 'crm'          && (
              <CRM role={role} abrirLeadId={pendingLeadId} onLeadAberto={limparLeadPendente}
                abrirImportar={pendingImportar} onImportarAberto={limparImportar} />
            )}
            {section === 'com-buscador' && (
              <Buscador role={role} onAbrirLead={id => { setPendingLeadId(id); setActiveSection('crm') }} />
            )}
            {section === 'com-hoje'     && <Hoje role={role} onIr={irPara} />}
            {section === 'com-lotes'    && <Lotes role={role} comBuscador={podeBuscar} onIr={irPara} />}
            {section === 'com-segmentos' && <Segmentos role={role} />}
            {section === 'com-painel'   && <PainelComercial role={role} />}
            {section === 'com-desempenho' && <DesempenhoComercial role={role} />}
            {section === 'kanban'       && <KanbanBoard pendingTask={pendingKanbanTask} onPendingTaskConsumed={() => setPendingKanbanTask(null)} role={role} />}
            {section === 'projetos'     && <Projects onProjectCreated={handleProjectCreated} pendingClient={pendingProjectClient} onPendingClientConsumed={() => setPendingProjectClient(null)} />}
            {section === 'propostas'    && <Propostas />}
            {section === 'fluxo-caixa'  && <FluxoCaixa />}
            {section === 'nps'          && <NPS />}
            {section === 'acessos'      && <Acessos />}
            {section === 'ponto'        && <Ponto />}
            {section === 'cobranca'     && <Cobranca />}
            {section === 'clientes'     && <Clientes readOnly={role === 'operator'} onClientCreated={role !== 'operator' ? handleClientCreated : undefined} />}
            {section === 'usuarios'     && <Usuarios />}
            {section === 'financeiro'   && <Financeiro />}
            {section === 'calendario'   && <Calendario role={role} />}
            {section === 'despesas'     && <Despesas />}
            {section === 'mensalidades' && <Mensalidades />}
            {section === 'entradas'     && <EntradasProjetos />}
            {section === 'erros-n8n'    && <ErrosN8n />}
            {section === 'sushi_time'   && hasSushi && <SushiTime />}
            {section === 'radar_editais' && hasRadar && <RadarEditais />}
            {section === 'configuracoes' && <Configuracoes />}
          </div>
          {comoFunciona && (
            <ComoFunciona comBuscador={podeBuscar} onIr={irPara} onClose={() => setComoFunciona(false)} />
          )}
        </main>
      </div>
    </div>
  )
}
