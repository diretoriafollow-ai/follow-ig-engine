import type { ProcessOutcome } from './funnel-engine.ts';
import type { MetaClient, NativeDirectMessage } from './meta-client.ts';

export const LIVE1212_INVITES_FROM = new Date('2026-12-12T03:00:00Z');
export const LIVE1212_OPENS = new Date('2026-12-12T14:00:00Z');
export const LIVE1212_CLOSES = new Date('2026-12-12T14:12:00Z');
export const LIVE1212_OFFER_STARTS = new Date('2026-12-12T03:00:00Z');
export const LIVE1212_OFFER_ENDS = new Date('2026-12-13T02:59:59.999Z');
export const LIVE1212_CAMPAIGN = 'LIVE1212_20261212';
export const LIVE1212_STEP = 'LIVE1212_REMINDER';
export const LIVE1212_OFFER_CAMPAIGN = 'LIVE1212_OFFER_20261212';
export const LIVE1212_OFFER_STEP = 'LIVE1212_OFFER';
export const LIVE1212_INVITE_SCOPE = 'live1212_invite';
export const LIVE1212_INVITE_STEP = 'LIVE1212_INVITE';
export const LIVE1212_INVITE_PROOF_RETRY = 'proof-v2-20261212';
const INVITE_QUESTION = 'Quer que eu te mande um lembrete quando a gente entrar?';
const OPENING_SIGNAL_MS = 90_000;

export const LIVE1212_OFFER_COPY = [
  'A condição da live tá liberada! 🧡',
  '',
  'São 4 caixas de HydroGlow (28 sachês) por R$ 220, em 2x de R$ 110 sem juros, com frete grátis.',
  '',
  'Se quiser, dá pra adicionar o Copo Follow com adesivos por R$ 39,90 no checkout.',
  '',
  'Aproveita hoje, 12/12, até 23h59 de Brasília 👇',
  'https://follownutrition.com.br/live1212/',
].join('\n');

const LIVE_REQUEST_WORDS = new Set(
  'oi ola bom dia boa tarde noite eu quero manda mandar envia enviar passa passar me pode por favor pfv sim claro a o da do de na no essa esse condicao oferta promocao promo link cupom valor preco kit palavra aqui'.split(' '),
);

export function isLive1212OfferActive(now: Date): boolean {
  return now >= LIVE1212_OFFER_STARTS && now <= LIVE1212_OFFER_ENDS;
}

export function isLive1212OfferTrigger(text: string): boolean {
  const words = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return Boolean(words?.includes('live') &&
    words.every((word) => word === 'live' || LIVE_REQUEST_WORDS.has(word) || /^(?:oi+|sim+)$/.test(word)));
}

export interface Live1212Recipient {
  igUserId: string;
  inviteMid: string;
  inviteText: string;
}

export interface Live1212Store {
  stageLive1212(entries: Live1212Recipient[]): Promise<number>;
  pendingLive1212(limit: number): Promise<Live1212Recipient[]>;
  recordLive1212Check(igUserId: string, status: 'pending' | 'finished', reason: string): Promise<void>;
  getLive1212Status(): Promise<Array<{ status: string; reason: string; count: number }>>;
  countLive1212ReplyCandidates?(): Promise<number>;
  getLive1212Signal(): Promise<Date | undefined>;
  setLive1212Signal(observedAt: Date | null): Promise<void>;
}

export function live1212Window(now: Date) {
  return now < LIVE1212_OPENS ? 'scheduled' : now < LIVE1212_CLOSES ? 'opening' : 'expired';
}

export function live1212InviteName(text: string): string | undefined {
  if (!text.endsWith(INVITE_QUESTION) || !text.includes('última live do ano') ||
      !text.includes('condição especial do Ritual 28 Dias')) return;
  return /^Oii, (\p{L}[\p{L}\p{M}'’ -]{0,38})! Aqui é a Camille, da Follow 🧡/u.exec(text)?.[1]?.trim();
}

export function isLive1212InviteTime(at: Date): boolean {
  return at >= LIVE1212_INVITES_FROM && at < LIVE1212_CLOSES;
}

export function isLive1212InviteOpen(at: Date): boolean {
  return at >= LIVE1212_INVITES_FROM && at < LIVE1212_OPENS;
}

export function isLive1212ApprovedInvite(text: string): boolean {
  const prefix = /^Oii, \p{L}[\p{L}\p{M}'’ -]{0,38}! Aqui é a Camille, da Follow 🧡 Lembrei que você tinha perguntado sobre [\p{L}\p{M}\p{N} ,’'()/-]{1,150}\. Hoje eu e o Miguel vamos fazer nossa última live do ano e vou falar disso por lá\. Também vai ter uma condição especial do Ritual 28 Dias\. /u;
  const copy = prefix.exec(text);
  return !!copy && text.slice(copy[0].length) === INVITE_QUESTION;
}

function normalizeReply(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[🧡❤✨]+/gu, ' ')
    .replace(/^(?:(?:(?:oi+e*|ola|bom dia|boa tarde|boa noite)(?:[ ,]+camille)?|(?:tudo|td) bem)[ ,.!?]+)+/u, '')
    .replace(/[!.,]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function acceptsLive1212(text: string): boolean {
  const reply = normalizeReply(text);
  if (/^(?:(?:sim+ |claro )?(?:pode(?: sim+| ser| (?:me )?(?:avisar|mandar|enviar)(?: o lembrete)?)?|(?:eu )?quero(?: sim+| (?:receber )?o lembrete)?|(?:me )?(?:manda|envia)(?: sim+| o lembrete)?|(?:por favor )?me avisa(?: quando (?:entrar|comecar)(?:em)?)?)|sim+|claro(?: que sim)?|ok+|combinado)(?: por favor| pfv| (?:muito )?obrigad[oa])?$/.test(reply)) return true;
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length !== 3) return false;
  const greeting = lines[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return /^(?:oi+e*|ola)[,.! ]+(?:bom dia|boa tarde|boa noite)(?:[, ]+[\p{L}][\p{L}'’ -]{0,30})?[.! ]*$/u.test(greeting) &&
    normalizeReply(lines[1]) === 'quero sim' &&
    normalizeReply(lines[2]) === 'estou tentando conseguir um cartao de credito emprestado pois nao tenho o valor agora';
}

export function isLive1212ReplyCandidate(text: string): boolean {
  return acceptsLive1212(text) || /^(?:beleza|nao|agora nao)$/.test(normalizeReply(text)) ||
    neutralLive1212Acknowledgment(text) || isLive1212RelatedQuestion(text);
}

export function isLive1212RelatedQuestion(text: string): boolean {
  return /^(?:a live (?:sera|vai ser) aqui no instagram|(?:mas )?(?:pra|para) participar tambem do #?teamfollow)\s*\?$/.test(normalizeReply(text));
}

function neutralLive1212Acknowledgment(text: string): boolean {
  const trimmed = text.trim();
  return /^(?:(?:muito )?obrigad[oa]|obg|valeu)$/.test(normalizeReply(trimmed)) ||
    /^(?:(?:🧡|❤|✨|🙏|👍|👌|😊)[\p{Emoji_Modifier}\uFE0F\s]*)+$/u.test(trimmed);
}

export function isReplyToLive1212Invite(incoming: NativeDirectMessage, anchor: NativeDirectMessage | undefined, accountId: string): boolean {
  return !!anchor && anchor.fromId === accountId && incoming.fromId !== accountId &&
    (!incoming.replyToMid || incoming.replyToMid === anchor.id) &&
    isLive1212InviteTime(anchor.createdAt) && Boolean(live1212InviteName(anchor.text)) &&
    incoming.createdAt > anchor.createdAt && incoming.createdAt.getTime() - anchor.createdAt.getTime() < 24 * 60 * 60_000;
}

export function resolveLive1212Acceptance(entry: Live1212Recipient, history: NativeDirectMessage[], accountId: string) {
  const acknowledgments: NativeDirectMessage[] = [];
  const isLeadText = (m: NativeDirectMessage) =>
    m.fromId === entry.igUserId && !m.isStoryMention && !m.instagramShares?.length;
  for (const message of history) {
    if (isLeadText(message) &&
        (neutralLive1212Acknowledgment(message.text) || isLive1212RelatedQuestion(message.text)) && acknowledgments.length < 2) {
      acknowledgments.push(message);
      continue;
    }
    if (!isLeadText(message) || !acceptsLive1212(message.text)) return;
    const anchor = message.replyToMid ? history.find((m) => m.id === message.replyToMid) : history[acknowledgments.length + 1];
    if (!anchor || anchor.id !== entry.inviteMid || anchor.text !== entry.inviteText ||
        !isReplyToLive1212Invite(message, anchor, accountId)) return;
    if (acknowledgments.some((ack) =>
      ack.id === message.id || ack.createdAt < message.createdAt ||
      ack.createdAt.getTime() - message.createdAt.getTime() > (isLive1212RelatedQuestion(ack.text) ? 120_000 : 60_000) ||
      (ack.replyToMid && ack.replyToMid !== message.id && ack.replyToMid !== anchor.id))) return;
    return { accept: message, anchor, latest: acknowledgments[0] ?? message, acknowledgments };
  }
}

export function live1212ReminderText(name: string): string {
  return `Oii, ${name}! Já estamos ao vivo no Instagram da Follow 🧡 Vem acompanhar por aqui: https://www.instagram.com/follownutrition.br/`;
}

interface Live1212RunnerDependencies {
  store: Live1212Store;
  meta: MetaClient;
  withLock: <T>(userId: string, fn: () => Promise<T>) => Promise<T>;
  send: (entry: Live1212Recipient, clock: () => Date, live: () => Promise<boolean>) => Promise<ProcessOutcome>;
  enabled: boolean;
  clock?: () => Date;
}

export class Live1212Runner {
  private readonly deps: Live1212RunnerDependencies;
  private ticking = false;
  private lastSignal?: { confirmedAt: Date; source: 'meta' | 'operator' };
  private signalCheck?: Promise<boolean>;

  constructor(deps: Live1212RunnerDependencies) {
    this.deps = deps;
  }

  private now = () => this.deps.clock?.() ?? new Date();

  async status() {
    const now = this.now();
    const [counts, pendingWithReply] = await Promise.all([
      this.deps.store.getLive1212Status(),
      this.deps.store.countLive1212ReplyCandidates?.(),
    ]);
    return {
      workerEnabled: this.deps.enabled,
      window: live1212Window(now), opensAt: LIVE1212_OPENS, closesAt: LIVE1212_CLOSES,
      signal: this.lastSignal?.source ?? null, lastSignalAt: this.lastSignal?.confirmedAt ?? null,
      counts, pendingWithReply,
    };
  }

  private async checkLive(): Promise<boolean> {
    if (!this.deps.enabled || live1212Window(this.now()) !== 'opening') return false;
    if (this.lastSignal?.source === 'meta' && this.now().getTime() - this.lastSignal.confirmedAt.getTime() < 8_000) return true;
    return this.signalCheck ??= this.readLiveSignal().finally(() => { this.signalCheck = undefined; });
  }

  private async readLiveSignal(): Promise<boolean> {
    const broadcast = await this.deps.meta.fetchLiveBroadcasts?.();
    const now = this.now();
    this.lastSignal = undefined;
    if (live1212Window(now) !== 'opening') return false;
    if (broadcast !== undefined) {
      if (broadcast.length !== 1 || broadcast[0] < LIVE1212_OPENS || broadcast[0] > now) return false;
      this.lastSignal = { confirmedAt: now, source: 'meta' };
      return true;
    }
    const operator = await this.deps.store.getLive1212Signal();
    if (!operator || operator < LIVE1212_OPENS || operator > now || now.getTime() - operator.getTime() > OPENING_SIGNAL_MS) return false;
    this.lastSignal = { confirmedAt: operator, source: 'operator' };
    return true;
  }

  async runOnce(): Promise<void> {
    if (this.ticking || !this.deps.enabled || live1212Window(this.now()) !== 'opening') return;
    this.ticking = true;
    try {
      if (!await this.checkLive()) return;
      const entries = await this.deps.store.pendingLive1212(24);
      for (let offset = 0; offset < entries.length && live1212Window(this.now()) === 'opening'; offset += 4) {
        await Promise.all(entries.slice(offset, offset + 4).map(async (entry) => {
          try {
            await this.deps.withLock(entry.igUserId, async () => {
              const outcome = await this.deps.send(entry, this.now, () => this.checkLive());
              const reason = outcome.reason ?? outcome.action ?? 'unknown';
              const pending = outcome.retryable || reason === 'live1212_no_current_acceptance' || reason === 'live1212_not_on_air';
              await this.deps.store.recordLive1212Check(entry.igUserId, pending ? 'pending' : 'finished', reason);
            });
          } catch {
            await this.deps.store.recordLive1212Check(entry.igUserId, 'pending', 'live1212_check_error');
          }
        }));
      }
    } finally {
      this.ticking = false;
    }
  }
}
