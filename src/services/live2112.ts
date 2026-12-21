import type { ConversationRecord } from '../types.ts';
import type { NativeDirectMessage } from './meta-client.ts';

export const LIVE21 = 'LIVE2112';
export const LIVE21_POSTS = ['18105624710074373', '18125704235286104'];
export const LIVE21_START = Date.parse('2026-12-19T03:00:00Z');
export const LIVE21_ALERT = Date.parse('2026-12-21T23:00:00Z');
export const LIVE21_END = Date.parse('2026-12-21T23:10:00Z');
export const LIVE21_GIFT_END = Date.parse('2026-12-21T03:00:00Z');
export const LIVE21_INVITE = 'LIVE2112_INVITE';
export const LIVE21_REMINDER = 'LIVE2112_REMINDER';
export const LIVE21_REMINDER_TEXT =
  'É agora! A live da Follow é às 20h de Brasília. Vem descobrir o novo brinde com a gente 🧡\nhttps://www.instagram.com/follownutrition.br/';
// A public answer requires a separate campaign decision. Never publish by default.
export const LIVE21_PUBLIC_ENABLED:boolean = false;
export const LIVE21_DEFER_COMMENTS_FROM=Date.parse('2026-12-21T16:30:00Z');
export const LIVE21_PUBLIC_TEXT = 'É agora 🧡 Toca na foto do nosso perfil pra acompanhar a revelação do novo brinde!';
export const LIVE21_CONFIRM_TEXT = 'Tudo certo! Vou te lembrar às 20h de Brasília, aqui no Direct 🧡';
export const LIVE21_NOTE = 'Na segunda, 21/12, às 20h de Brasília, vamos revelar o novo brinde ao vivo aqui no Instagram.';
const early = 'Para receber o lembrete às 20h, me mande LIVE aqui no Direct na segunda, antes desse horário.';
const timely = 'Para receber o lembrete às 20h, responda LIVE aqui no Direct.';
export const inviteWindow = (now: Date) => +now >= LIVE21_START && +now < LIVE21_ALERT;
export const reminderWindow = (now: Date) => +now >= LIVE21_ALERT && +now < LIVE21_END;
export const inReminderReach = (now: Date) => +now > LIVE21_ALERT - 86_400_000 + 5000;
const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function liveRequest(text: string) {
  return /^(?:(?:oi+e*|ola|bom dia|boa tarde|boa noite) )?(?:(?:eu )?(?:quero|me avisa|me avisem|me lembra|me lembrem|manda|me manda|quero participar)(?: (?:o |um )?(?:convite|lembrete))?(?: d[ae]| na| a| pra)? )?live+(?: live+)*(?: por favor| pfv| eu quero)?$/.test(words(text));
}

export const liveNegative = (text: string) =>
  /^(?:nao|pare|parar|dispenso|agora nao|nao obrigada|nao obrigado)$|\b(?:nao (?:me|precisa|quero|vou|irei|posso|tenho|consigo)|desisti|sem interesse|cancelar|sair da lista|stop|pare de|parar de)\b/.test(words(text));

export function liveGiftSupport(text: string) {
  const t=words(text);
  return /\b(?:copo|brinde|adesivos?)\b/.test(t) &&
    /\b(?:meu pedido|minha compra|comprei|paguei|recebi|ja pedi|veio|faltou|chegou|quebrou|quebrado|avaria|estorno|troca|rastreio|reembolso|nao recebi)\b/.test(t);
}

export function giftQuestion(text: string) {
  const t = words(text);
  return /\b(?:copo|brinde)\b/.test(t) && !liveGiftSupport(text) && !liveNegative(text) &&
    !/\b(?:ja (?:garanti|peguei|ganhei|tenho|adquiri)|garanti o meu|ganhei o meu|comprei|fiz meu pedido|sou parceira|meu chegou|meu quebrou)\b/.test(t) &&
    !/\b(?:gravida|saude|posso tomar|crianca|ingredientes|meu cupom|minha comissao|encomenda|reposicao|enviaram|paguei|pedido|cancelar|atacado|fiz a compra|sorteio|parceria paga)\b/.test(t) &&
    (/^(?:o )?(?:copo|brinde|novo brinde)$/.test(t) ||
     text.includes('?') || /\b(?:ainda|qual|quando|como|por que|tem|quero|queria|vem|ganho|ganha|acabou|vinha|sem|inclui|brinde novo|novo brinde|consigo|nao tem|cade)\b/.test(t));
}
export function liveScheduleQuestion(text: string) {
  return /^(?:oi )?(?:e )?(?:que horas|qual (?:o )?horario|quando|que dia)(?: vai ser| sera| e| vai comecar| comeca)? (?:d?a )?live(?: de amanha| de hoje| da follow)?$/.test(words(text));
}
export function liveInvite(now: Date, comment: boolean) {
  const ask = !inReminderReach(now) ? early : comment ? timely : 'Vou te lembrar por aqui às 20h.';
  return 'Oii! Aqui é a Camille da Follow 🧡 Seu pedido de lembrete ficou registrado. '+LIVE21_NOTE+'\n\n'+ask;
}
export function liveExtra(now: Date) {
  return LIVE21_NOTE+' '+(inReminderReach(now) ? timely : early);
}

export function giftResponse(now: Date, conv: ConversationRecord, text: string, invite: boolean) {
  const smaller = conv.stage.startsWith('DOWNSELL') || /\b(?:1|uma|2|duas) caixas?\b/.test(words(text));
  const reserve = +now >= Date.parse('2026-12-20T03:00:00Z') && +now < LIVE21_GIFT_END && !smaller;
  const cup = /\bcopo\b/.test(words(text)) ?
    'O copo de vidro saiu porque podia quebrar no transporte e machucar quem recebia. Também não tínhamos fornecedor fixo. ' : '';
  const current = smaller ? 'A opção de uma ou duas caixas não inclui brinde.' :
    'Hoje, nas ofertas com brinde, enviamos os Adesivos Follow.';
  const benefit = reserve ?
    ' Se você comprar o Ritual de 28 dias hoje, 20/12, conseguimos reservar o novo brinde pra você. Depois da compra, me avise por aqui pra conferirmos a reserva.' : '';
  return cup+current+benefit+(invite ? '\n\n'+liveExtra(now) : '');
}

export interface Live21Entry {
  igUserId: string;
  inviteMid: string;
  deferred?:boolean;
  commentId?: string;
  invitedAt: Date;
}

export function nativeReminderWindow(entry: Live21Entry, history: NativeDirectMessage[], account: string, now: Date) {
  const inbound = history.filter(m=>m.fromId===entry.igUserId);
  if (history.some(m=>m.createdAt>now || ![entry.igUserId,account].includes(m.fromId))) return 'unverified';
  if (inbound.some(m=>m.createdAt>=entry.invitedAt && liveNegative(m.text))) return 'declined';
  if (history.some(m=>m.fromId===account && m.createdAt>=entry.invitedAt &&
      (m.text===LIVE21_REMINDER_TEXT || /(?:ao vivo|live).{0,45}(?:10 minutos|dez minutos)/i.test(m.text)))) return 'already_notified';
  const latest=inbound[0];
  if (!latest || +now - +latest.createdAt >= 86_400_000-5000) return 'closed';
  if (latest.isStoryMention || !latest.text || latest.instagramShares?.length ||
      (latest.createdAt>entry.invitedAt && !history.some(m=>m.fromId===account && m.createdAt>=latest.createdAt) &&
      !liveRequest(latest.text) && !/^(?:sim+|ok+|obrigad[oa]|obg|combinado|me avisa|me lembra|lembrete|quero sim)$/.test(words(latest.text)))) return 'awaiting_review';
  return 'open';
}
