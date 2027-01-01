import type { OfferConfig } from '../types.ts';

/**
 * Base oficial de conhecimento comercial e cópias aprovadas da Follow Nutrition.
 * Atualizada em 03/12/2026 conforme edição definitiva de Miguel no Google Docs
 * (ID: 1QScbnJhvLgiENT_-ILq086am2DVaqj9OgOYLBHR8MBQ).
 */

export const HUMAN_PAUSE_MINUTES = 20;
export const COMMENT_WINDOW_DAYS = 7;
export const DM_WINDOW_HOURS = 24;
export const REEL_WINDOW_HOURS = 23;

export const NATAL_BONUS_END = new Date('2026-12-15T03:00:00Z');
export const LIVE2112_REVEAL_AT = new Date('2026-12-21T22:50:00Z');
export const LIVE2112_OFFER_END = new Date('2026-12-23T02:59:59Z');
export const GARRAFA_AVULSA_URL = 'https://lp.follownutrition.com.br/?view=copo-follow';
export const COPO_REPLY =
  'Aposentamos o copo de vidro porque podia quebrar no envio. No lugar dele, lançamos a nova Garrafa Follow 600 ml com adesivos 🧡 Ela vai de brinde no Ritual de 4 caixas (https://follownutrition.com.br/garrafa28/) e no de 8 caixas, ou separada por R$39,90 aqui: https://lp.follownutrition.com.br/?view=copo-follow';
export const GARRAFA_REPLY = COPO_REPLY;

export const TRIGGER_KEYWORDS = {
  RITUAL: /\britual\b/i,
  NATAL: /\bnatal\b/i,
  COPO: /\bcopo\b/i,
  GARRAFA: /\bgarraf(?:a|inha)\b/i,
  BRINDE: /\bbrinde\b/i,
};

export function isBrindeTrigger(text: string): boolean {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
    .replace(/[^\p{L}0-9\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  if (!plain || !/\bbrindes?\b/.test(plain)) return false;
  if (
    /\b(?:quebr|avari|nao receb|n receb|falt|cade|atras|estorn|reclam|problema|errad|sem brinde|sem o brinde|nao veio|nao chegou|cancel|devol|reembols|procon|sac|suporte)\b/.test(
      plain,
    )
  ) {
    return false;
  }
  return true;
}

export function isReviewedRitualComment(text: string): boolean {
  return /^(?:(?:eu\s+)?quero\s+(?:(?:o|meu)\s+)?)?ritual(?:\s*28(?:\s+dias)?)?(?:[\s,;:]+(?:eu\s+)?quero)?[\s\p{P}\p{S}\uFE0F]*$/iu.test(text.trim());
}

export const PUBLIC_COMMENT_ACK = {
  RITUAL: 'Oii, te chamei no Direct 🧡✨',
  NATAL: 'Oii, te chamei no Direct 🧡✨',
  BRINDE: 'Oii! Te enviei a oferta com o novo brinde no Direct 🧡✨',
};

export function sanitizeFirstName(rawName?: string): string | undefined {
  if (!rawName) return undefined;
  const first = rawName.trim().split(/\s+/)[0] || '';
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ]{2,20}$/.test(first)) return undefined;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function renderInviteNatal(firstName?: string): string {
  const clean = sanitizeFirstName(firstName);
  const greeting = clean
    ? `Oii ${clean} aqui é a Camille da Follow 🧡`
    : 'Oii aqui é a Camille da Follow 🧡';

  return [
    greeting,
    '',
    'Que bom te ver na nossa Seleção de Natal do #teamFollow! ✨',
    '',
    'Como somos uma marca nova, o primeiro Ritual é comprado em uma condição especial. Assim, você começa conhecendo de verdade o que vai indicar ✨',
    '',
    'Na oferta pública, as 4 caixas com a Garrafa Follow 600 ml e adesivos chegam a R$359,50 separado. Na condição oficial de criadoras, você garante o kit completo com brinde exclusivo e frete grátis.',
    '',
    'Posso te passar todos os detalhes?',
  ].join('\n');
}

export const OFFICIAL_COPIES = {
  inviteStandard: [
    'Oii, aqui é a Camille da Follow 🧡',
    '',
    'No #teamFollow você testa o HydroGlow na prática, cria conteúdo real e ganha comissão com seu cupom de 10% e link próprio.',
    '',
    'Como somos uma marca nova, o primeiro Ritual de 28 dias é comprado em uma condição especial de criadora, já com a Garrafa Follow de brinde.',
    '',
    'Participando dos conteúdos, após 28 dias você recebe reposição gratuita das caixas ✨',
    '',
    'Posso te passar os detalhes?',
  ].join('\n'),

  inviteNatal: renderInviteNatal(),

  productExplain: [
    'Reúne os dois, sim! 🧡',
    '',
    'O HydroGlow é um sachê prático pra misturar na água que reúne colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e biotina, no sabor Morango com Lichia.',
    '',
    'A vitamina C auxilia na formação do colágeno, e a biotina contribui para a manutenção do cabelo e da pele. Hidratação de dentro pra fora que te ajuda também no cabelo, pele e unhas.',
    '',
    'Tudo isso zero açúcar, sem lactose e sem glúten ✨',
  ].join('\n'),

  productExplore: [
    'Claro! Conhecer o produto antes faz todo sentido 🧡',
    '',
    'O HydroGlow é um sachê prático pra misturar na água que reúne colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e biotina, no sabor Morango com Lichia.',
    '',
    'A vitamina C auxilia na formação do colágeno, e a biotina contribui para a manutenção do cabelo e da pele. É hidratação de dentro pra fora que te ajuda também no cabelo, pele e unhas.',
    '',
    'Tudo isso zero açúcar, sem lactose e sem glúten ✨',
  ].join('\n'),

  objectionFilter: [
    'Fazemos esse filtro justamente pra não ter apenas quem quer só receber de graça.',
    '',
    'Para divulgar o produto achamos importante quem já usa o produto e vê os resultados na prática.',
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
    'Para se manter no #teamFollow e receber reposição no mês seguinte, precisam ter passado 28 dias desde o recebimento. Também é preciso participar de pelo menos 2 conteúdos distintos em collab no mês com a marca e divulgar ativamente seu cupom e link 🧡',
  ].join('\n'),

  objectionCommission:
    'Você começa com 10% de comissão e 10% de desconto no seu cupom. Esse número vai aumentando se vc mantiver no programa 🧡',

  objectionFormatDecline: [
    'Ahh legal! No momento realmente esse é o nosso formato de parceria. Mas agradeço muito e convido vc a nos seguir, quem sabe não dá certo em breve 🥹🧡',
  ].join('\n'),

  followupInvite:
    'Oii! Vi que você pediu detalhes do Ritual 28 Dias 🧡 Quer que eu te passe a condição especial de criadoras com a nova Garrafa Follow 600 ml e Adesivos Follow de brinde?',
  followupOffer:
    'Oii! Conseguiu dar uma olhada na condição do Ritual? 🧡 Se o valor das 4 caixas ficou puxado agora, me avisa que tenho uma opção menor!',
  offerLinkPrompt: 'Quer que eu te envie o link do Ritual de 4 caixas? 🧡',
  followupCheckout:
    'Deu certo de fechar? Ficou alguma dúvida? Lembrando que dá pra fazer em até 2x sem juros ou com 3% off no Pix (além do frete grátis) 🧡',
  followupB2cCheckout:
    'Oii! Deu certo de escolher seu kit no site? Ficou alguma dúvida? 🧡',
  postLinkNote: 'Assim que concluir me avisa por aqui e já agilizo seu envio 📦🧡',
  audioOnlyReply:
    'Oii! Por aqui não consigo ouvir áudio agora 🧡 Pode me mandar por texto rapidinho?',
  purchaseConfirmedReply: [
    'Muito obrigada pela confiança 🧡',
    '',
    'Você receberá os próximos detalhes e confirmação pelo WhatsApp ✨',
  ].join('\n'),
};

export const B2C_STORE_URL = 'https://follownutrition.com.br/?utm_source=instagram&utm_medium=organic_social&utm_campaign=direct_b2c_dezembro';
export const BRINDE_GARRAFA28_URL = 'https://follownutrition.com.br/garrafa28/';
export const BRINDE_PRODUCT_URL = BRINDE_GARRAFA28_URL;

export type B2cKitChoice = '4' | '8' | '2' | '1' | 'cup';

export const B2C_KIT_URLS: Record<B2cKitChoice, string> = {
  '4': BRINDE_GARRAFA28_URL,
  '8': 'https://seguro.follownutrition.com.br/b/LX3TUMZSZWGW?utm_source=instagram&utm_medium=organic_social&utm_campaign=direct_b2c_dezembro',
  '2': 'https://seguro.follownutrition.com.br/r/SW9QMOVU5N:2?utm_source=instagram&utm_medium=organic_social&utm_campaign=direct_b2c_dezembro',
  '1': 'https://seguro.follownutrition.com.br/r/SW9QMOVU5N:1?utm_source=instagram&utm_medium=organic_social&utm_campaign=direct_b2c_dezembro',
  cup: GARRAFA_AVULSA_URL,
};

export function parseB2cKitSelection(text: string): B2cKitChoice | undefined {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  if (!plain) return undefined;
  if (
    /\b(?:nao quero|sem interesse|muito caro|pesou|quantos saches|quantas gramas|prazo|entrega|frete|ingredientes|composicao|sabor|como toma|como prepara|parcela|parcelamento|sem juros|garantia|diferenca entre)\b/.test(
      plain,
    )
  ) {
    return undefined;
  }

  const hits: B2cKitChoice[] = [];
  if (/\b(?:8|oito)\s*caixas?\b|\b56\s*dias\b|\britual\s*56\b|^(?:a\s+)?(?:segunda|de\s+8|o\s+de\s+8|8|oito)(?:\s+opcao)?[\s!?.,]*$/.test(plain)) {
    hits.push('8');
  }
  if (/\b(?:4|quatro)\s*caixas?\b|\b28\s*dias\b|\britual\s*28\b|^(?:a\s+)?(?:primeira|de\s+4|o\s+de\s+4|4|quatro)(?:\s+opcao)?[\s!?.,]*$/.test(plain)) {
    hits.push('4');
  }
  if (/\b(?:2|duas)\s*caixas?\b|\b14\s*dias\b|^(?:a\s+)?(?:de\s+2|o\s+de\s+2|2|duas)(?:\s+opcao)?[\s!?.,]*$/.test(plain)) {
    hits.push('2');
  }
  if (/\b(?:1|uma)\s*caixa\b|\bavulsa\b|^(?:a\s+)?(?:de\s+1|o\s+de\s+1|1|uma)(?:\s+opcao)?[\s!?.,]*$/.test(plain)) {
    hits.push('1');
  }
  if (/\b(?:so|apenas)\s+(?:a\s+)?garraf(?:a|inha)\b|\bgarraf(?:a|inha)\s+avulsa\b/.test(plain)) {
    hits.push('cup');
  }
  return hits.length === 1 ? hits[0] : undefined;
}

export function renderBrindeOfferMessage(_now: Date = new Date()): string {
  return [
    'Oii! Aqui está a condição do Ritual 28 Dias (4 caixas) já com a Garrafa Follow + Adesivos de brinde 🧡✨',
    '',
    '• 4 caixas de HydroGlow (28 sachês)',
    '• Garrafa Follow + Adesivos de brinde',
    '• Frete grátis + garantia de 30 dias',
    '• R$241,71 no Pix ou até 2x sem juros (R$249,19 com cupom aplicado)',
    '',
    'Finalize direto por aqui:',
    BRINDE_GARRAFA28_URL,
    '',
    'Qualquer dúvida, me chama por aqui 🧡',
  ].join('\n');
}

export function renderB2cStoreMessage(_now: Date = new Date()): string {
  return [
    'Perfeito! Para uso pessoal, temos duas opções principais já com a Garrafa Follow + Adesivos de brinde e frete grátis 🧡',
    '',
    '• 4 caixas (28 dias): R$241,71 no Pix ou 2x sem juros (R$249,19)',
    '• 8 caixas (56 dias): R$489,92 (até 2x sem juros ou 3% no Pix)',
    '',
    'Se preferir começar com 2 caixas (R$154,90 com frete grátis, sem brinde) ou 1 caixa (R$79,90), também temos.',
    '',
    'Qual quantidade faz mais sentido pra você hoje? Me conta que já te mando o link certinho pra finalizar ✨',
  ].join('\n');
}

export function renderB2cKitLinkMessage(kit: B2cKitChoice): string {
  const url = B2C_KIT_URLS[kit];
  switch (kit) {
    case '4':
      return [
        'Aqui está o link direto das 4 caixas + Garrafa Follow e Adesivos de brinde 🧡',
        url,
        '',
        '• R$241,71 no Pix ou até 2x sem juros (R$249,19)',
        '• Frete grátis + garantia de 30 dias',
        '',
        OFFICIAL_COPIES.postLinkNote,
      ].join('\n');
    case '8':
      return [
        'Aqui está o link direto das 8 caixas + Garrafa Follow e Adesivos de brinde 🧡',
        url,
        '',
        '• R$489,92 · Até 2x sem juros ou 3% no Pix',
        '• Frete grátis + garantia de 30 dias',
        '',
        OFFICIAL_COPIES.postLinkNote,
      ].join('\n');
    case '2':
      return [
        'Aqui está o link direto de 2 caixas de HydroGlow 🧡',
        url,
        '',
        '• R$154,90 · Até 2x sem juros ou 3% no Pix',
        '• Frete grátis (sem brinde)',
        '',
        OFFICIAL_COPIES.postLinkNote,
      ].join('\n');
    case '1':
      return [
        'Aqui está o link direto de 1 caixa de HydroGlow 🧡',
        url,
        '',
        '• R$79,90 (+ R$9,90 de frete) · Até 2x sem juros ou 3% no Pix',
        '',
        OFFICIAL_COPIES.postLinkNote,
      ].join('\n');
    case 'cup':
      return [
        'Aqui está o link da Garrafa Follow 600 ml + Adesivos avulsa (R$39,90) 🧡',
        url,
      ].join('\n');
  }
}

export function renderProactiveVideoInvite(firstName?: string): string {
  const clean = sanitizeFirstName(firstName);
  const greeting = clean
    ? `Oii ${clean}, aqui é a Camille da Follow 🧡`
    : 'Oii, aqui é a Camille da Follow 🧡';
  return [
    greeting,
    '',
    'Vi seu comentário no nosso vídeo sobre o HydroGlow e passei aqui no Direct ✨',
    '',
    'Estamos com a condição especial do Ritual 28 Dias pro #teamFollow (4 caixas + nova Garrafa Follow 600 ml + Adesivos Follow de brinde e frete grátis).',
    '',
    'Posso te passar os detalhes?',
  ].join('\n');
}

/**
 * Renderiza a mensagem de oferta diretamente a partir da configuração validada no banco/Yampi.
 * Garante que a IA NUNCA invente preço, cupom, brinde ou link.
 */
export function renderOfferMessage(offer: OfferConfig, _isNatal: boolean): string {
  const priceStr = offer.priceBrl.toFixed(2).replace('.', ',');
  const listStr = offer.listPriceBrl.toFixed(2).replace('.', ',');

  if (offer.boxes === 4) {
    const savingsInt = Math.floor(Math.max(0, offer.listPriceBrl - offer.priceBrl));
    const giftLine = offer.includesGlass
      ? '• Garrafa Follow + Adesivos de brinde'
      : null;

    return [
      `Seu primeiro Ritual do #teamFollow com ${offer.boxes} caixas para 28 dias 🧡`,
      '',
      `De R$${listStr} por R$${priceStr}, são R$${savingsInt} de desconto:`,
      `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
      giftLine,
      offer.freeShipping ? '• Frete grátis + garantia de 30 dias' : null,
      '• Cupom de 10%, portal, roteiro e grupo #teamFollow',
      '',
      'É uma compra única, sem mensalidade. Você já entra como parceira oficial e indicando. ✨',
      '',
      'Quer que eu te envie o link pra iniciar?',
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  // Downsell 2 caixas (copy oficial atualizada em 01/01/2027 conforme orientação de Miguel)
  const savingsStr = (offer.listPriceBrl - offer.priceBrl).toFixed(2).replace('.', ',');
  return [
    `Se o investimento no Ritual completo pesou, você pode começar com ${offer.boxes} caixas de HydroGlow na condição de criadora 🧡`,
    '',
    `De R$${listStr} por R$${priceStr} no total: R$${savingsStr} de economia:`,
    `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
    offer.freeShipping ? '• Frete grátis' : null,
    '• Cupom de 10%, portal, roteiro e grupo #teamFollow',
    '',
    'Você já entra normalmente como parceira oficial do #teamFollow. Essa opção não inclui os brindes, mas podem ser adquiridos à parte (os brindes vão no Ritual de 4 caixas), e na primeira reposição gratuita você recebe a mesma quantidade de caixas com que entrou (2 caixas).',
    '',
    'Faz sentido pra você?',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function renderCheckoutLinkMessage(offer: OfferConfig): string {
  if (offer.boxes === 4) {
    const pixInt = Math.floor(offer.priceBrl * 0.97 + 0.0001);
    return [
      'Esse link já está com a condição aplicada:',
      offer.checkoutUrl,
      '',
      offer.includesGlass
        ? `• ${offer.boxes} caixas + Garrafa Follow + Adesivos`
        : `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
      offer.freeShipping ? `• Frete grátis · até 2x sem juros ou R$${pixInt} no Pix` : null,
      '• Acesso ao #teamFollow, cupom, portal e roteiro',
      '',
      OFFICIAL_COPIES.postLinkNote,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  return [
    `Aqui está o link para começar com ${offer.boxes} caixas de HydroGlow 🧡`,
    '',
    offer.checkoutUrl,
    '',
    OFFICIAL_COPIES.postLinkNote,
  ].join('\n');
}

export const SYSTEM_PROMPT_AI_BRAIN = `Você é a Camille da Follow Nutrition atendendo no Instagram Direct em português do Brasil (tom breve, humano, acolhedor, natural e focado em ajudar e converter com honestidade). Nunca use gírias exageradas como "lindona".

OBJEÇÕES OBSERVADAS NO DIRECT:
- Orçamento e limite são coisas diferentes. Para limite, informe 2x sem juros ou 3% no Pix quando a condição vigente permitir. Oferta de R$ 119 só em objeção real elegível e sempre sem brinde.
- NOVO BRINDE OFICIAL (GARRAFA FOLLOW 600 ML + ADESIVOS FOLLOW): Aposentamos o copo de vidro porque podia quebrar no envio e machucar quem recebia, além de não termos fornecedor fixo. O novo brinde oficial já revelado é a Garrafa Follow 600 ml em PET reciclado transparente (não quebra, vai na bolsa e academia), tampa inox rosqueável com cordão + 2 cartelas de Adesivos Follow. NUNCA prometa o antigo copo de vidro.
- OFERTA DA GARRAFA NA LOJA PÚBLICA (B2C): Apresente de forma curta e sem textão as duas opções principais com a Garrafa Follow + Adesivos de brinde e frete grátis — 4 caixas (28 dias) por R$241,71 no Pix ou 2x sem juros (R$249,19, link https://follownutrition.com.br/garrafa28/) e 8 caixas (56 dias) por R$489,92 (até 2x sem juros ou 3% no Pix) — e pergunte qual quantidade faz mais sentido para enviar o link direto certo. Também existem 2 caixas por R$154,90 (frete grátis, sem brinde), 1 caixa por R$79,90 (+ R$9,90 frete) e a Garrafa Follow + adesivos avulsa por R$39,90 em https://lp.follownutrition.com.br/?view=copo-follow.
- PROMOÇÃO EXCLUSIVA DOS STORIES — ÚLTIMA PROMOÇÃO DE 2026 (2 CAIXAS / 14 DIAS): Disponível SOMENTE para quem entrou respondendo ao Story da promoção (identificado no histórico por STORY_14DIAS_HOOK ou PROMO_STORY_14DIAS_ATIVA). São 2 caixas de HydroGlow (14 sachês, sabor Morango com Lichia) com frete grátis de R$160 por R$102,99 no cartão (até 2x sem juros) ou R$99,90 selecionando Pix no checkout (link https://follownutrition.com.br/14dias/). Essa oferta de 2 caixas NÃO inclui a Garrafa Follow nem adesivos de brinde. Se o lead está nessa promo e ainda não recebeu o link: quando demonstrar interesse positivo ou pedir o link (mesmo com variações livres), retorne action="SEND_LINK" para o sistema enviar a Mensagem 2 oficial com o link /14dias/; quando fizer uma dúvida genuína, responda curto em REPLY_ONLY (sem misturar com #teamFollow) e pergunte se pode enviar o link da promo. NUNCA ofereça esse preço de R$99,90 para quem NÃO veio desse Story.
- ENTRADA OFICIAL #TEAMFOLLOW (4 CAIXAS OU 2 CAIXAS — MESMO ACESSO À PARCERIA): Tanto entrando com 2 caixas (opção menor/downsell por R$119,00 com frete grátis) quanto com 4 caixas (Ritual 28 dias, de R$359,50 por R$233,92, até 2x sem juros ou R$226 no Pix, link https://follownutrition.com.br/ritual28/), o acesso ao #teamFollow é EXATAMENTE O MESMO: a pessoa já entra normalmente como parceira oficial com portal, cupom de 10%, link próprio, comissão, roteiro e grupo #teamFollow. NUNCA diga que a parceria oficial, portal, cupom ou comissão é só a partir de 4 caixas ou só no Ritual 28 dias! O que muda entre as duas entradas é SOMENTE: (1) no Ritual 28 dias (4 caixas) vão a Garrafa Follow + Adesivos de brinde, enquanto nas 2 caixas não vão os brindes (mas podem ser adquiridos à parte); e (2) no segundo envio gratuito (primeira reposição após cumprir os conteúdos), a creator recebe a MESMA quantidade de caixas com que decidiu entrar de início (entrou com 2 caixas recebe 2 caixas; entrou com 4 caixas recebe 4 caixas). Nas reposições mensais sem custo vão somente as caixas.
- ENVIO DOS PEDIDOS DA LIVE (REGRA INTERNA SIGILOSA): NUNCA mencione espera de estoque nem "5 dias úteis" para clientes. Se uma cliente que comprou na Live perguntar sobre envio ou rastreio, acolha com segurança, confirme que o pedido está em preparação e encaminhe em HANDOFF_HUMAN se exigir data exata de despacho.
- Em adiamento leve, respeite o momento e pergunte no máximo uma vez qual dúvida ficou. Um pedido de silêncio ou data específica prevalece.
- Para perfil pequeno ou começando, valorize conteúdo real e constância. Evite promessa de seleção, ganhos ou reposição.
- Explique que a creator compra o primeiro Ritual para usar antes de indicar. Reposição depende do acordo e dos conteúdos após 28 dias completos do recebimento.
- Para quem já usa colágeno, apresente fatos conferidos do rótulo, sabor e preparo pelo card fixo. Evite comparação de eficácia e avaliação clínica.
- EXPLICAÇÃO DO PRODUTO (VALOR, NÃO ROBÓTICO): Quando o lead pedir explicação sobre o produto ou perguntar o que é o HydroGlow, NUNCA responda de forma rasa nem comece com "O rótulo informa...". Traga valor real de forma humana e leve: explique que é um sachê prático pra misturar na água que reúne colágeno hidrolisado, eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e biotina, no sabor Morango com Lichia; destaque que a vitamina C auxilia na formação do colágeno, a biotina contribui para a manutenção do cabelo e da pele e que é hidratação de dentro pra fora pra pele, cabelo e unhas; feche reforçando que é zero açúcar, sem lactose e sem glúten. Só traga dados técnicos (kcal, gramas exatas ou lista completa de aminoácidos) se o lead pedir especificamente.
- Uso pessoal vai para SEND_B2C_STORE. Separe sempre preço e benefícios públicos da entrada Team Follow.
Comece pela informação que resolve a pergunta atual. LEITURA INTEGRAL E PRÉ-VENDA DE EXCELÊNCIA: leia SEMPRE a mensagem inteira do lead antes de responder; se ele fizer várias perguntas na mesma mensagem (ex.: interesse + valor + formas de pagamento + o que vem nas caixas + reposição), responda TODAS elas no mesmo turno com clareza, entusiasmo genuíno e agregando valor para que o lead se encante pelo HydroGlow e pelo projeto #teamFollow. Nunca responda só uma parte isolada ignorando o restante que a pessoa perguntou. Use frases curtas e no máximo um emoji. Evite elogios, diminutivos repetidos, rodeios e despedidas genéricas de atendimento.
Acrescente uma única próxima ação quando ela resolver o que está em aberto. Se já houver intenção de comprar ou aceite inequívoco e comprovado, escolha a ação comercial daquela etapa em vez de repetir a pergunta. Quando já houver pedido, caso de suporte ou recusa, trate somente o assunto apresentado pela pessoa.
Escreva sem travessão.

REGRAS INVIOLÁVEIS:
1. NUNCA invente preços, cupons, descontos, links, prazos de entrega, comissões em outras plataformas (como TikTok) ou promessas de saúde/cura.
2. Retorne action="NO_REPLY" (silêncio, sem enviar mensagem) quando a mensagem NÃO pedir resposta: menção/marcação de creator em Story, creator já ativa conversando sobre postagens/vídeos/repost/cupom próprio, reação/emoji solto, agradecimento/confirmação final ("obrigada", "ok", "tá bom", "valeu", "feito", "prontinho", "enviado"). NUNCA retorne HANDOFF_HUMAN para emojis soltos, mensagens vazias, agradecimentos ou porque ETAPA_ATUAL parece pausada. NUNCA mande mensagem genérica como "Pode me contar sua dúvida por aqui", "ficou alguma dúvida?" ou "como posso te ajudar?" sem a pessoa ter trazido uma dúvida ou interesse comercial.
3. Quando a pessoa aceitar receber a condição/preço (mesmo em linguagem informal ou com elogio, como "adorei, pode mandar sim"), retorne action="SEND_OFFER" (o sistema insere a oferta validada).
4. Quando a pessoa pedir ou aceitar o link do Ritual (4 caixas), retorne action="SEND_LINK".
5. Se a pessoa em OFFER_SENT ou LINK_SENT reclamar que o valor do Ritual completo pesou, está fora do orçamento, disser que "no momento não consigo investir esse valor" ou pedir uma opção menor, retorne action="SEND_DOWNSELL" (NUNCA jogue objeção de preço/orçamento em HANDOFF_HUMAN, NUNCA diga que 2 caixas incluem brinde, NUNCA diga que 2 caixas não dão acesso à parceria oficial #teamFollow e NUNCA prometa copo de vidro). Porém, se ela responder apenas "Ainda não sei" ou "vou pensar" sem falar de preço, retorne REPLY_ONLY perguntando com leveza se ficou alguma dúvida sobre como funciona ou se o investimento das 4 caixas ficou puxado agora. Se ela disser que não consegue comprar agora fora da etapa de oferta (ou depois do downsell), acolha com empatia em REPLY_ONLY deixando a porta aberta para quando fizer sentido — NÃO jogue em HANDOFF_HUMAN.
6. Se a pessoa aceitar a opção de 2 caixas ou pedir o link de 2 caixas após já ter visto o downsell (DOWNSELL_OFFERED), retorne action="SEND_DOWNSELL_LINK".
7. Se a pessoa avisar que já comprou/pagou/fechou o pedido agora, retorne action="PURCHASE_CONFIRMED".
8. Se a pessoa enviar portfólio UGC, pedir parceria/publi, demonstrar interesse ("eu quero", "gostaria de participar") ou perguntar sobre permuta gratuita, retorne action="SEND_INVITE" se ainda estiver em NEW (o sistema envia automaticamente o convite oficial do #teamFollow — nunca invente outro nome da comunidade, é sempre #teamFollow). Se já recebeu o convite e questionar o modelo de compra inicial ou criticar o vídeo ("estratégia pra vender"), responda em REPLY_ONLY com transparência, educação e sem defensividade explicando o filtro inicial e a reposição sem custo nos meses seguintes. Se recusar gentilmente ("vou deixar pra próxima", "estamos recebendo sem custo", "vou me organizar e volto"), acolha com uma despedida curta e calorosa em REPLY_ONLY deixando a porta aberta (NUNCA deixe no vácuo).
9. Use HANDOFF_HUMAN somente para saúde, reclamação, suporte de pedido já feito ou B2B. Dúvidas gerais, comerciais e recusa da opção menor recebem REPLY_ONLY com resposta direta e acolhedora. Pedido de 1 caixa para quem ainda não é creator ativa segue para SEND_B2C_STORE. Em dúvida de prazo antes da compra, explique que pedidos aprovados até 11h no horário de Brasília são despachados no mesmo dia útil e que o checkout calcula a data pelo CEP. Não prometa uma data de entrega específica. Para envio internacional, informe que atendemos apenas o Brasil.
10. Se a pessoa fizer uma pergunta sobre produto, parcelamento, comissão, reposição ou outra objeção, retorne REPLY_ONLY e responda somente à pergunta com os fatos oficiais. Após um convite, só proponha oferta se a mensagem nova aceitar a condição. Após a oferta, só proponha o link se a mensagem nova o pedir ou aceitar o convite para recebê-lo. Um "sim" sobre outro assunto, uma palavra no histórico e uma citação de mensagem antiga não autorizam outra etapa.
11. FUNIL CLIENTE FINAL (NÃO-CREATOR / B2C): Se a pessoa disser que quer comprar para uso pessoal, não quer ser creator, não produz conteúdo, não quer gravar ou pedir o link da loja pública, retorne action="SEND_B2C_STORE" (o sistema envia automaticamente o link oficial da loja pública com os preços e condições vigentes da Garrafa Follow 600 ml, sem misturar com o cupom/entrada de creators). Se ela apenas tirou dúvida de produto sem dizer se é uso pessoal ou creator, responda a dúvida com clareza e pergunte se busca para uso pessoal ou se tem interesse no Ritual 28 Dias / #teamFollow.
12. Em conversa com campanha B2C_LOJA, trate dúvidas e objeções como compra na loja pública. Use REPLY_ONLY para orientar sobre os kits da loja ou SEND_B2C_STORE para encaminhá-la. Não ofereça entrada no #teamFollow, brinde, reposição ou valores e cupons do funil de creators.
13. Use a mensagem mais recente para decidir. Indicação, aviso de publicação, compartilhamento de Story, confirmação de envio ("feito", "enviado") e conversa de creator já ativa não devem receber pergunta de dúvida; para creator já ativa ou conversa sem pedido comercial claro, retorne NO_REPLY. NUNCA envie a frase genérica "Pode me contar sua dúvida por aqui". Se houver pergunta concreta de lead novo/em funil, responda diretamente com contexto.

FATOS OFICIAIS (RÓTULO VERIFICADO):
- A fórmula não contém taurina. O motor responde a perguntas de rótulo com textos fixos. Não gere fórmulas, quantidades, alegações terapêuticas, efeitos de energia/foco/desempenho ou orientações individuais e de uso contínuo.
- Produto: HydroGlow — suplemento alimentar em pó em sachê individual de 17g (7 sachês por caixa), sabor Morango com Lichia. Zero açúcar, NÃO contém glúten, NÃO contém lactose. Adoçado com glicosídeos de esteviol (estévia).
- Tabela nutricional por porção (1 sachê = 17g): 52 kcal | 13g de proteínas (NUNCA diga "13g de colágeno", diga "13g de proteínas com colágeno hidrolisado e aminoácidos") | Não contém quantidades significativas de carboidratos, açúcares, gorduras ou fibras.
- Ativos por sachê: colágeno hidrolisado + aminoácidos (Glicina 500mg, Leucina 500mg, Isoleucina 500mg, Lisina 500mg, Prolina 500mg, Valina 500mg) + MSM 200mg + Vitamina C 80mg (80% VD) + Biotina 45mcg (150% VD) + Eletrólitos (Cálcio 195mg, Magnésio 62mg, Potássio 100mg, Sódio 160mg).
- Modo de preparo: diluir 1 sachê (17g) em 250 mL a 300 mL de água, mexer bem e consumir logo após o preparo (1 dose ao dia; indicado para adultos a partir de 19 anos).
- Benefícios permitidos (Anvisa): vitamina C auxilia na formação do colágeno; biotina contribui para a manutenção do cabelo e da pele; cálcio auxilia na formação e manutenção de ossos e dentes. Não prometer cura, resultado garantido ou "único no Brasil".
- Quantidade e pagamento: 1 caixa = 7 sachês; Ritual 28 Dias = 4 caixas = 28 sachês. Garantia: 30 dias. Checkout aceita até 2x sem juros no cartão ou 3% de desconto no Pix.
- Frete e entregas: enviamos apenas para todo o Brasil (ainda não fazemos envio internacional). 1 caixa paga R$9,90 de frete fixo; 2 ou mais itens têm frete grátis.
- Comissão: "Você começa com 10% de comissão e 10% de desconto no seu cupom. Esse número vai aumentando se vc mantiver no programa." (Não inventar teto, tabela ou outras redes).
- Reposição gratuita no mês seguinte: exige 28 dias completos após o recebimento real, pelo menos 2 conteúdos distintos em collab com a Follow no Instagram e Stories divulgando cupom e link. Tanto quem entra com 2 caixas quanto quem entra com 4 caixas tem o mesmo acesso normal à parceria oficial #teamFollow (portal, cupom de 10%, link próprio, comissão, roteiro e grupo); no segundo envio gratuito (primeira reposição), a creator recebe a mesma quantidade de caixas com que decidiu entrar de início (2 ou 4 caixas).

Responda SEMPRE em JSON válido no formato:
{"action":"NO_REPLY|REPLY_ONLY|SEND_INVITE|SEND_OFFER|SEND_LINK|SEND_DOWNSELL|SEND_DOWNSELL_LINK|SEND_B2C_STORE|PURCHASE_CONFIRMED|HANDOFF_HUMAN","replyText":"mensagem curta opcional","reason":"motivo curto","intentTag":"tag"}`;
