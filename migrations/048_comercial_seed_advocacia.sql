-- ============================================================
-- Migration 048 — Comercial: seed do segmento Advocacia
--
-- Cria (só se ainda não existir, pelo nome):
--   * segmento Advocacia com dores, objeções e perguntas de diagnóstico
--   * planos Essencial / Profissional / Completo
--   * régua "Lote Advocacia" (D-1 a D22; visita só para classe A)
--   * mensagens prontas de cada passo + confirmação de reunião
--   * funil "Prospecção" com as etapas da operação em lote
-- Rodar depois da 044, 045 e 046. Pode rodar de novo sem duplicar.
-- (A 047 — reuniões e metas — é da Fase 2.)
--
-- Com data_disparo numa terça os toques caem em: seg (D-1), ter (D0),
-- qui (D2), seg (D6), qua (D8), sex (D10), qui (D16), seg (D20), qua (D22).
-- ============================================================

do $$
declare
  v_seg uuid;
  v_cad uuid;
  v_fun uuid;
begin
  -- ── Segmento ───────────────────────────────────────────────
  select id into v_seg from public.crm_segments where nome = 'Advocacia';
  if v_seg is null then
    insert into public.crm_segments (nome, descricao, cor, ativo, dores, objecoes, perguntas_diagnostico)
    values (
      'Advocacia',
      $t$Escritórios de advocacia: assistente que atende o WhatsApp, faz a triagem e marca a consulta.$t$,
      '#6366f1',
      true,
      jsonb_build_array(
        jsonb_build_object(
          'dor',            $t$Mensagem fora do horário$t$,
          'como_aparece',   $t$Cliente escreve às 22h de sexta e só tem resposta na segunda.$t$,
          'o_que_a_ia_faz', $t$Responde na hora, coleta o caso e marca a consulta.$t$),
        jsonb_build_object(
          'dor',            $t$Demora na primeira resposta$t$,
          'como_aparece',   $t$Advogado em audiência, o lead esfria.$t$,
          'o_que_a_ia_faz', $t$Primeira resposta em segundos.$t$),
        jsonb_build_object(
          'dor',            $t$Triagem e curiosos$t$,
          'como_aparece',   $t$Muita gente quer só tirar dúvida grátis.$t$,
          'o_que_a_ia_faz', $t$Pergunta área, resumo e urgência; só passa o caso qualificado.$t$),
        jsonb_build_object(
          'dor',            $t$Perguntas repetidas$t$,
          'como_aparece',   $t$Valor da consulta, documentos, prazos.$t$,
          'o_que_a_ia_faz', $t$Responde com o texto aprovado pelo escritório.$t$),
        jsonb_build_object(
          'dor',            $t$Carteira misturada com lead novo$t$,
          'como_aparece',   $t$Cliente da carteira perguntando do processo, misturado com lead novo.$t$,
          'o_que_a_ia_faz', $t$Separa e encaminha para a pessoa certa.$t$)
      ),
      jsonb_build_array(
        jsonb_build_object('objecao', $t$A OAB permite isso?$t$,
          'resposta', $t$Permite. O Provimento 205/2021 autoriza chatbot para responder as primeiras dúvidas de quem procurou o escritório. A nossa não dá parecer, não promete resultado e passa tudo o que é jurídico para o advogado.$t$),
        jsonb_build_object('objecao', $t$E o sigilo dos clientes?$t$,
          'resposta', $t$O acesso às conversas é só do escritório, a assistente não pede documento sensível pelo chat e o advogado decide o que ela pode responder. As mensagens são processadas pelo provedor de IA que a Nexla contrata, e a proposta explica onde os dados ficam e como são tratados, conforme a LGPD. Seja transparente: advogado percebe resposta evasiva.$t$),
        jsonb_build_object('objecao', $t$Meu cliente quer falar comigo, não com robô$t$,
          'resposta', $t$E vai falar. A assistente só atende enquanto o advogado não pode, marca o horário e entrega o resumo do caso. O cliente chega na consulta já organizado.$t$),
        jsonb_build_object('objecao', $t$Tenho secretária$t$,
          'resposta', $t$Ótimo: a assistente tira dela as perguntas repetidas e o atendimento à noite e no fim de semana, e ela fica com o que precisa de gente.$t$),
        jsonb_build_object('objecao', $t$O volume aqui é pequeno$t$,
          'resposta', $t$Então cada cliente pesa mais. Quanto vale um contrato novo para o escritório? Perder um por mês por demora já paga a assistente.$t$),
        jsonb_build_object('objecao', $t$Já tentei chatbot e ficou robótico$t$,
          'resposta', $t$Chatbot de menu é outra coisa. Esta entende o que a pessoa escreve. Posso mostrar com os dados do escritório, sem compromisso.$t$),
        jsonb_build_object('objecao', $t$Vou pensar$t$,
          'resposta', $t$Claro. O que falta para decidir: preço, prazo ou ver funcionando no seu número?$t$)
      ),
      jsonb_build_array(
        $t$Quantos contatos novos chegam por semana no WhatsApp?$t$,
        $t$Quem responde hoje: o advogado, a secretária, um estagiário?$t$,
        $t$Quanto tempo o cliente novo espera pela primeira resposta?$t$,
        $t$O que acontece com quem chama à noite, no fim de semana ou durante uma audiência?$t$,
        $t$Quais áreas trazem mais cliente? Qual vocês querem que cresça?$t$,
        $t$Quanto do atendimento é curioso querendo consulta grátis?$t$,
        $t$A consulta inicial é cobrada? Quanto?$t$,
        $t$Como vocês agendam as consultas hoje?$t$,
        $t$O escritório anuncia? Para onde vai quem clica?$t$,
        $t$Quantos clientes da carteira perguntam do processo pelo WhatsApp?$t$,
        $t$Lembra de algum cliente que perderam por demora?$t$,
        $t$Quanto vale, em média, um contrato novo para o escritório?$t$,
        $t$Alguém mais decide isso junto?$t$
      )
    )
    returning id into v_seg;
  end if;

  -- ── Planos ─────────────────────────────────────────────────
  insert into public.crm_planos (segmento_id, nome, implantacao, mensalidade, posicao)
  select v_seg, p.nome, p.implantacao, p.mensalidade, p.posicao
  from (values
    ('Essencial',     500::numeric, 197::numeric, 0),
    ('Profissional', 2000::numeric, 297::numeric, 1),
    ('Completo',     3500::numeric, 447::numeric, 2)
  ) as p(nome, implantacao, mensalidade, posicao)
  where not exists (
    select 1 from public.crm_planos x where x.segmento_id = v_seg and x.nome = p.nome
  );

  -- ── Régua do lote ──────────────────────────────────────────
  select id into v_cad from public.crm_cadences where nome = 'Lote Advocacia';
  if v_cad is null then
    insert into public.crm_cadences (nome, descricao, padrao)
    values ('Lote Advocacia', $t$10 toques de D-1 a D22 · disparo na terça$t$, false)
    returning id into v_cad;

    insert into public.crm_cadence_steps (cadence_id, posicao, dia_offset, canal, titulo, descricao, somente_classes)
    values
      (v_cad, 0, -1, 'instagram', 'Preparação: seguir e curtir 2 posts',  null, null),
      (v_cad, 1,  0, 'whatsapp',  'Mensagem 1',                          null, null),
      (v_cad, 2,  2, 'whatsapp',  'Demo em vídeo',                       null, null),
      (v_cad, 3,  6, 'ligacao',   'Ligação (não atendeu: áudio de 20s)', null, null),
      (v_cad, 4,  8, 'whatsapp',  'Case das advogadas clientes',         null, null),
      (v_cad, 5,  8, 'instagram', 'DM / resposta a story',               null, null),
      (v_cad, 6, 10, 'visita',    'Visita com a demo no celular',        null, array['A']),
      (v_cad, 7, 16, 'whatsapp',  'Pergunta de sim ou não',              null, null),
      (v_cad, 8, 20, 'ligacao',   'Ligação final',                       null, null),
      (v_cad, 9, 22, 'whatsapp',  'Encerramento',                        null, null);
  end if;

  update public.crm_segments set cadence_id = v_cad where id = v_seg and cadence_id is null;

  -- ── Mensagens prontas ──────────────────────────────────────
  -- step_pos = posição do passo na régua acima (null = template avulso).
  insert into public.crm_templates (segmento_id, step_id, canal, titulo, corpo, observacao, posicao)
  select v_seg, s.id, t.canal, t.titulo, t.corpo, t.observacao, t.posicao
  from (values
    (0, 'instagram', $t$D-1 · Preparação no Instagram$t$,
      '',
      $t$Seguir o perfil do escritório e curtir ou comentar 2 posts recentes. Anotar a área principal e se o escritório anuncia.$t$,
      0),
    (1, 'whatsapp', $t$D0 · Mensagem 1$t$,
      $t$Bom dia, {{tratamento}} {{nome}}! Aqui é o {{vendedor}}, da Nexla, de Vilhena. Vi que o escritório atende bastante {{area}}. Pergunta rápida: quando um cliente novo chama no WhatsApp à noite ou durante uma audiência, alguém consegue responder na hora?$t$,
      null, 0),
    (2, 'whatsapp', $t$D2 · Demo$t$,
      $t${{tratamento}} {{nome}}, montei uma assistente de atendimento para escritório de {{area}}. Olha ela recebendo um cliente às 22h, fazendo a triagem e já marcando a consulta na agenda: {{demo_url}}
Ela não dá parecer jurídico: só atende, organiza e passa o caso para o advogado, dentro das regras da OAB. Posso te mostrar em 20 minutos? Fica melhor de manhã ou à tarde?$t$,
      null, 0),
    (3, 'ligacao', $t$D6 · Roteiro da ligação$t$,
      $t${{tratamento}} {{nome}}, bom dia, aqui é o {{vendedor}}, da Nexla. Te mandei um vídeo da assistente que atende e agenda cliente no WhatsApp do escritório. Tem 30 segundos? [espera] Hoje, quem responde o WhatsApp aí? [ouve] E quando chega cliente novo à noite ou no fim de semana? [ouve] Vale eu passar aí 20 minutos e mostrar com os dados do escritório? Fica melhor de manhã ou à tarde?$t$,
      $t$Não atendeu: mande o áudio de 20 segundos pelo WhatsApp (tecla N).$t$, 0),
    (3, 'whatsapp', $t$D6 · Áudio de 20 segundos (se não atender)$t$,
      $t$Oi, {{tratamento}} {{nome}}, é o {{vendedor}}, da Nexla. Te liguei agora há pouco. É rapidinho: aquela assistente do vídeo que te mandei atende o WhatsApp do escritório à noite e no fim de semana, faz a triagem e marca a consulta na sua agenda. Se fizer sentido, eu passo aí 20 minutos e te mostro funcionando com os dados do escritório. Me responde quando puder!$t$,
      $t$Roteiro para gravar o áudio — não mande como texto.$t$, 1),
    (4, 'whatsapp', $t$D8 · Case$t$,
      $t${{tratamento}} {{nome}}, para ter uma ideia: duas advogadas aqui de Vilhena já usam. A assistente responde na hora, faz a triagem e marca direto na agenda delas; uma delas ainda agenda compromissos só mandando mensagem para a assistente. Coloco no ar em poucos dias. Posso te mostrar?$t$,
      null, 0),
    (5, 'instagram', $t$D8 · DM no Instagram$t$,
      $t${{tratamento}} {{nome}}, te mandei no WhatsApp a assistente que montei para escritório de {{area}}, dá uma olhada quando puder 👀$t$,
      $t$Mande como resposta a um story do escritório.$t$, 0),
    (6, 'visita', $t$D10 · Roteiro da visita$t$,
      $t$Bom dia! Sou o {{vendedor}}, da Nexla. Mandei umas mensagens para {{tratamento}} {{nome}} sobre o atendimento no WhatsApp e, como estava aqui perto, passei para mostrar em 2 minutos. Ele(a) está? (Se não estiver: quem cuida do WhatsApp do escritório?)$t$,
      $t$Dica: a secretária é aliada, porque é quem mais sofre com o WhatsApp. Mostre a demo para ela e peça um horário com o advogado.$t$, 0),
    (7, 'whatsapp', $t$D16 · Sim ou não$t$,
      $t${{tratamento}} {{nome}}, pergunta direta: hoje o escritório perde cliente por demora para responder no WhatsApp? Um sim ou não já me ajuda.$t$,
      null, 0),
    (8, 'ligacao', $t$D20 · Ligação final$t$,
      $t${{tratamento}} {{nome}}, é o {{vendedor}}, da Nexla. Liguei para não ficar te mandando mensagem à toa: faz sentido a gente conversar sobre o atendimento do escritório, ou deixo para outro momento?$t$,
      null, 0),
    (9, 'whatsapp', $t$D22 · Encerramento$t$,
      $t${{tratamento}} {{nome}}, vou parar de te mandar mensagem por aqui para não incomodar. Se o WhatsApp do escritório apertar, é só me chamar que eu coloco a assistente no ar com vocês. Bom trabalho!$t$,
      null, 0),
    (null, 'whatsapp', $t$Confirmação de reunião$t$,
      $t${{tratamento}} {{nome}}, confirmando nossa conversa de {{dia}} às {{hora}} para eu te mostrar a assistente com os dados do escritório. Tudo certo?$t$,
      $t$Mandar na véspera (D-1) e 2 horas antes.$t$, 0)
  ) as t(step_pos, canal, titulo, corpo, observacao, posicao)
  left join public.crm_cadence_steps s
    on s.cadence_id = v_cad and s.posicao = t.step_pos
  where not exists (
    select 1 from public.crm_templates x where x.segmento_id = v_seg and x.titulo = t.titulo
  );

  -- ── Funil Prospecção ───────────────────────────────────────
  select id into v_fun from public.crm_funnels where nome = 'Prospecção' order by posicao limit 1;
  if v_fun is null then
    insert into public.crm_funnels (nome, posicao)
    values ('Prospecção', coalesce((select max(posicao) + 1 from public.crm_funnels), 0))
    returning id into v_fun;
  end if;

  insert into public.crm_stages (funil_id, nome, cor, posicao, alerta_dias, tipo)
  select v_fun, e.nome, e.cor, e.posicao, e.alerta_dias, e.tipo
  from (values
    ('Na cadência',        '#64748b', 0, null::int, 'aberto'),
    ('Respondeu',          '#0ea5e9', 1, 1,         'aberto'),
    ('Reunião marcada',    '#6366f1', 2, 2,         'aberto'),
    ('Reunião realizada',  '#8b5cf6', 3, 3,         'aberto'),
    ('Proposta',           '#f59e0b', 4, 7,         'aberto'),
    ('Nutrição (retomar)', '#14b8a6', 5, null::int, 'aberto'),
    ('Ganho',              '#10b981', 6, null::int, 'ganho'),
    ('Perdido',            '#ef4444', 7, null::int, 'perdido')
  ) as e(nome, cor, posicao, alerta_dias, tipo)
  where not exists (
    select 1 from public.crm_stages x where x.funil_id = v_fun and x.nome = e.nome
  );
end $$;
