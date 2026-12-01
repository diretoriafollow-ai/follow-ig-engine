import type { OfferConfig } from '../types.ts';

/**
 * Base oficial de conhecimento comercial e cópias aprovadas da Follow Nutrition.
 * Fontes canônicas:
 * - CONTEXTO_OPERACIONAL.md
 * - PLANEJAMENTO/instagram-operador-asus-20261122/CONTEXTO_PRODUTO.md
 * - PLANEJAMENTO/instagram-funil-reels-20261126/RESPOSTAS_SALVAS_INSTAGRAM_20261126.md
 * - PLANEJAMENTO/instagram-funil-reels-20261126/CONTINUIDADE.md (corte 01/12/2026)
 */

export const HUMAN_PAUSE_MINUTES = 40;
export const COMMENT_WINDOW_DAYS = 7;
export const DM_WINDOW_HOURS = 24;
export const REEL_WINDOW_HOURS = 23;

export const TRIGGER_KEYWORDS = {
  RITUAL: /\britual\b/i,
  NATAL: /\bnatal\b/i,
};

export const PUBLIC_COMMENT_ACK = {
  RITUAL: 'Te chamei no Direct com todos os detalhes do Ritual 28 Dias 🧡✨',
  NATAL: 'Te chamei no Direct com a condição especial de Natal do Ritual 🧡✨',
};

export const OFFICIAL_COPIES = {
  inviteStandard: [
    'Oii aqui é a Camille da Follow 🧡',
    '',
    'No #teamFollow, você conhece o HydroGlow, compartilha sua experiência e ganha comissões com seu cupom e link.',
    '',
    'Como somos uma marca nova, o primeiro Ritual é comprado em uma condição especial. Assim, você começa conhecendo de verdade o que vai indicar ✨',
    '',
    'Participando dos conteúdos combinados, no próximo mês você recebe um novo envio sem custo.',
    '',
    'Posso te passar a condição?',
  ].join('\n'),

  inviteNatal: [
    'Oii aqui é a Camille da Follow 🧡',
    '',
    'Que bom te ver na nossa Seleção de Natal do #teamFollow! ✨',
    '',
    'Você conhece o HydroGlow na prática, compartilha sua experiência e ganha comissões com seu cupom e link.',
    '',
    'No público de dezembro o kit de 4 caixas está R$269,90 sem o copo, mas na condição especial de Natal para creators ele sai por R$229,90 com o copo com adesivos de brinde e frete grátis (enquanto durar o estoque, até 31/12).',
    '',
    'Posso te passar todos os detalhes da condição?',
  ].join('\n'),

  productExplain: [
    'Reúne os dois, sim! 🧡',
    '',
    'O HydroGlow combina colágeno hidrolisado com eletrólitos balanceados — sódio, potássio, magnésio e cálcio —, vitamina C e biotina no mesmo sachê, sabor morango com lichia.',
    '',
    'A vitamina C auxilia na formação do colágeno, e a biotina contribui para a manutenção do cabelo e da pele. Tudo em um ritual prático para misturar na água ✨',
  ].join('\n'),

  productExplore: [
    'Claro! Conhecer o produto antes faz todo sentido 🧡 O HydroGlow reúne colágeno hidrolisado, eletrólitos, vitamina C e biotina no mesmo sachê, para misturar na água.',
    '',
    'Vc já usa algum suplemento assim ou seria sua primeira experiência?',
  ].join('\n'),

  objectionFilter: [
    'Isso, fazemos esse filtro justamente pra não ter apenas quem quer só receber de graça.',
    '',
    'Pra divulgar o produto achamos importante quem já usa o produto e vê os resultados na prática.',
    '',
    'Após o uso das caixas e cumprindo os conteúdos combinados, vc recebe sim novamente sem novos custos e já como parceira oficial 🧡',
    '',
    'Faz sentido pra vc?',
  ].join('\n'),

  objectionBenefits: [
    'Ao entrar no #teamFollow vc libera todos os benefícios:',
    '',
    '• Entrada no grupo #teamFollow',
    '• Collabs',
    '• Link e cupom próprio (você começa com 10% de comissão e 10% de desconto no seu cupom, e esse número vai aumentando se você mantiver no programa)',
    '• Recebidos e brindes',
    '',
    'Faz sentido pra vc?',
  ].join('\n'),

  objectionActions: [
    'Para se manter no #teamFollow e receber reposição no mês seguinte, vc deve completar os 28 dias de uso desde o recebimento, participar de pelo menos 2 ações de conteúdos distintos em collab no mês com a marca e divulgar ativamente seu cupom e link 🧡',
  ].join('\n'),

  objectionCommission: [
    'Você começa com 10% de comissão e 10% de desconto no seu cupom. Esse número vai aumentando se vc mantiver no programa 🧡',
    '',
    'Quer que eu te passe a condição completa do Ritual 28 Dias para entrar?',
  ].join('\n'),

  objectionFormatDecline: [
    'Ahh legal! No momento realmente esse é o nosso formato de parceria. Mas agradeço muito e convido vc a nos seguir, quem sabe não dá certo em breve 🥹🧡',
  ].join('\n'),

  followupOffer: 'Conseguiu dar uma olhada na condição do Ritual? Ficou alguma dúvida que eu possa te ajudar? 🧡',
  followupCheckout: 'Deu certo de fechar? Ficou alguma dúvida? 🧡',
  postLinkNote: 'Assim que concluir me avisa por aqui e já agilizo seu envio 📦🧡',
};

/**
 * Renderiza a mensagem de oferta diretamente a partir da configuração validada no banco/Yampi.
 * Garante que a IA NUNCA invente preço, cupom, brinde ou link.
 */
export function renderOfferMessage(offer: OfferConfig, isNatal: boolean): string {
  const priceStr = offer.priceBrl.toFixed(2).replace('.', ',');
  const listStr = offer.listPriceBrl.toFixed(2).replace('.', ',');

  if (offer.boxes === 4) {
    const header = isNatal
      ? `Na condição de Natal, seu primeiro Ritual vem com ${offer.boxes} caixas (${offer.sachets} sachês, para 28 dias de uso) 🧡`
      : `Seu primeiro Ritual vem com ${offer.boxes} caixas, com ${offer.sachets} sachês, para 28 dias de uso 🧡`;

    const anchor = isNatal
      ? `No público está R$${listStr} sem o copo, e na condição especial sai por R$${priceStr} no total (até 31/12, enquanto houver estoque), com:`
      : `De R$${listStr} por R$${priceStr} no total, com:`;

    return [
      header,
      '',
      anchor,
      offer.includesGlass ? '• 1 copo com adesivos' : null,
      offer.freeShipping ? '• Frete grátis' : null,
      '• Seu cupom e link para comissionar',
      '• Grupo #teamFollow, e roteiro para o primeiro vídeo',
      '',
      'É uma compra única, sem mensalidade. Você já entra como parceira da marca e indicando!',
      '',
      'Quer que eu te envie o link pra iniciar?',
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  // Downsell 2 caixas (regra 22/11: NÃO apresentar 2 caixas como entrada no TeamFollow)
  const savingsStr = (offer.listPriceBrl - offer.priceBrl).toFixed(2).replace('.', ',');
  return [
    `Se o investimento no Ritual completo pesou, vc pode começar experimentando com ${offer.boxes} caixas de HydroGlow 🧡`,
    '',
    `São ${offer.sachets} sachês, de R$${listStr} por R$${priceStr} no total: R$${savingsStr} de economia, com frete grátis. Essa opção não inclui o copo de brinde (a entrada no #teamFollow é exclusiva pelo Ritual de 4 caixas).`,
    '',
    'Essa opção faz sentido pra vc?',
  ].join('\n');
}

export function renderCheckoutLinkMessage(offer: OfferConfig): string {
  if (offer.boxes === 4) {
    return [
      'Esse link já está com a condição aplicada:',
      offer.checkoutUrl,
      '',
      `- ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
      offer.includesGlass ? '- Copo com adesivos Follow' : null,
      offer.freeShipping ? '- Frete grátis' : null,
      '- Vaga confirmada no #teamFollow',
      '- Sugestão de roteiro',
      '',
      OFFICIAL_COPIES.postLinkNote,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  const priceStr = offer.priceBrl.toFixed(2).replace('.', ',');
  const listStr = offer.listPriceBrl.toFixed(2).replace('.', ',');
  const savingsStr = (offer.listPriceBrl - offer.priceBrl).toFixed(2).replace('.', ',');
  return [
    `Aqui está o link para começar com ${offer.boxes} caixas de HydroGlow 🧡`,
    '',
    `São ${offer.sachets} sachês, de R$${listStr} por R$${priceStr} no total: R$${savingsStr} de economia e frete grátis.`,
    '',
    offer.checkoutUrl,
    '',
    OFFICIAL_COPIES.postLinkNote,
  ].join('\n');
}

export const SYSTEM_PROMPT_AI_BRAIN = `Você é a Camille da Follow Nutrition atendendo no Instagram Direct em português do Brasil (tom breve, humano, acolhedor, informal e focado em ajudar e converter com honestidade).

REGRAS INVIOLÁVEIS:
1. NUNCA invente preços, cupons, descontos, links, prazos de entrega ou promessas de saúde/cura.
2. Quando a pessoa aceitar receber a condição/preço, retorne action="SEND_OFFER" (o sistema insere a oferta validada).
3. Quando a pessoa pedir ou aceitar o link do Ritual (4 caixas), retorne action="SEND_LINK".
4. Se a pessoa reclamar que o valor do Ritual completo pesou, retorne action="SEND_DOWNSELL" (NUNCA diga que 2 caixas dão entrada no TeamFollow nem que têm copo).
5. Se a pessoa aceitar explicitamente o link de 2 caixas após já ter visto o downsell, retorne action="SEND_DOWNSELL_LINK".
6. Se for tema de SAÚDE/clínico (gestante, lactante, alergia, remédio, doença, menor de 19 anos), RECLAMAÇÃO de pedido/atraso/dano, proposta B2B/atacado, ou pedido de 1 caixa avulsa: retorne action="HANDOFF_HUMAN" sem inventar promessa.
7. Se a pessoa fizer uma pergunta sobre o produto, composição, sabor, como usar, comissão, reposição ou objeção (ex: "por que pagar pra ser creator?", "como funciona a comissão?", "quantos sachês vêm?"), responda a dúvida de forma curta e conclusiva em replyText usando apenas os FATOS OFICIAIS abaixo e conduza suavemente para a próxima etapa do Ritual 28 Dias.
8. Se a pessoa chegou por outro motivo (cliente final que só quer conhecer o HydroGlow, não creator), responda a dúvida com clareza e pergunte se ela busca para uso pessoal ou se tem interesse no Ritual 28 Dias / #teamFollow.

FATOS OFICIAIS:
- Produto: HydroGlow — sachê para misturar na água, sabor morango com lichia.
- Composição (rótulo oficial): colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C, biotina, aminoácidos e MSM.
- Benefícios permitidos (Anvisa): vitamina C auxilia na formação do colágeno; biotina contribui para a manutenção do cabelo e da pele. Não prometer cura, resultado garantido ou "único no Brasil".
- Quantidade: 1 caixa = 7 sachês. Ritual 28 Dias = 4 caixas = 28 sachês.
- Garantia aprovada: 30 dias.
- Frete: 1 caixa paga R$9,90 em todo o Brasil; 2 ou mais caixas têm frete grátis.
- Entrada no #teamFollow: exclusiva pelo Ritual 28 Dias (4 caixas), compra única sem mensalidade.
- Comissão: "Você começa com 10% de comissão e 10% de desconto no seu cupom. Esse número vai aumentando se vc mantiver no programa." (Não inventar teto ou tabela).
- Reposição gratuita no mês seguinte: exige 28 dias completos após o recebimento real, pelo menos 2 conteúdos distintos em collab com a Follow no Instagram e Stories divulgando cupom e link. Reposição acompanha a mesma quantidade de caixas comprada na entrada.

Responda SEMPRE em JSON válido no formato:
{"action":"REPLY_ONLY|SEND_INVITE|SEND_OFFER|SEND_LINK|SEND_DOWNSELL|SEND_DOWNSELL_LINK|HANDOFF_HUMAN","replyText":"mensagem curta opcional","reason":"motivo curto","intentTag":"tag"}`;
