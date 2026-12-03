// Constantes do módulo Comercial (operação de prospecção em lote).

/** Nome do funil da prospecção em lote (criado pela migration 048 ou na hora). */
export const FUNIL_PROSPECCAO = 'Prospecção'

/** Etapas do funil Prospecção. Os fluxos de resultado procuram a etapa pelo nome. */
export const ETAPA = {
  naBase:           'Na base',
  naCadencia:       'Na cadência',
  respondeu:        'Respondeu',
  reuniaoMarcada:   'Reunião marcada',
  reuniaoRealizada: 'Reunião realizada',
  proposta:         'Proposta',
  nutricao:         'Nutrição (retomar)',
  ganho:            'Ganho',
  perdido:          'Perdido',
} as const

export const ETAPAS_PROSPECCAO: { nome: string; cor: string; posicao: number; alerta_dias: number | null; tipo: 'aberto' | 'ganho' | 'perdido' }[] = [
  { nome: ETAPA.naBase,           cor: '#475569', posicao: -1, alerta_dias: null, tipo: 'aberto' },
  { nome: ETAPA.naCadencia,       cor: '#64748b', posicao: 0, alerta_dias: null, tipo: 'aberto'  },
  { nome: ETAPA.respondeu,        cor: '#0ea5e9', posicao: 1, alerta_dias: 1,    tipo: 'aberto'  },
  { nome: ETAPA.reuniaoMarcada,   cor: '#6366f1', posicao: 2, alerta_dias: 2,    tipo: 'aberto'  },
  { nome: ETAPA.reuniaoRealizada, cor: '#8b5cf6', posicao: 3, alerta_dias: 3,    tipo: 'aberto'  },
  { nome: ETAPA.proposta,         cor: '#f59e0b', posicao: 4, alerta_dias: 7,    tipo: 'aberto'  },
  { nome: ETAPA.nutricao,         cor: '#14b8a6', posicao: 5, alerta_dias: null, tipo: 'aberto'  },
  { nome: ETAPA.ganho,            cor: '#10b981', posicao: 6, alerta_dias: null, tipo: 'ganho'   },
  { nome: ETAPA.perdido,          cor: '#ef4444', posicao: 7, alerta_dias: null, tipo: 'perdido' },
]

/** Acima disso, disparar no mesmo dia aumenta o risco de bloqueio do número. */
export const LIMITE_LOTE = 60

/** "Agora não": quantos dias até o lead voltar a poder entrar num lote. */
export const DIAS_RETOMAR = 30

export const CLASSES = ['A', 'B', 'C'] as const

/** Lead sem classe é tratado como B (não recebe os toques só para classe A). */
export const CLASSE_PADRAO = 'B'

export const TRATAMENTOS = ['Dr.', 'Dra.', 'Sr.', 'Sra.']

export const FONTES_LEAD = ['Base assinada', 'Google Maps', 'Instagram', 'Indicação', 'Biblioteca de anúncios']

export const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

/** Variáveis aceitas nas mensagens — mostradas na aba Mensagens do segmento. */
export const VARIAVEIS: { chave: string; descricao: string }[] = [
  { chave: 'tratamento',    descricao: 'Dr., Dra., Sr. ou Sra. (vazio se o lead não tiver)' },
  { chave: 'nome',          descricao: 'Primeiro nome do lead' },
  { chave: 'nome_completo', descricao: 'Nome completo do lead' },
  { chave: 'empresa',       descricao: 'Empresa / escritório' },
  { chave: 'area',          descricao: 'Área de atuação (ex.: Previdenciário)' },
  { chave: 'cidade',        descricao: 'Cidade do lead' },
  { chave: 'demo_url',      descricao: 'Link do vídeo de demo do segmento' },
  { chave: 'vendedor',      descricao: 'Primeiro nome de quem está logado' },
  { chave: 'dia',           descricao: 'Dia da reunião (só na confirmação)' },
  { chave: 'hora',          descricao: 'Hora da reunião (só na confirmação)' },
]

/** "D-1", "D0", "D16" — como o time fala dos toques de um lote. */
export function labelD(offset: number | null | undefined): string {
  return `D${offset ?? 0}`
}
