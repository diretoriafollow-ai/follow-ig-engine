export const STORY_EMOJI_2312_CAMPAIGN = 'STORY_EMOJI_2312';
export const STORY_EMOJI_2312_HOOK_STEP = 'STORY_EMOJI_2312_HOOK';
export const STORY_EMOJI_2312_LINK_STEP = 'STORY_EMOJI_2312_LINK';
export const STORY_EMOJI_2312_WINNER_STEP = 'STORY_EMOJI_2312_WINNER_DETAILS';
export const STORY_EMOJI_2312_WINNER_UID = '1656009836309594'; // @ellensaldanhaofc (cr_267)
export const STORY_EMOJI_2312_URL = 'https://follownutrition.com.br/garrafa28/';

// Janela de participação da dinâmica dos Stories de 23/12/2026 (07h30 BRT até 23h59:59 BRT de 23/12)
export const STORY_EMOJI_2312_START = Date.parse('2026-12-23T10:30:00Z');
export const STORY_EMOJI_2312_ENTRY_END = Date.parse('2026-12-24T02:59:59Z');
// Janela de conversão pós-gancho estendida até 24/12 23h59:59 BRT para ninguém ficar sem o link
export const STORY_EMOJI_2312_REPLY_END = Date.parse('2026-12-25T02:59:59Z');
// Janela da resposta programada para a vencedora (@ellensaldanhaofc) após o anúncio de 25/12 14h54 BRT
export const STORY_EMOJI_2312_WINNER_START = Date.parse('2026-12-25T17:50:00Z');
export const STORY_EMOJI_2312_WINNER_END = Date.parse('2027-01-05T02:59:59Z');

export const STORY_EMOJI_2312_WINNER_DETAILS_COPY = [
  'Merecido demais, Ellen!! 🧡✨',
  '',
  'Pra ficar ainda mais prático e já chegar tudo juntinho pra você, seus brindes (a nova Garrafa Follow 600 ml + 2 cartelas de adesivos) já estão reservados com o nosso time de Creators e Logística e vão junto com a sua próxima reposição gratuita de 4 caixas do #teamFollow! 📦✨',
  '',
  'Não precisa pagar nada e, assim que sua reposição for expedida, você recebe o código de rastreio certinho no WhatsApp. Se quiser confirmar ou atualizar algum detalhe do endereço antes do envio, pode me avisar por aqui ou lá no WhatsApp! 🧡',
].join('\n');

export const STORY_EMOJI_2312_HOOK_COPY = [
  'Anotado seu palpite aqui! 🧡 O resultado sai no fim do dia ✨',
  '',
  'Mas se você não quiser depender da sorte, ainda consigo liberar pra você o Ritual 28 Dias (4 caixas) com a Garrafa Follow 600 ml + adesivos de brinde por R$241,71 no Pix (ou R$249,19 em até 2x no cartão).',
  '',
  'Quer que eu te mande o link dessa condição?',
].join('\n');

export const STORY_EMOJI_2312_LINK_COPY = [
  'Aqui está o seu link liberado com a condição especial 🧡✨',
  '',
  '• 4 caixas de HydroGlow (28 sachês)',
  '• Garrafa Follow 600 ml + 2 cartelas de adesivos de brinde',
  '• Frete grátis + garantia de 30 dias',
  '• R$241,71 no Pix ou R$249,19 em até 2x no cartão',
  '',
  'Garanta direto por aqui:',
  STORY_EMOJI_2312_URL,
  '',
  'Qualquer dúvida, me chama por aqui 🧡',
].join('\n');

export function isStoryEmoji2312EntryWindow(at: Date): boolean {
  const ms = at.getTime();
  return ms >= STORY_EMOJI_2312_START && ms <= STORY_EMOJI_2312_ENTRY_END;
}

export function isStoryEmoji2312ReplyWindow(at: Date): boolean {
  const ms = at.getTime();
  return ms >= STORY_EMOJI_2312_START && ms <= STORY_EMOJI_2312_REPLY_END;
}

export function isStoryEmoji2312WinnerReplyWindow(at: Date): boolean {
  const ms = at.getTime();
  return ms >= STORY_EMOJI_2312_WINNER_START && ms <= STORY_EMOJI_2312_WINNER_END;
}

const STORY_EMOJI_ACCEPT_REGEX =
  /^(?:(?:o+i+e*|ola+|opa)\s+)?(?:s+i+m+(?:\s+(?:eu\s+)?(?:quero|pode(?:\s+mandar|\s+enviar|\s+passar)?|manda(?:\s+o\s+link|\s+ai|\s+pra\s+mim)?|envia(?:\s+o\s+link)?|me\s+(?:manda|envia|passa)(?:\s+o\s+link)?|tenho\s+interesse|claro|por\s+favor|pfv|com\s+certeza))?|quero(?:\s+s+i+m+)?(?:\s+(?:manda|pode\s+mandar|o\s+link|comprar|garantir|saber|detalhes))?|eu\s+quero(?:\s+s+i+m+)?|pode(?:\s+s+i+m+|\s+mandar|\s+enviar|\s+passar)?(?:\s+o\s+link)?|manda(?:\s+s+i+m+|\s+o\s+link|\s+ai|\s+pra\s+mim|\s+por\s+favor|\s+pfv)?|envia(?:\s+o\s+link|\s+pra\s+mim)?|passa(?:\s+o\s+link|\s+os\s+detalhes)?|me\s+(?:manda|envia|passa|conta|explica)(?:\s+o\s+link|\s+os\s+detalhes)?|detalhes|mais\s+detalhes|como\s+funciona|tenho\s+interesse(?:\s+s+i+m+)?|claro(?:\s+(?:pode|manda|me\s+manda)(?:\s+mandar|\s+o\s+link)?)?|com\s+certeza|bora|fechou|aceito|por\s+favor|pfv|link|manda\s+aqui|quero\s+o\s+link|quero\s+comprar|quero\s+garantir)(?:\s+(?:por\s+favor|pfv|obrigad[ao]))?$/i;

const STORY_EMOJI_DECLINE_REGEX =
  /\b(?:n[aã]o|agora n[aã]o|depois|obrigad[ao]|valeu|vou esperar|s[oó] particip|s[oó] tentando|j[aá] comprei|j[aá] tenho)\b/i;

export function acceptsStoryEmoji2312Offer(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^[👍🙌🤝✅🧡]+$/u.test(trimmed)) return true;
  const plain = trimmed
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ')
    .replace(/[^\p{L}0-9\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain || STORY_EMOJI_DECLINE_REGEX.test(plain)) return false;
  if (STORY_EMOJI_ACCEPT_REGEX.test(plain)) return true;
  if (/\b(?:quero|manda|envia|passa|tenho interesse)\b/i.test(plain) && /\b(?:link|garrafa|ritual|condic|comprar|garantir|pix|oferta)\b/i.test(plain)) {
    return true;
  }
  return false;
}
