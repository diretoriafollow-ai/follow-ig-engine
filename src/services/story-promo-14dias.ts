export const STORY_14DIAS_CAMPAIGN = 'STORY_14DIAS_20261226';
export const STORY_14DIAS_HOOK_STEP = 'STORY_14DIAS_HOOK';
export const STORY_14DIAS_LINK_STEP = 'STORY_14DIAS_LINK';
export const STORY_14DIAS_URL = 'https://follownutrition.com.br/14dias/';
export const STORY_14DIAS_MEDIA_ID = '18133415783313781';

// Janela da última promoção de 2026 nos Stories (ativada em 26/12 13h50 BRT até 31/12 23h59:59 BRT)
export const STORY_14DIAS_START = Date.parse('2026-12-26T16:50:00Z');
export const STORY_14DIAS_ENTRY_END = Date.parse('2027-01-01T02:59:59Z');
// Janela de conversão pós-Mensagem 1 estendida 24h após o encerramento para ninguém ficar sem o link
export const STORY_14DIAS_REPLY_END = Date.parse('2027-01-02T02:59:59Z');

export const STORY_14DIAS_HOOK_COPY = [
  'Oii! Aqui é a Camille da Follow 🧡',
  '',
  'E são DUAS caixas de HydroGlow por menos de 100 pila mesmo! 🤭',
  '',
  '🍓 2 caixas de HydroGlow (14 sachês)',
  '🚚 Frete grátis',
  '✨ De R$160 por apenas R$99 no Pix',
  '',
  'Quer receber o link pra garantir?',
].join('\n');

export const STORY_14DIAS_LINK_COPY = [
  'Já deixei seu link com o desconto aplicado 👇🏻',
  '',
  STORY_14DIAS_URL,
  '',
  'É só selecionar o Pix que o valor passa de R$102,99 para R$99,90.',
  '',
  'Aproveita pra garantir o seu kit antes que esgote! ✨',
].join('\n');

export const STORY_14DIAS_PAYMENT_REPLY_AWAITING =
  'No cartão fica R$102,99 (em até 2x sem juros) e selecionando o Pix o valor cai para R$99,90 com frete grátis 🧡 Quer que eu te mande o link pra garantir?';

export const STORY_14DIAS_PAYMENT_REPLY_SENT =
  'No cartão fica R$102,99 (em até 2x sem juros) e selecionando o Pix o valor cai para R$99,90 com frete grátis 🧡 É só selecionar Pix direto no link que te enviei aqui em cima!';

export const STORY_14DIAS_GIFT_REPLY_AWAITING =
  'Essa última promo do ano de 2 caixas por R$99,90 no Pix não inclui a Garrafa Follow nem os adesivos de brinde (os brindes acompanham os kits de 4 ou 8 caixas), mas já vai com frete grátis 🧡 Quer receber o link pra garantir?';

export const STORY_14DIAS_GIFT_REPLY_SENT =
  'Essa promo de 2 caixas por R$99,90 no Pix não inclui a Garrafa Follow nem os adesivos de brinde (os brindes acompanham os kits de 4 ou 8 caixas), mas já vai com frete grátis 🧡 Se quiser, a Garrafa avulsa pode ser adquirida à parte!';

export const STORY_14DIAS_GREETING_AWAITING =
  'Oii! Tudo bem? 🧡 Vi que você se interessou pela última promo do ano: 2 caixas de HydroGlow (14 sachês) com frete grátis por R$99,90 no Pix. Quer receber o link pra garantir?';

export interface Story14DiasMeta {
  firstAt?: string;
  firstText?: string;
  storyId?: string | null;
  replies?: Array<{ at: string; mid?: string; text: string }>;
  hookSentAt?: string;
  hookMid?: string;
  linkSentAt?: string;
  linkMid?: string;
}

export function isStory14DiasEntryWindow(at: Date): boolean {
  const ms = at.getTime();
  return ms >= STORY_14DIAS_START && ms <= STORY_14DIAS_ENTRY_END;
}

export function isStory14DiasReplyWindow(at: Date): boolean {
  const ms = at.getTime();
  return ms >= STORY_14DIAS_START && ms <= STORY_14DIAS_REPLY_END;
}

export function getStory14DiasMeta(metadata: Record<string, unknown> | undefined): Story14DiasMeta | undefined {
  const raw = metadata?.story14Dias;
  return raw && typeof raw === 'object' ? (raw as Story14DiasMeta) : undefined;
}

export function isStory14DiasPaymentQuestion(text: string): boolean {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  return /\b(?:cartao|parcela\w*|sem juros|com juros|so no pix|apenas no pix|aceita cartao|no credito|credito|boleto|forma de pagamento|como paga|quanto fica no cartao|valor no cartao|102|99)\b/.test(
    plain,
  ) && (text.includes('?') || /\b(?:cartao|parcela\w*|juros|so no pix|apenas no pix|boleto|credito|forma de pagamento|como paga)\b/.test(plain));
}

export function isStory14DiasGiftQuestion(text: string): boolean {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  return /\b(?:brinde|garraf(?:a|inha)|copo|adesivo)\b/.test(plain) &&
    (text.includes('?') || /\b(?:vem|tem|inclui|acompanha|ganha|ganho|vai junto|sem brinde)\b/.test(plain));
}

const STORY_14DIAS_POSITIVE_EMOJI = /^[👍🙌🤝✅🧡😍🥰❤️✨🔥🙏🙋‍♀️🙋‍♂️🙋]+$/u;

const STORY_14DIAS_DECLINE_REGEX =
  /\b(?:n[aã]o|agora n[aã]o|depois|mais tarde|vou pensar|deixa pra depois|j[aá] comprei|j[aá] tenho|n[aã]o quero|sem interesse|obrigad[ao],?\s*n[aã]o)\b/i;

const STORY_14DIAS_QUESTION_BLOCKER =
  /\b(?:sabor|gosto|ingrediente|composicao|formula|caloria|kcal|acucar|gluten|lactose|taurina|cafeina|como toma|como prepara|quanto de agua|dose|beneficio|pra que serve|para que serve|prazo|entrega|frete|quantos dias|quanto tempo|cartao|parcela|juros|boleto|brinde|garrafa|copo|adesivo|creator|parceria|comissao|cupom|reposicao|gestante|gravida|amamentando|alergia)\b/;

const STORY_14DIAS_ACCEPT_REGEX =
  /^(?:(?:o+i+e*|ola+|opa|bom dia+|boa tarde+|boa noite+)(?:\s+tudo\s+bem)?\s+)?(?:(?:fechou|fechado|perfeito|show|beleza|blz|ok+|combinado|ta\s+bom|oba+|claro(?:\s+que\s+s+i+m+)?|com\s+certeza|bora|vamos|aham|uhum|s+i+m+)\s+)?(?:s+i+m+(?:\s+(?:eu\s+)?(?:quero|pode(?:\s+me)?(?:\s+mandar|\s+enviar|\s+passar)?|manda(?:\s+o\s+link|\s+ai|\s+aqui|\s+pra\s+mim)?|envia(?:\s+o\s+link|\s+pra\s+mim)?|passa(?:\s+o\s+link|\s+pra\s+mim)?|me\s+(?:manda|envia|passa)(?:\s+o\s+link)?|tenho\s+interesse|claro|por\s+favor|pfv|com\s+certeza))?|(?:eu\s+)?quero(?:\s+s+i+m+|\s+muito|\s+demais)?(?:\s+(?:receber|manda|pode\s+mandar|o\s+link|link|comprar|garantir|aproveitar|esse|esse\s+kit|as\s+duas|2\s+caixas|sim))?|pode(?:\s+s+i+m+|\s+(?:me\s+)?(?:mandar|enviar|passar))?(?:\s+o\s+link|\s+sim|\s+por\s+favor|\s+pfv)?|manda(?:\s+s+i+m+|\s+o\s+link|\s+ai|\s+aqui|\s+pra\s+mim|\s+logo|\s+por\s+favor|\s+pfv)?|envia(?:\s+s+i+m+|\s+o\s+link|\s+pra\s+mim|\s+por\s+favor|\s+pfv)?|passa(?:\s+s+i+m+|\s+o\s+link|\s+pra\s+mim|\s+por\s+favor|\s+pfv)?|me\s+(?:manda|envia|passa)(?:\s+o\s+link|\s+ai|\s+por\s+favor|\s+pfv)?|(?:eu\s+)?tenho(?:\s+s+i+m+|\s+muito)?(?:\s+interesse)?|claro(?:\s+que\s+s+i+m+|\s+(?:pode|manda|me\s+manda)(?:\s+mandar|\s+o\s+link)?)?|com\s+certeza|obvio|bora|vamos|topo|aceito|fechou|fechado|aham|uhum|ok+|beleza|blz|perfeito|show|combinado|ta\s+bom|oba+|por\s+favor|pfv|o\s+link|link|vou\s+(?:querer|comprar|garantir|aproveitar)|gostaria(?:\s+s+i+m+|\s+de\s+(?:receber|garantir|comprar))?|como\s+(?:eu\s+)?compro|onde\s+(?:eu\s+)?compro|qual\s+(?:e\s+)?o\s+link)(?:\s+(?:por\s+favor|por\s+gentileza|pfv|obrigad[ao]|amiga))?$/i;

export function acceptsStory14DiasOffer(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (STORY_14DIAS_POSITIVE_EMOJI.test(trimmed)) return true;
  const plain = trimmed
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
    .replace(/[^\p{L}0-9\s?]/gu, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  if (!plain || STORY_14DIAS_DECLINE_REGEX.test(plain)) return false;
  const plainNoQ = plain.replace(/\?/g, '').replace(/\s+/g, ' ').trim();
  if (!plainNoQ) return false;
  // Se há dúvida real de produto/pagamento/brinde/frete na mesma frase, deixa o fluxo responder a dúvida primeiro!
  if (STORY_14DIAS_QUESTION_BLOCKER.test(plainNoQ)) return false;
  // Se termina com "?" só aceita quando é pedido claro de link/compra ("pode mandar?", "qual o link?", "como compro?")
  if (trimmed.includes('?')) {
    return /^(?:(?:oi+|ola+)\s+)?(?:pode\s+(?:me\s+)?(?:mandar|enviar|passar)(?:\s+o\s+link)?|manda\s+o\s+link|qual\s+(?:e\s+)?o\s+link|como\s+(?:eu\s+)?compro|onde\s+(?:eu\s+)?compro|posso\s+receber\s+o\s+link)$/.test(
      plainNoQ,
    );
  }
  if (STORY_14DIAS_ACCEPT_REGEX.test(plainNoQ)) return true;
  if (
    /\b(?:sim|quero|manda|envia|passa|pode|claro|tenho interesse|gostaria|vou querer|vou comprar)\b/.test(plainNoQ) &&
    /\b(?:link|kit|caixas|garantir|comprar|pix|promo\w*|oferta|aproveitar|14 dias|hydro\s*glow)\b/.test(plainNoQ)
  ) {
    return true;
  }
  return false;
}

export function explicitlyRequestsStory14DiasLink(text: string): boolean {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  if (STORY_14DIAS_DECLINE_REGEX.test(plain)) return false;
  return /\b(?:manda|envia|passa|quero|receber|pode mandar|pode enviar|pode passar|qual e o|qual o)\s+(?:ja\s+)?(?:o\s+)?link\b/.test(
    plain,
  );
}
