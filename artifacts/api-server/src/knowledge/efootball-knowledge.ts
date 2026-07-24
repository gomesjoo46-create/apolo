/**
 * Base de Conhecimento – eFootball Mobile
 *
 * Este arquivo concentra as regras táticas do eFootball conhecidas pelo dono
 * do projeto. Ele é injetado no prompt do Gemini antes da análise, para que
 * a IA produza conselhos específicos ao jogo — não respostas genéricas.
 *
 * Como expandir: adicione entradas nos arrays abaixo. A função
 * `buildKnowledgeContext()` converte tudo em texto para o prompt.
 */

// ── Estilos de jogo por posição ──────────────────────────────────────────────

export const ESTILOS_POR_POSICAO = {

  // CF / SS (Atacante centro / segundo atacante)
  atacante: [
    {
      nome: "Artilheiro",
      descricao: "Focado em finalização. Lê bem os espaços e se posiciona para receber e concluir. Melhor estilo puro de gol.",
    },
    {
      nome: "Pivô",
      descricao: "Fica mais estático, segura a bola e serve de ponto de apoio. Não gera dinâmica sozinho — precisa de parceiros que cheguem na área.",
      atencao: "O time precisa de outros jogadores chegando (ex: Jogador de Infiltração ou Homem de Área parceiro) para aproveitar o pivô.",
    },
    {
      nome: "Homem de Área",
      descricao: "Jogo físico e pesado, boa finalização dentro da área. Forte no corpo a corpo.",
    },
  ],

  // LWF / RWF (Pontas)
  ponta: [
    {
      nome: "Ala Produtiva",
      descricao: "Melhor estilo para pontas (LWF/RWF). Desequilibra pela ponta, gera oportunidades e finaliza. É o estilo mais impactante para essa posição — priorize sempre. Referências reais: Lamine Yamal, Vinícius Júnior, Rodrygo, Anthony.",
      recomendado: true,
    },
  ],

  // CB (Zagueiros)
  zagueiro: [
    {
      nome: "Destruidor",
      descricao: "Persegue o adversário que carrega a bola, saindo da posição original para fazer a marcação. Cobre espaços em todo o campo — pode subir muito e deixar a zaga aberta se usado em excesso.",
      atencao: "Se os dois zagueiros têm estilo Destruidor E os dois laterais são Ofensivos, o time fica exposto sistematicamente: faz muitos gols mas toma muitos também.",
    },
  ],

  // AMF / CAM (Meia-atacante)
  meiaAtaque: [
    {
      nome: "Criativo",
      descricao: "Alta qualidade de passe e visão de jogo. Organiza o ataque com passes precisos.",
    },
    {
      nome: "Clássico Número 10",
      descricao: "Outro estilo forte de organização pelo meio — distribui o jogo com qualidade similar ao Armador Criativo mas com um perfil mais clássico de camisa 10. Boa alternativa quando o Armador Criativo já está funcionando e se quer uma variação de estilo.",
    },
    {
      nome: "Jogador de Infiltração",
      descricao: "Fica posicionado no meio-campo mas assim que o time toca a bola ele se infiltra na área adversária, virando uma peça extra de ataque de surpresa. Gera gols de segunda linha sem ser um ponta.",
      atencao: "Pode deixar espaços no meio quando o time perde a bola — exige um volante de cobertura.",
    },
  ],

  // CMF / DMF / LMF / RMF (Meios-campo)
  meioCampo: [
    {
      nome: "Primeiro Volante",
      descricao: "No eFootball, rastreia o adversário e faz o bot (cobertura automática) até onde o cara está indo. Essencial para proteger a defesa quando laterais sobem.",
      atencao: "Contribui pouco no ataque — combine com meias mais ofensivos.",
    },
    {
      nome: "Meia Versátil",
      descricao: "Equilibra marcação e ataque. Boa escolha para quem quer equilíbrio tático sem especializar demais.",
    },
    {
      nome: "Orquestrador",
      descricao: "Alta qualidade de passe, não sobe muito pro ataque, mas pode finalizar quando possível. Controla o ritmo do jogo.",
    },
    {
      nome: "Armador Criativo",
      descricao: "Passes de alta qualidade, constrói jogadas com precisão. Perfil mais ofensivo que o Orquestrador.",
    },
  ],

  // LB / RB (Laterais)
  lateral: [
    {
      nome: "Lateral Ofensivo",
      descricao: "Sobe constantemente para participar do ataque, gerando amplitude e sobreposições.",
      atencao: "Quando sobe, deixa espaço na lateral — se os dois laterais forem ofensivos, o time fica vulnerável ao contra-ataque.",
    },
    {
      nome: "Lateral Defensivo",
      descricao: "No eFootball, quando o outro lateral sobe, o defensivo recua e forma uma linha de três zagueiros. O volante então cobre o espaço até o lateral ofensivo voltar. Isso garante solidez defensiva mesmo com sobreposições.",
    },
  ],

  // GK (Goleiro)
  goleiro: [
    {
      nome: "Goleiro Ofensivo",
      descricao: "Participa mais com os pés, auxiliando na saída de bola. Em geral não prejudica, a menos que seja extremamente ofensivo.",
      atencao: "Em casos extremos pode ficar muito adiantado da linha.",
    },
  ],
};

// ── Regras táticas fixas ─────────────────────────────────────────────────────

export const REGRAS_TATICAS = [
  {
    titulo: "Laterais — analise antes de recomendar",
    regra: "NUNCA assuma o estilo de jogo dos laterais sem confirmação. Se o estilo não estiver visível na imagem ou confirmado pelo banco de dados, pergunte ao usuário antes de qualquer recomendação. Os cenários possíveis são: (A) 1 Lateral Ofensivo + 1 Lateral Defensivo: o defensivo fecha como terceiro zagueiro quando o ofensivo sobe — equilíbrio. O Primeiro Volante cobre o espaço no meio. (B) 2 Laterais Ofensivos: vulnerabilidade no contra-ataque, fica só com 2 zagueiros + volante cobrindo toda a largura. Nesse caso sim, recomendar 1 defensivo. (C) 2 Laterais Defensivos: time mais sólido atrás mas perde amplitude no ataque — pode ser intencional. (D) Estilos desconhecidos: PERGUNTE. Não recomende 'troque para defensivo' sem saber o que o jogador já tem.",
  },
  {
    titulo: "Zagueiros destruidores + laterais ofensivos",
    regra: "SOMENTE se os dois zagueiros tiverem estilo Destruidor confirmado E os dois laterais forem Ofensivos confirmados: o time fica exposto sistematicamente. Faz muitos gols mas toma muitos. Se qualquer um desses estilos for desconhecido, não faça essa afirmação.",
    solucao: "Quando confirmado: prefira ao menos 1 lateral defensivo e zagueiros com posicionamento mais estático.",
  },
  {
    titulo: "Montagem de meio-campo",
    regra: "Evite usar dois Primeiros Volantes juntos nas vagas de meio-campo: protege bem, mas trava a qualidade de passe e torna o time previsível ofensivamente.",
    solucao: "Combinação recomendada: 1 Primeiro Volante + 1 Meia Versátil (equilíbrio entre marcação e criação). Alternativa mais ofensiva: 2 Meias Versáteis (marcação um pouco mais solta, mas ganho de ritmo no ataque).",
  },
  {
    titulo: "Ordem de ajuste quando o time não funciona",
    regra: "1º PASSO: trocar a FORMAÇÃO. A formação certa para o seu elenco faz mais diferença que qualidade individual. 2º PASSO: verificar se os ESTILOS DE JOGO dos jogadores são adequados para cada posição. 3º PASSO: ver o encaixe entre atacantes e meios.",
  },
];

// ── Padrões de diagnóstico ───────────────────────────────────────────────────

export const DIAGNOSTICOS = [
  {
    sintoma: "Marca muitos gols mas toma muitos também",
    causas: [
      "Dois laterais ofensivos subindo simultaneamente",
      "Zagueiros destruidores participando muito do ataque",
      "Falta de Primeiro Volante ou cobertura defensiva no meio",
    ],
    solucoes: [
      "Troque um lateral ofensivo por um lateral defensivo",
      "Verifique o estilo dos zagueiros — evite dois destruidores ao mesmo tempo",
      "Adicione um Primeiro Volante para cobrir o espaço deixado pelo lateral",
    ],
  },
  {
    sintoma: "Time não funciona mesmo com bons jogadores",
    causas: [
      "Formação inadequada para os estilos de jogo disponíveis no elenco",
      "Estilos de jogo conflitantes ou mal alocados por posição",
      "Falta de jogadores com Ala Produtiva nas pontas",
    ],
    solucoes: [
      "Primeiro: mude a formação — isso sempre vem antes de trocar jogadores",
      "Garanta Ala Produtiva nos pontas (LWF/RWF)",
      "Atacante com Artilheiro ou Homem de Área",
      "Meia-atacante com Criativo ou Jogador de Infiltração",
    ],
  },
  {
    sintoma: "Time não cria chances de gol",
    causas: [
      "Ausência de jogadores com estilos criativos (Criativo, Armador, Ala Produtiva)",
      "Meio-campo excessivamente defensivo",
      "Atacante pivô sem jogadores de infiltração chegando na área",
    ],
    solucoes: [
      "Inclua Armador Criativo ou Orquestrador no meio para distribuir o jogo",
      "Use Ala Produtiva nos pontas para criar superioridade na ponta",
      "Se tiver Pivô, combine com Jogador de Infiltração que chegue para finalizar",
    ],
  },
  {
    sintoma: "Jogo bem mas não faço gols",
    causas: [
      "O atacante atual não tem o estilo adequado para converter as chances que o time gera",
      "Atacante Pivô sem chegadores ao redor para finalizar",
      "Falta de jogador resolutivo na área",
    ],
    solucoes: [
      "Trocar o atacante por um com estilo mais resolutivo: Artilheiro (finalização pura), Homem de Área (físico dentro da área), Jogador de Infiltração (chega de surpresa) ou Pivô + parceiro chegando",
      "Nenhum estilo é ruim por si só — a escolha depende do resto do time: Artilheiro para times que chegam muito na área, Infiltração para times que precisam de chegadas de segunda linha",
    ],
  },
  {
    sintoma: "Estou levando muito gol mesmo com o time bem montado",
    causas: [
      "Incompatibilidade de velocidade entre os zagueiros do usuário e os atacantes adversários — se o rival usa jogadores rápidos (ex: Mbappé, Vinícius Júnior, Lamine Yamal), um zagueiro lento simplesmente não consegue acompanhar mesmo com estilo e posicionamento corretos",
      "Problema específico de matchup de atributo, não de erro tático geral",
    ],
    solucoes: [
      "Antes de mexer na formação ou nos estilos, verificar a velocidade (PAC) dos zagueiros vs a velocidade dos atacantes adversários que mais marcaram",
      "Se o rival usa pontas/atacantes com PAC 90+, considerar zagueiros com PAC mais alto ou trocar a formação para ter mais cobertura defensiva na linha de fundo",
      "Não confundir esse padrão com erro de estilo de jogo — é incompatibilidade de atributo físico, não tático",
    ],
    observacao: "Se possível, inferir da imagem ou do contexto quais jogadores adversários mais marcaram e checar se têm velocidade acima de 88-90.",
  },
  {
    sintoma: "Tenho dois Meias Versáteis bons mas o meio não está marcando bem",
    causas: [
      "Dois Meias Versáteis cobrem razoavelmente bem, mas nenhum tem o comportamento de rastreio agressivo do Primeiro Volante (bot automático mesmo sem cursor) nem a perseguição do Destruidor",
      "O adversário consegue carregar a bola pelo meio sem ser pressionado com força suficiente",
    ],
    solucoes: [
      "Trocar para 1 Primeiro Volante + 1 Destruidor: o Primeiro Volante rastreia o portador mesmo sem o cursor de controle nele (bot automático), enquanto o Destruidor persegue de forma mais agressiva e fora de posição se necessário",
      "Alternativa menos radical: 1 Primeiro Volante + 1 Meia Versátil — mantém equilíbrio mas entrega mais cobertura automática",
    ],
  },
  {
    sintoma: "Ala Produtivo (ponta) não está rendendo",
    causas: [
      "Pode ser questão de atributos individuais insuficientes para a função, não de estilo errado",
      "Ala Produtiva depende de bons atributos de cruzamento, finalização, sucesso em dribles e passe — se um ou mais desses estiverem baixos, o estilo certo não resolve",
    ],
    solucoes: [
      "Antes de trocar o jogador, analisar os atributos individuais: cruzamento (CRO), finalização (SHO), taxa de sucesso em dribles e passe (PAS)",
      "Se os atributos estiverem adequados e o problema persistir, aí sim considerar trocar o jogador — mas o estilo Ala Produtiva continua sendo o correto para a posição",
      "Se cruzamento estiver alto mas finalização baixa, o jogador serve mais para servir do que finalizar — ajustar o posicionamento dos companheiros para aproveitar isso",
    ],
  },
  {
    sintoma: "Time não troca passe bem / saída de bola ruim / build-up travado",
    causas: [
      "PASSO 1 — atributos: verificar se os jogadores envolvidos na saída de bola têm bom passe alto e passe rasteiro (ideal: acima de 90). Se estiverem abaixo disso, o problema é de qualidade individual.",
      "PASSO 2 — formação: se os atributos de passe estão ok (ex: usando Luka Modrić, Xabi Alonso ou equivalentes), o problema provavelmente é a formação. A estrutura pode estar deixando o time sem um distribuidor de jogo bem posicionado.",
      "PASSO 3 — estilos de jogo: se já trocou a formação e ainda não resolveu, o problema está nos estilos dos jogadores no meio-campo. Dois volantes (Primeiro Volante) que não chegam ao ataque travam a criação.",
    ],
    solucoes: [
      "PASSO 1: antes de qualquer outra mudança, abre a ficha dos jogadores que deveriam distribuir o jogo e confere passe alto e passe rasteiro. Se ambos estiverem acima de 85-90 e mesmo assim o passe não flui, o jogador não é o problema — passa pro passo 2.",
      "PASSO 2 (formação): muda a formação. Talvez o time esteja sem um Armador Criativo (meia CMF/DMF que distribui o jogo), sem um Jogador de Infiltração (meia-atacante AMF/RCA que chega na área), ou sem um Artilheiro (atacante CF/SS que fixa a defesa e abre espaço). São papéis distintos em posições distintas — identificar qual está faltando na estrutura. A formação certa para o elenco faz mais diferença que trocar jogadores.",
      "PASSO 3 (estilos): se a formação não resolveu, troca os estilos de jogo dos meias. Dois Primeiros Volantes travam a criação — substitui por: 2 Meias Versáteis (mais equilíbrio), ou 1 Meia Versátil + 1 Armador Criativo (mais qualidade de passe), ou testa combinações até o jogo fluir.",
    ],
    observacao: "Siga sempre a ordem: 1º atributos → 2º formação → 3º estilos. Não pule etapas — troca de jogador é o último recurso.",
  },
  {
    sintoma: "Time cria e marca, mas sofre gols decisivos no fim da partida — não consigo evoluir de divisão",
    causas: [
      "Padrão clássico de dois laterais ofensivos + zagueiro lento ou Destruidor: o time ataca bem mas fica vulnerável nos últimos minutos quando está cansado e os laterais não voltam a tempo",
      "Falta de equilíbrio defensivo no meio-campo — sem Primeiro Volante cobrindo os espaços",
    ],
    solucoes: [
      "Trocar um lateral ofensivo por um defensivo — o defensivo fecha como terceiro zagueiro quando o outro lateral sobe",
      "Garantir ao menos um Primeiro Volante no meio para fazer a cobertura automática",
      "Se os dois zagueiros forem Destruidores, trocar um por um perfil mais estático defensivamente",
    ],
  },
];

// ── Serialização para o prompt ───────────────────────────────────────────────

/**
 * Converte toda a base de conhecimento em um bloco de texto compacto
 * pronto para ser injetado no prompt do Gemini.
 */
export function buildKnowledgeContext(): string {
  const lines: string[] = [];

  lines.push("=== CONHECIMENTO DO EFOOTBALL MOBILE ===");
  lines.push("");

  // Estilos por posição
  lines.push("--- ESTILOS DE JOGO POR POSIÇÃO ---");

  lines.push("PONTAS (LWF/RWF): o melhor estilo é 'Ala Produtiva' — priorize sempre.");

  lines.push("ATACANTES (CF/SS): Artilheiro (finalização pura) | Homem de Área (físico + área) | Pivô (estático, precisa de chegadores ao redor).");

  lines.push("MEIA-ATACANTE (AMF): Criativo (passes/visão) | Clássico Número 10 (organização pelo meio, variação do Armador Criativo — boa alternativa quando o time já funciona e quer mudar o estilo de camisa 10) | Jogador de Infiltração (chega na área para finalizar — mas pode deixar espaços).");

  lines.push("MEIO-CAMPO (CMF/DMF): Primeiro Volante (rastreia, faz bot, protege a defesa — pouco ofensivo) | Meia Versátil (marca e ataca) | Orquestrador (controle de ritmo, passe, não sobe muito) | Armador Criativo (passes de qualidade, mais ofensivo).");

  lines.push("LATERAIS (LB/RB): Lateral Ofensivo sobe e ataca. Lateral Defensivo recua e forma linha de três com os zagueiros quando o outro lateral sobe — o Primeiro Volante faz a cobertura no meio até o retorno. IMPORTANTE: só comente sobre o estilo dos laterais se ele estiver confirmado (visível na imagem ou informado pelo jogador). Se desconhecido, pergunte — não assuma que precisa de um defensivo.");

  lines.push("ZAGUEIROS (CB): Destruidor — persegue o adversário que carrega a bola, saindo da posição original. SOMENTE se os dois zagueiros são Destruidores confirmados + dois laterais Ofensivos confirmados é que o time fica exposto sistematicamente. Não afirme esse problema sem confirmar os dois lados.");

  lines.push("GOLEIRO: Goleiro Ofensivo em geral não prejudica; cuidado apenas em casos extremos.");

  lines.push("");
  lines.push("--- REGRAS TÁTICAS FIXAS ---");

  for (const r of REGRAS_TATICAS) {
    lines.push(`[${r.titulo}] ${r.regra}${(r as { solucao?: string }).solucao ? " Solução: " + (r as { solucao?: string }).solucao : ""}`);
  }

  lines.push("");
  lines.push("--- DIAGNÓSTICOS DE PROBLEMA ---");

  for (const d of DIAGNOSTICOS) {
    lines.push(`Sintoma: "${d.sintoma}"`);
    lines.push(`  Causas prováveis: ${d.causas.join(" | ")}`);
    lines.push(`  Soluções: ${d.solucoes.join(" | ")}`);
    const obs = (d as { observacao?: string }).observacao;
    if (obs) lines.push(`  Observação: ${obs}`);
  }

  lines.push("");
  lines.push("=== FIM DO CONHECIMENTO ===");

  return lines.join("\n");
}
