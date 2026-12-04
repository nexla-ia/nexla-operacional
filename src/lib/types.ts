export interface Task {
  id: string
  title: string
  subtitle?: string
  fromProject?: boolean
  color?: string
  project_id?: string
}

export interface Column {
  id: string
  title: string
  tasks: Task[]
}

export interface Project {
  id: string
  nome_projeto: string
  tipo_projeto: string
  nome_cliente: string
  numero_cliente: string
  valor: string
  valor_recebido: string
  data_termino: string
  descricao: string
  client_id?: string
}

export interface Client {
  id: string
  nome: string
  email: string
  telefone: string
  cpf_cnpj: string
  tipo: 'PF' | 'PJ'
  cidade: string
  estado: string
  observacoes: string
  /** Como chamar o cliente nas mensagens de cobrança (migration 052). */
  nome_contato?: string | null
  ativo?: boolean
}

export interface Expense {
  id: string
  descricao: string
  valor: string
  data: string
  categoria: string
  tipo: 'fixa' | 'avulsa'
  dia_vencimento?: number
  pago: boolean
}

export interface Mensalidade {
  id: string
  client_id?: string
  cliente_nome: string
  descricao: string
  valor: string
  dia_vencimento: string
  status: 'ativo' | 'inativo'
  data_inicio: string
}

export interface ProjectEntry {
  id: string
  client_id?: string
  nome_projeto: string
  descricao: string
  valor: string
  data: string
  status: 'pendente' | 'recebido'
}

export interface Proposal {
  id: string
  client_id?: string
  cliente_nome: string
  cliente_telefone: string
  titulo: string
  descricao: string
  setup_valor: string
  mensalidade_valor: string
  recorrencia: 'mensal' | 'semestral' | 'anual'
  status: 'rascunho' | 'enviada' | 'aceita' | 'recusada'
  data_envio: string
  observacoes: string
}

// ── CRM ───────────────────────────────────────────────────────────────────────

export interface CrmFunnel {
  id: string
  nome: string
  posicao: number
}

export interface CrmStage {
  id: string
  funil_id: string
  nome: string
  cor: string
  posicao: number
  alerta_dias: number | null
  tipo: 'aberto' | 'ganho' | 'perdido'
}

export interface CrmLead {
  id: string
  funil_id: string | null
  stage_id: string | null
  nome: string
  empresa: string | null
  telefone: string | null
  email: string | null
  origem: string | null
  temperatura: 'frio' | 'morno' | 'quente'
  valor: number
  valor_recorrente: number
  tags: string[]
  responsavel_id: string | null
  responsavel_nome: string | null
  observacoes: string | null
  status: 'aberto' | 'ganho' | 'perdido'
  motivo_perda: string | null
  proximo_contato: string | null
  data_ult_contato: string | null
  data_entrada_etapa: string
  data_fechamento: string | null
  client_id: string | null
  created_at: string
  // Comercial (migration 044) — ausentes enquanto a migration não roda
  segmento_id?:  string | null
  tratamento?:   string | null
  cidade?:       string | null
  area_atuacao?: string | null
  instagram?:    string | null
  classe?:       CrmClasse | null
  anuncia?:      boolean
  fonte_lead?:   string | null
  lote_id?:      string | null
  respondeu_em?: string | null
  nao_contatar?: boolean
  retomar_em?:   string | null
  plano_id?:     string | null
  // Buscador (migration 049)
  google_place_id?: string | null
}

export type CrmClasse = 'A' | 'B' | 'C'

export type CrmInteractionType =
  | 'nota' | 'ligacao' | 'whatsapp' | 'email' | 'reuniao'
  | 'proposta' | 'etapa' | 'tarefa' | 'ganho' | 'perdido'
  | 'visita' | 'resposta'
  | 'material'   // link de material do segmento enviado (migration 051)

/** Material de venda do segmento (migration 051). */
export type CrmMaterialTipo = 'pdf' | 'apresentacao' | 'video' | 'imagem' | 'planilha' | 'link' | 'outro'

export interface CrmSegmentMaterial {
  id:            string
  user_id:       string | null
  segmento_id:   string
  titulo:        string
  descricao:     string | null
  tipo:          CrmMaterialTipo
  /** Apelido usado nos templates: {{material:<chave>}} */
  chave:         string | null
  storage_path:  string | null
  url_externa:   string | null
  nome_arquivo:  string | null
  mime:          string | null
  tamanho_bytes: number | null
  principal:     boolean
  arquivado:     boolean
  created_at:    string
  updated_at:    string
}

export interface CrmInteraction {
  id: string
  lead_id: string
  tipo: CrmInteractionType
  conteudo: string | null
  autor_nome: string | null
  created_at: string
}

export type CrmCanal = 'ligacao' | 'whatsapp' | 'email' | 'instagram' | 'reuniao' | 'visita' | 'outro'

export type CrmResultado = 'feito' | 'sem_resposta' | 'nao_atendeu' | 'respondeu' | 'pulado' | 'cancelado'

export interface CrmTask {
  id: string
  lead_id: string
  titulo: string
  descricao: string | null
  due_date: string | null
  concluida: boolean
  concluida_em: string | null
  responsavel_id: string | null
  responsavel_nome: string | null
  canal: CrmCanal | null
  cadence_id: string | null
  step_id: string | null
  dia_offset: number | null
  created_at: string
  // Comercial (migration 045)
  lote_id?:   string | null
  resultado?: CrmResultado | null
  // Comercial (migration 047): confirmação / reagendamento da reunião
  reuniao_id?: string | null
  // Gestor IA (migration 050)
  origem?:      CrmTaskOrigem
  prioridade?:  number | null
  motivo?:      string | null
  briefing_id?: string | null
}

/** De onde veio a tarefa: criada à mão, pela régua ou pelo gestor IA (migration 050). */
export type CrmTaskOrigem = 'manual' | 'regua' | 'gestor_ia'

/** Briefing do gestor comercial IA (migration 050). */
export interface CrmBriefing {
  id:            string
  dia:           string
  tipo:          'diario' | 'semanal'
  titulo:        string
  /** Markdown. */
  conteudo:      string
  foco_segmento: string | null
  metricas:      Record<string, unknown> | null
  autor:         string
  lido_em:       string | null
  created_at:    string
  updated_at:    string
}

/** Régua de follow-up: sequência de toques aplicada ao lead. */
export interface CrmCadence {
  id: string
  nome: string
  descricao: string | null
  padrao: boolean
  created_at: string
}

export interface CrmCadenceStep {
  id: string
  cadence_id: string
  posicao: number
  dia_offset: number
  canal: CrmCanal
  titulo: string
  descricao: string | null
  /** Só para estas classes (ex.: visita só para A). null/ausente = todas. */
  somente_classes?: CrmClasse[] | null
}

export interface CrmProfile {
  id: string
  full_name: string | null
  role: 'admin' | 'operator'
}

// ── Comercial ─────────────────────────────────────────────────────────────────

export interface CrmDor {
  dor: string
  como_aparece: string
  o_que_a_ia_faz: string
}

export interface CrmObjecao {
  objecao: string
  resposta: string
}

export interface CrmSegment {
  id: string
  nome: string
  descricao: string | null
  cor: string
  ativo: boolean
  cadence_id: string | null
  demo_url: string | null
  dores: CrmDor[]
  objecoes: CrmObjecao[]
  perguntas_diagnostico: string[]
  created_at: string
  /** Buscas padrão do Buscador, "termo | área" (migration 049). */
  termos_busca?: string[]
}

export interface CrmPlano {
  id: string
  segmento_id: string | null
  nome: string
  implantacao: number
  mensalidade: number
  inclui: string | null
  prazo_dias: number | null
  posicao: number
}

export type CrmLoteStatus = 'preparando' | 'em_cadencia' | 'encerrado'

export interface CrmLote {
  id: string
  nome: string
  segmento_id: string | null
  cadence_id: string | null
  cidade: string | null
  data_disparo: string
  responsavel_id: string | null
  status: CrmLoteStatus
  created_at: string
}

export interface CrmTemplate {
  id: string
  segmento_id: string | null
  step_id: string | null
  canal: CrmCanal
  titulo: string
  corpo: string
  observacao: string | null
  posicao: number
}

// ── Comercial · Fase 2 (migration 047) ────────────────────────────────────────

export type CrmReuniaoFormato = 'presencial' | 'video' | 'telefone'
export type CrmReuniaoStatus  = 'agendada' | 'realizada' | 'no_show' | 'remarcada' | 'cancelada'

export interface CrmReuniao {
  id: string
  lead_id: string
  data_hora: string
  formato: CrmReuniaoFormato
  status: CrmReuniaoStatus
  responsavel_id: string | null
  resultado: string | null
  confirmada_d1: boolean
  confirmada_2h: boolean
  reuniao_anterior_id: string | null
  created_at: string
}

/** Meta da semana: por pessoa, ou da equipe quando responsavel_id é null. */
export interface CrmMetaSemana {
  id: string
  semana_inicio: string
  responsavel_id: string | null
  segmento_id: string | null
  novos_em_cadencia: number
  toques: number
  ligacoes: number
  visitas: number
  respostas: number
  reunioes_marcadas: number
  reunioes_realizadas: number
  fechamentos: number
  faturamento_implant: number
  ticket_medio_min: number
}

export interface CrmMetaMes {
  id: string
  mes: string
  clientes_novos: number
  faturamento_projetos: number
  mrr_novo: number
}

/** Linha de crm_desempenho() / crm_realizado_semana(). total = linha da soma. */
export interface CrmDesempenhoLinha {
  chave: string | null
  total: boolean
  novos_em_cadencia: number
  abordados: number
  toques: number
  ligacoes: number
  visitas: number
  respostas: number
  reunioes_marcadas: number
  reunioes_realizadas: number
  no_show: number
  fechamentos: number
  faturamento: number
  mrr: number
  toques_previstos: number
  toques_no_dia: number
  dias_ate_ganho: number | null
}

/** Linha de crm_respostas_por_passo(). */
export interface CrmRespostaPasso {
  cadence_id: string
  step_id: string
  posicao: number
  dia_offset: number
  canal: CrmCanal
  titulo: string
  enviados: number
  respostas: number
}

// ── Comercial · Fase 5: Buscador de Leads (migration 049) ─────────────────────

export interface CrmBusca {
  id: string
  user_id: string | null
  segmento_id: string | null
  cidade: string
  uf: string
  termos: string[]
  min_avaliacoes_a: number
  status: 'rodando' | 'ok' | 'erro'
  chamadas_google: number
  encontrados: number
  ja_no_crm: number
  com_whatsapp: number
  erro: string | null
  avisos: string[]
  iniciado_em: string
  terminado_em: string | null
}

export type CrmBuscaResultadoStatus = 'novo' | 'adicionado' | 'descartado' | 'ja_no_crm'

export interface CrmBuscaResultado {
  id: string
  busca_id: string
  place_id: string
  nome: string
  telefone: string | null
  telefone_tipo: 'celular' | 'fixo' | 'outro' | null
  whatsapp: boolean | null
  area_atuacao: string | null
  classe: CrmClasse | null
  nota: number | null
  avaliacoes: number
  endereco: string | null
  site: string | null
  maps_url: string | null
  status: CrmBuscaResultadoStatus
  lead_id: string | null
}
