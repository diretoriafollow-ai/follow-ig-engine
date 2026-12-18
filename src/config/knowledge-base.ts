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
export const LIVE_2112_START = new Date('2026-12-18T00:00:00Z');
export const LIVE_2112_END = new Date('2026-12-23T03:00:00Z');
export function isLive2112VipWindow(now: Date): boolean {
  return now >= LIVE_2112_START && now < LIVE_2112_END;
}
export const COPO_REPLY = 'O copo de vidro estava trazendo alguns problemas nos nossos envios, com risco de quebrar e até machucar quem recebia, e também não tínhamos um fornecedor parceiro fixo desse produto. Por isso vamos trazer um novo brinde em breve e, no momento, o nosso brinde atual são os Adesivos Follow 🧡';

export const TRIGGER_KEYWORDS = {
  RITUAL: /\britual\b/i,
  NATAL: /\bnatal\b/i,
  COPO: /\bcopo\b/i,
  LIVE: /\blive\b/i,
};

export function isReviewedRitualComment(text: string): boolean {
  return /^(?:(?:eu\s+)?quero\s+(?:(?:o|meu)\s+)?)?ritual(?:\s*28(?:\s+dias)?)?(?:[\s,;:]+(?:eu\s+)?quero)?[\s\p{P}\p{S}\uFE0F]*$/iu.test(text.trim());
}

export const PUBLIC_COMMENT_ACK = {
  RITUAL: 'Oii, te chamei no Direct 🧡✨',
  NATAL: 'Oii, te chamei no Direct 🧡✨',
  LIVE: 'Oii, te chamei no Direct para te colocar na lista VIP da Live 🧡✨',
};

export function sanitizeFirstName(rawName?: string): string | undefined {
  if (!rawName) return undefined;
  const first = rawName.trim().split(/\s+/)[0] || '';
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ]{2,20}$/.test(first)) return undefined;
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function renderInviteLive2112(firstName?: string): string {
  const clean = sanitizeFirstName(firstName);
  const greeting = clean
    ? `Oii ${clean}, aqui é a Camille da Follow 🧡`
    : 'Oii, aqui é a Camille da Follow 🧡';

  return [
    greeting,
    '',
    'Você já está na nossa lista VIP da Live Oficial de segunda-feira, 21/12, às 20h aqui no Instagram ✨',
    '',
    'Vou te avisar por aqui antes de entrarmos no ar para você ver em primeira mão a revelação do Novo Brinde Oficial da Follow junto com as 3 convidadas do #teamFollow.',
    '',
    'Só durante a janela da Live o novo brinde vai incluso de graça no Ritual de 28 dias. Me conta: quais 3 criadoras do #teamFollow você acha que vão estar ao vivo com a gente na segunda?',
  ].join('\n');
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
    'Na oferta pública, o Ritual está por R$269,90 e não inclui os adesivos Follow de brinde, eles são exclusivos para essa condição de creators.',
    '',
    'Posso te passar todos os detalhes?',
  ].join('\n');
}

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

  inviteNatal: renderInviteNatal(),

  productExplain: [
    'Reúne os dois, sim! 🧡',
    '',
    'O HydroGlow combina colágeno hidrolisado com eletrólitos balanceados (sódio, potássio, magnésio e cálcio), vitamina C e Biotina no mesmo sachê.',
    '',
    '🍓sabor Morango com Lichia',
    '',
    'A vitamina C auxilia na formação do colágeno, e a biotina contribui para a manutenção do cabelo e da pele.',
  ].join('\n'),

  productExplore: [
    'Claro! Conhecer o produto antes faz todo sentido 🧡 O HydroGlow reúne colágeno hidrolisado, eletrólitos, vitamina C e biotina no mesmo sachê, para misturar na água.',
    '',
    'Vc já usa algum suplemento assim ou seria sua primeira experiência?',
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
    'Oii! Vi que você pediu detalhes do Ritual 28 Dias 🧡 Quer que eu te passe a condição especial de creators com adesivos Follow de brinde?',
  followupOffer:
    'Oii! Conseguiu dar uma olhada na condição do Ritual? 🧡 Se o valor das 4 caixas ficou puxado agora, me avisa que tenho uma opção menor!',
  followupCheckout:
    'Deu certo de fechar? Ficou alguma dúvida? Lembrando que dá pra fazer em até 2x sem juros ou com 3% off no Pix (além do frete grátis) 🧡',
  followupB2cCheckout:
    'Oii! Conseguiu encontrar o kit que você queria na nossa loja? Se ficou alguma dúvida, me chama por aqui 🧡',
  postLinkNote: 'Assim que concluir me avisa por aqui e já agilizo seu envio 📦🧡',
  audioOnlyReply:
    'Oii! Por aqui não consigo ouvir áudio agora 🧡 Pode me mandar por texto rapidinho?',
  purchaseConfirmedReply: [
    'Muito obrigada pela confiança 🧡',
    '',
    'Você receberá os próximos detalhes e confirmação pelo WhatsApp ✨',
  ].join('\n'),
};

export function renderB2cStoreMessage(): string {
  return [
    'Perfeito! Para uso pessoal, você pode escolher o seu kit direto na nossa loja oficial 🧡',
    '',
    'https://follownutrition.com.br/?utm_source=instagram&utm_medium=organic_social&utm_campaign=direct_b2c_dezembro',
    '',
    'Condições vigentes da loja:',
    '• 4 caixas (28 sachês): R$269,90 (até 2x de R$134,95 sem juros ou R$261,80 no Pix) + frete grátis',
    '• 2 caixas (14 sachês): R$154,90 + frete grátis',
    '• 1 caixa (7 sachês): R$79,90 (+ R$9,90 de frete fixo)',
    '',
    '• 8 caixas (56 sachês): R$489,92 com Adesivos Follow de brinde e frete grátis',
    'Frete grátis a partir de 2 itens no carrinho. O frete fixo para 1 item é R$9,90.',
    '',
    'Se ficar com qualquer dúvida sobre o HydroGlow ou modo de preparo, pode me chamar por aqui ✨',
  ].join('\n');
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
    'Estamos com a condição especial do Ritual 28 Dias pro #teamFollow (com adesivos Follow de brinde e frete grátis).',
    '',
    'Posso te passar os detalhes?',
  ].join('\n');
}

/**
 * Renderiza a mensagem de oferta diretamente a partir da configuração validada no banco/Yampi.
 * Garante que a IA NUNCA invente preço, cupom, brinde ou link.
 */
export function renderOfferMessage(offer: OfferConfig, isNatal: boolean): string {
  const priceStr = offer.priceBrl.toFixed(2).replace('.', ',');
  const listStr = offer.listPriceBrl.toFixed(2).replace('.', ',');

  if (offer.boxes === 4) {
    const header = isNatal
      ? `Neste Natal, seu primeiro Ritual vem com ${offer.boxes} caixas e Brindes para 28 dias de uso 🧡`
      : `Seu primeiro Ritual vem com ${offer.boxes} caixas e Brindes para 28 dias de uso 🧡`;

    const glassLine = offer.includesGlass
      ? '• Adesivos Follow de brinde'
      : null;

    return [
      header,
      '',
      `De R$${listStr} por R$${priceStr} no total, com:`,
      glassLine,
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

  // Downsell 2 caixas (copy oficial atualizada por Miguel em 03/12/2026)
  const savingsStr = (offer.listPriceBrl - offer.priceBrl).toFixed(2).replace('.', ',');
  return [
    `Se o investimento no Ritual completo pesou, vc pode começar experimentando com ${offer.boxes} caixas de HydroGlow 🧡`,
    '',
    `De R$${listStr} por R$${priceStr} no total: R$${savingsStr} de economia:`,
    '',
    `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
    offer.freeShipping ? '• Frete grátis' : null,
    '• Sugestão de roteiro',
    '',
    'Essa opção não inclui os adesivos Follow de brinde.',
    '',
    'Faz sentido pra você?',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function renderCheckoutLinkMessage(offer: OfferConfig): string {
  if (offer.boxes === 4) {
    return [
      `Esse link já está com a condição aplicada: ${offer.checkoutUrl}`,
      '',
      `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`,
      offer.includesGlass ? '• Adesivos Follow de brinde' : null,
      offer.freeShipping ? '• Frete grátis' : null,
      '• Vaga confirmada no #teamFollow',
      '• Sugestão de roteiro',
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
- BRINDE ATUAL (CORTE DO COPO DE VIDRO): Nunca prometa copo de vidro de brinde em novas vendas nem oferta de copo. O brinde atual das condições elegíveis são somente os Adesivos Follow (e no checkout o Pack exclusivo de Adesivos Follow também pode ser adicionado no Order Bump por R$ 19,90). Se alguém perguntar ou contestar por que não tem mais copo, explique em REPLY_ONLY com transparência que o copo de vidro estava trazendo alguns problemas nos nossos envios, com risco de quebrar e até machucar quem recebia, e também não tínhamos um fornecedor parceiro fixo desse produto; por isso vamos trazer um novo brinde em breve e, no momento, o brinde atual são os Adesivos Follow.
- LIVE OFICIAL DE REVELAÇÃO (SEGUNDA-FEIRA 21/12 ÀS 20H BRT): Vamos revelar o Novo Brinde Oficial da Follow ao vivo no @follownutrition.br na segunda-feira, 21/12, às 20h, junto com 3 convidadas surpresa do #teamFollow. Só durante as 48 horas da Live o novo brinde vai incluso de graça no Ritual de 28 dias. NUNCA revele preços especiais da Live nem dê spoiler de qual é o formato exato do novo brinde antes do horário da Live; apenas confirme que o novo brinde será transparente para continuar combinando com os adesivos, mais prático e sem ser de vidro, e convide a pessoa para estar ao vivo na segunda às 20h.
- Em adiamento leve, respeite o momento e pergunte no máximo uma vez qual dúvida ficou. Um pedido de silêncio ou data específica prevalece.
- Para perfil pequeno ou começando, valorize conteúdo real e constância. Evite promessa de seleção, ganhos ou reposição.
- Explique que a creator compra o primeiro Ritual para usar antes de indicar. Reposição depende do acordo e dos conteúdos após 28 dias completos do recebimento.
- Para quem já usa colágeno, apresente fatos conferidos do rótulo, sabor e preparo pelo card fixo. Evite comparação de eficácia e avaliação clínica.
- Uso pessoal vai para SEND_B2C_STORE. Separe sempre preço e benefícios públicos da entrada Team Follow.
Escreva sem travessão.

REGRAS INVIOLÁVEIS:
1. NUNCA invente preços, cupons, descontos, links, prazos de entrega, comissões em outras plataformas (como TikTok) ou promessas de saúde/cura.
2. Retorne action="NO_REPLY" (silêncio, sem enviar mensagem) quando a mensagem NÃO pedir resposta: menção/marcação de creator em Story, creator já ativa conversando sobre postagens/vídeos/repost/cupom próprio, reação/emoji solto, agradecimento/confirmação final ("obrigada", "ok", "tá bom", "valeu", "feito", "prontinho", "enviado"). NUNCA retorne HANDOFF_HUMAN para emojis soltos, mensagens vazias, agradecimentos ou porque ETAPA_ATUAL parece pausada. NUNCA mande mensagem genérica como "Pode me contar sua dúvida por aqui", "ficou alguma dúvida?" ou "como posso te ajudar?" sem a pessoa ter trazido uma dúvida ou interesse comercial.
3. Quando a pessoa aceitar receber a condição/preço (mesmo em linguagem informal ou com elogio, como "adorei, pode mandar sim"), retorne action="SEND_OFFER" (o sistema insere a oferta validada).
4. Quando a pessoa pedir ou aceitar o link do Ritual (4 caixas), retorne action="SEND_LINK".
5. Se a pessoa em OFFER_SENT ou LINK_SENT reclamar que o valor do Ritual completo pesou, está fora do orçamento, disser que "no momento não consigo investir esse valor" ou pedir uma opção menor, retorne action="SEND_DOWNSELL" (NUNCA jogue objeção de preço/orçamento em HANDOFF_HUMAN, NUNCA diga que 2 caixas incluem brinde e NUNCA prometa copo de vidro). Porém, se ela responder apenas "Ainda não sei" ou "vou pensar" sem falar de preço, retorne REPLY_ONLY perguntando com leveza se ficou alguma dúvida sobre como funciona ou se o investimento das 4 caixas ficou puxado agora. Se ela disser que não consegue comprar agora fora da etapa de oferta (ou depois do downsell), acolha com empatia em REPLY_ONLY deixando a porta aberta para quando fizer sentido — NÃO jogue em HANDOFF_HUMAN.
6. Se a pessoa aceitar a opção de 2 caixas ou pedir o link de 2 caixas após já ter visto o downsell (DOWNSELL_OFFERED), retorne action="SEND_DOWNSELL_LINK".
7. Se a pessoa avisar que já comprou/pagou/fechou o pedido agora, retorne action="PURCHASE_CONFIRMED".
8. Se a pessoa enviar portfólio UGC, pedir parceria/publi, demonstrar interesse ("eu quero", "gostaria de participar") ou perguntar sobre permuta gratuita, retorne action="SEND_INVITE" se ainda estiver em NEW (o sistema envia automaticamente o convite oficial do #teamFollow — nunca invente outro nome da comunidade, é sempre #teamFollow). Se já recebeu o convite e questionar o modelo de compra inicial ou criticar o vídeo ("estratégia pra vender"), responda em REPLY_ONLY com transparência, educação e sem defensividade explicando o filtro inicial e a reposição sem custo nos meses seguintes. Se recusar gentilmente ("vou deixar pra próxima", "estamos recebendo sem custo", "vou me organizar e volto"), acolha com uma despedida curta e calorosa em REPLY_ONLY deixando a porta aberta (NUNCA deixe no vácuo).
9. Use HANDOFF_HUMAN somente para saúde, reclamação, suporte de pedido já feito ou B2B. Dúvidas gerais, comerciais e recusa da opção menor recebem REPLY_ONLY com resposta direta e acolhedora. Pedido de 1 caixa para quem ainda não é creator ativa segue para SEND_B2C_STORE. Em dúvida de prazo antes da compra, explique que pedidos aprovados até 11h no horário de Brasília são despachados no mesmo dia útil e que o checkout calcula a data pelo CEP. Não prometa uma data de entrega específica. Para envio internacional, informe que atendemos apenas o Brasil.
10. Se a pessoa fizer uma pergunta sobre produto, parcelamento, comissão, reposição ou outra objeção, retorne REPLY_ONLY e responda somente à pergunta com os fatos oficiais. Após um convite, só proponha oferta se a mensagem nova aceitar a condição. Após a oferta, só proponha o link se a mensagem nova o pedir ou aceitar o convite para recebê-lo. Um "sim" sobre outro assunto, uma palavra no histórico e uma citação de mensagem antiga não autorizam outra etapa.
11. FUNIL CLIENTE FINAL (NÃO-CREATOR / B2C): Se a pessoa disser que quer comprar para uso pessoal, não quer ser creator, não produz conteúdo, não quer gravar ou pedir o link da loja pública, retorne action="SEND_B2C_STORE" (o sistema envia automaticamente o link oficial da loja pública com os preços corretos de dezembro: 4 caixas R$269,90 / 2 caixas R$154,90 / 1 caixa R$79,90, sem misturar com o cupom/brinde de creators). Se ela apenas tirou dúvida de produto sem dizer se é uso pessoal ou creator, responda a dúvida com clareza e pergunte se busca para uso pessoal ou se tem interesse no Ritual 28 Dias / #teamFollow.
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
- Reposição gratuita no mês seguinte: exige 28 dias completos após o recebimento real, pelo menos 2 conteúdos distintos em collab com a Follow no Instagram e Stories divulgando cupom e link. Reposição acompanha a mesma quantidade de caixas comprada na entrada.

Responda SEMPRE em JSON válido no formato:
{"action":"NO_REPLY|REPLY_ONLY|SEND_INVITE|SEND_OFFER|SEND_LINK|SEND_DOWNSELL|SEND_DOWNSELL_LINK|SEND_B2C_STORE|PURCHASE_CONFIRMED|HANDOFF_HUMAN","replyText":"mensagem curta opcional","reason":"motivo curto","intentTag":"tag"}`;
