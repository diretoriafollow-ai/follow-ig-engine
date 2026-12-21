import { LIVE21_POSTS } from './live2112.ts';
import crypto from 'node:crypto';
import type { InstagramShareReference, NormalizedEvent } from '../types.ts';
import { hasStoreCallToAction } from './commercial-entry.ts';

export interface MetaSendResult {
  ok: boolean;
  messageId?: string;
  uncertain?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface IgMediaSummary {
  id: string;
  caption: string;
  mediaType: string;
  permalink?: string;
  timestamp: string;
  commentsCount?: number;
}

export interface IgMediaComment {
  id: string;
  text: string;
  timestamp: string;
  fromId: string;
  username?: string;
}

export interface ReviewedRitualComment extends IgMediaComment {
  publicVisible?: boolean;
  mediaId: string;
  storeCta?: boolean;
  liveCta?: boolean;
}

export interface NativeDirectMessage {
  id: string;
  fromId: string;
  text: string;
  createdAt: Date;
  replyToMid?: string;
  instagramShares?: InstagramShareReference[];
  isStoryMention?: boolean;
}

export type RitualReelProof = 'verified' | 'verified_store' | 'media_not_owned_or_not_reel' | 'ritual_cta_missing' | 'media_source_unavailable';

export interface MetaClient {
  sendDirectMessage(recipientId: string, text: string): Promise<MetaSendResult>;
  sendPrivateReplyToComment(commentId: string, text: string): Promise<MetaSendResult>;
  sendPublicCommentReply(commentId: string, text: string): Promise<MetaSendResult>;
  verifyTokenIdentity?(): Promise<{ ok: boolean; userId?: string; username?: string; error?: string }>;
  fetchRecentMessagesOnce?(
    igUserId: string,
    limit?: number,
  ): Promise<NativeDirectMessage[]>;
  fetchDirectHistory?(igUserId: string, limit?: number, allowAbsent?: boolean): Promise<NativeDirectMessage[] | undefined>;
  fetchReviewedRitualComment?(commentId: string, purpose?: 'live21-private'): Promise<ReviewedRitualComment | undefined>;
  fetchLiveBroadcasts?(): Promise<Date[] | undefined>;
  fetchDirectShareReferences?(mid: string, senderId: string): Promise<InstagramShareReference[]>;
  verifyRitualReel?(references: InstagramShareReference[]): Promise<RitualReelProof>;
  fetchUserFirstName?(igUserId: string): Promise<string | undefined>;
  fetchUserUsername?(igUserId: string): Promise<string | undefined>;
  fetchRecentOwnMedia?(limit?: number): Promise<IgMediaSummary[]>;
  fetchMediaComments?(mediaId: string, limit?: number): Promise<IgMediaComment[]>;
}

const INSTAGRAM_SHARE_TYPES = new Set(['ig_reel', 'ig_post', 'share', 'reel']);
const FOLLOW_INSTAGRAM_USERNAME = 'follownutrition.br';

function instagramMediaPermalink(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !['www.instagram.com', 'instagram.com'].includes(url.hostname)) return;
    if (/^\/stories\//i.test(url.pathname)) return;
    const path = /^\/(?:[\w.]+\/)?(?:reels?|p)\/([\w-]+)\/?$/.exec(url.pathname);
    if (path) return path[1];
  } catch {
    return;
  }
}

function isInstagramStoryUrl(value: unknown): boolean {
  return typeof value === 'string' && /^https?:\/\/(?:www\.)?instagram\.com\/stories\//i.test(value);
}

function instagramShareReference(id: unknown, url: unknown): InstagramShareReference | undefined {
  if (isInstagramStoryUrl(url)) return;
  const mediaId = typeof id === 'string' && /^\d{6,30}$/.test(id) ? id : undefined;
  const permalink = instagramMediaPermalink(url);
  if (mediaId || permalink) return { mediaId, permalink };
}

export function extractInstagramShareReferencesFromText(text: string): InstagramShareReference[] {
  const url = text.trim();
  if (!/^https:\/\/\S+$/i.test(url)) return [];
  const reference = instagramShareReference(undefined, url);
  return reference ? [reference] : [];
}

function nativeShareReferences(shares: unknown): InstagramShareReference[] {
  if (!Array.isArray(shares)) return [];
  return shares.flatMap((share: { type?: string; id?: string; link?: string; url?: string } | null) => {
    if (!share || (share.type != null && !INSTAGRAM_SHARE_TYPES.has(share.type))) return [];
    const reference = instagramShareReference(share.id, share.link ?? share.url);
    return reference ? [reference] : [];
  });
}

function blocksRitualTrigger(caption: string): boolean {
  const plain = caption.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toLowerCase();
  return /\b(?:nao|nunca|jamais)\s+(?:(?:e (?:pra|para)|deve|precisa|pode)\s+)?(?:coment[ae]|digit[ae]|escrev[ae]|mand[ae]|envi[ae]|compartilh[ae])(?:r|m)?\b[^.!?;]{0,100}\b(?:ritual|natal|copo|(?:n[ao]|pel[ao]|via|por)\s+(?:(?:noss[ao]|se[uo])\s+)?(?:direct|dm|inbox))\b/.test(plain);
}

/**
 * Valida a assinatura HMAC-SHA256 oficial da Meta (X-Hub-Signature-256).
 * Suporta um único segredo ou múltiplos segredos separados por vírgula
 * (ex.: Instagram App Secret + Facebook App Secret) com trim e comparação constante.
 */
export function verifyMetaWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const normalizedSig = signatureHeader.trim().toLowerCase();
  const sigBuf = Buffer.from(normalizedSig);

  const secrets = appSecret
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const secret of secrets) {
    const expected =
      'sha256=' +
      crypto.createHmac('sha256', secret).update(rawBody).digest('hex').toLowerCase();
    const expBuf = Buffer.from(expected);
    if (sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf)) {
      return true;
    }
  }
  return false;
}

/**
 * Normaliza payloads do webhook do Instagram (mensagens, ecos, leituras, reels e comentários)
 * em eventos uniformes prontos para deduplicação e enfileiramento.
 */
export function parseMetaWebhookPayload(payload: any): NormalizedEvent[] {
  const events: NormalizedEvent[] = [];
  if (!payload || !Array.isArray(payload.entry)) return events;

  for (const entry of payload.entry) {
    const igAccountId = String(entry.id || '');

    // 1. Mensagens diretas, ecos, leituras e compartilhamentos de Reel
    if (Array.isArray(entry.messaging)) {
      for (const m of entry.messaging) {
        const senderId = String(m.sender?.id || '');
        const recipientId = String(m.recipient?.id || '');
        const timestamp = m.timestamp ? new Date(Number(m.timestamp)) : new Date();

        if (m.read?.mid) {
          events.push({
            eventKey: `read:${senderId}:${m.read.mid}`,
            eventType: 'dm_read',
            igAccountId,
            igUserId: senderId,
            metaMid: String(m.read.mid),
            textBody: '',
            isEcho: false,
            occurredAt: timestamp,
            rawPayload: m,
          });
          continue;
        }

        if (m.message) {
          if (m.message.is_deleted || !m.message.mid || !m.timestamp || !Number.isFinite(timestamp.getTime())) continue;
          const isEcho = Boolean(m.message.is_echo) || senderId === igAccountId;
          const mid = String(m.message.mid);
          const userId = isEcho ? recipientId : senderId;
          if (!userId || userId === igAccountId) continue;
          const attachments: any[] = Array.isArray(m.message.attachments)
            ? m.message.attachments
            : [];
          const hasStoryMention = attachments.some((a) =>
            a?.type === 'story_mention' ||
            (INSTAGRAM_SHARE_TYPES.has(a?.type) &&
              (isInstagramStoryUrl(a.payload?.url) || isInstagramStoryUrl(a.payload?.link))),
          );
          const hasAudio = attachments.some((a) => a?.type === 'audio');
          const hasVisualMedia = attachments.some((a) => a?.type === 'image' || a?.type === 'video');
          const isStoryReply = Boolean(m.message.reply_to?.story);
          const textBody = String(m.message.text || '').trim();
          const textShares = extractInstagramShareReferencesFromText(textBody);
          const hasReelShare = attachments.some((a) => INSTAGRAM_SHARE_TYPES.has(a?.type)) || textShares.length > 0 ||
            (Boolean(m.message.is_unsupported) && textBody === '' && !hasAudio && !hasVisualMedia);
          if (!isEcho && !hasStoryMention && !isStoryReply && hasReelShare &&
              recipientId !== igAccountId) continue;

          const eventType = isEcho
            ? 'dm_echo'
            : hasStoryMention
              ? 'story_mention'
              : isStoryReply
                ? 'story_reply'
                : hasReelShare
                  ? 'reel_share'
                  : 'dm_inbound';

          const instagramShares = eventType === 'reel_share' ? attachments.flatMap((a) => {
            if (!INSTAGRAM_SHARE_TYPES.has(a?.type)) return [];
            const id = a.payload?.reel_video_id ?? a.payload?.video_id ?? a.payload?.ig_post_media_id ?? a.payload?.media_id ?? a.payload?.id;
            const reference = instagramShareReference(id, a.payload?.url ?? a.payload?.link);
            return reference ? [reference] : [];
          }).concat(textShares) : undefined;
          const referral = m.message.referral ?? m.referral;
          events.push({
            eventKey: `${eventType}:${mid}`,
            eventType,
            igAccountId,
            igUserId: userId,
            metaMid: mid,
            replyToMid: typeof m.message.reply_to?.mid === 'string' ? m.message.reply_to.mid : undefined,
            textBody,
            isEcho,
            isStoryMention: hasStoryMention,
            isAudioOnly: !isEcho && textBody === '' && hasAudio,
            isImageOnly: !isEcho && textBody === '' && !hasReelShare && !hasAudio && hasVisualMedia,
            isMediaOnly: !isEcho && textBody === '' && !hasReelShare && !hasAudio && attachments.length > 0,
            inboxFolder: recipientId === igAccountId && !isEcho && /^requests?$/i.test(m.message.folder ?? '')
              ? 'requests' : undefined,
            adReferral: recipientId === igAccountId && !isEcho && referral?.source === 'ADS' &&
              /^(?:[0-9]+)$/.test(String(referral.ad_id ?? '')) ? true : undefined,
            instagramShares: !m.message.is_unsupported && recipientId === igAccountId
              ? instagramShares : undefined,
            occurredAt: timestamp,
            rawPayload: m,
          });
        }
      }
    }

    // 2. Comentários em posts, Reels e bate-papo de Lives (comments + live_comments)
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        if ((change.field !== 'comments' && change.field !== 'live_comments') || !change.value) continue;
        const v = change.value;
        const commentId = String(v.id || '');
        const fromId = String(v.from?.id || '');
        if (!commentId || !fromId) continue;
        // Ignora comentários feitos pela própria conta oficial
        if (fromId === igAccountId || String(v.from?.username ?? '').toLowerCase() === FOLLOW_INSTAGRAM_USERNAME) continue;

        const isLiveComment = change.field === 'live_comments' ||
          String(v.media?.media_product_type ?? '').toUpperCase() === 'LIVE';
        const rawTs = v.timestamp ?? entry.time;
        const epoch = typeof rawTs === 'number' || (typeof rawTs === 'string' && /^\d+$/.test(rawTs.trim()))
          ? Number(rawTs) : undefined;
        const timestamp = epoch !== undefined ? new Date(epoch < 1e12 ? epoch * 1000 : epoch) : new Date(rawTs ?? NaN);
        const validTime = Number.isFinite(timestamp.getTime());
        if (isLiveComment && !validTime) continue;

        events.push({
          eventKey: isLiveComment ? `live_comment:${commentId}` : `comment:${commentId}`,
          eventType: 'comment',
          igAccountId,
          igUserId: fromId,
          username: v.from?.username ? String(v.from.username) : undefined,
          commentId,
          mediaId: v.media?.id ? String(v.media.id) : undefined,
          textBody: String(v.text || '').trim(),
          isEcho: false,
          isLiveComment,
          occurredAt: validTime ? timestamp : new Date(),
          rawPayload: change,
        });
      }
    }
  }

  return events;
}

export class MetaGraphClient implements MetaClient {
  private baseUrl: string;
  private accessToken: string;
  private igUserId: string;
  private ownMedia?: {
    expiresAt: number;
    rows: Promise<Array<{ id: string; shortcode?: string; caption: string }> | undefined>;
  };

  constructor(opts: { graphVersion: string; accessToken: string; igUserId: string }) {
    this.baseUrl = `https://graph.instagram.com/${opts.graphVersion}`;
    this.accessToken = opts.accessToken;
    this.igUserId = opts.igUserId;
  }

  private async postJson(url: string, body: Record<string, unknown>): Promise<MetaSendResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.accessToken}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok) {
        return {
          ok: true,
          messageId: String(data.message_id || data.id || ''),
        };
      }
      const errCode = String(data?.error?.code ?? res.status);
      const errMsg = String(data?.error?.message ?? `HTTP ${res.status}`);
      // 5xx pode ter sido processado parcialmente pela Meta -> tratar como incerto
      return {
        ok: false,
        uncertain: res.status >= 500,
        errorCode: errCode,
        errorMessage: errMsg,
      };
    } catch (err: any) {
      // Timeout ou queda de rede após disparar requisição -> efeito incerto (nunca duplicar cegamente)
      return {
        ok: false,
        uncertain: true,
        errorCode: 'NETWORK_OR_TIMEOUT',
        errorMessage: String(err?.message || err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async sendDirectMessage(recipientId: string, text: string): Promise<MetaSendResult> {
    return this.postJson(`${this.baseUrl}/${this.igUserId}/messages`, {
      recipient: { id: recipientId },
      message: { text },
    });
  }

  async sendPrivateReplyToComment(commentId: string, text: string): Promise<MetaSendResult> {
    return this.postJson(`${this.baseUrl}/${this.igUserId}/messages`, {
      recipient: { comment_id: commentId },
      message: { text },
    });
  }

  async sendPublicCommentReply(commentId: string, text: string): Promise<MetaSendResult> {
    return this.postJson(`${this.baseUrl}/${commentId}/replies`, {
      message: text,
    });
  }

  /**
   * Confere no boot se IG_ACCESS_TOKEN está válido e pertence à conta oficial (somente leitura).
   */
  async verifyTokenIdentity(): Promise<{
    ok: boolean;
    userId?: string;
    username?: string;
    error?: string;
  }> {
    if (!this.accessToken) return { ok: false, error: 'missing_access_token' };
    try {
      const res = await fetch(`${this.baseUrl}/me?fields=user_id,username`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status}: ${String(data?.error?.message || '')}` };
      }
      return {
        ok: true,
        userId: String(data.user_id || data.id || ''),
        username: String(data.username || ''),
      };
    } catch (err: any) {
      return { ok: false, error: String(err?.message || err) };
    }
  }

  /**
   * Hidratação única de contexto (sem paginação, máx. 5 msgs) para leads que iniciaram
   * a conversa no Apps Script antes da virada para o novo motor.
   */
  async fetchRecentMessagesOnce(
    igUserId: string,
    limit = 5,
  ): Promise<NativeDirectMessage[]> {
    return (await this.fetchDirectHistory(igUserId, limit))?.filter((m) => m.text).reverse() ?? [];
  }

  async fetchDirectHistory(igUserId: string, limit = 14, allowAbsent = false): Promise<NativeDirectMessage[] | undefined> {
    if (!this.accessToken || !this.igUserId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const url = `${this.baseUrl}/me/conversations?user_id=${encodeURIComponent(
        igUserId,
      )}&fields=participants,messages.limit(${limit}){id,from,message,created_time,reply_to,shares{id,link},story{mention{id,link}}}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal,
      });
      if (!res.ok) return undefined;
      const json: any = await res.json().catch(() => ({}));
      if (allowAbsent && Array.isArray(json.data) && json.data.length === 0 && !json.paging?.next) return [];
      if (json?.data?.length !== 1 || json.paging?.next) return undefined;
      const thread = json.data[0];
      const participants: string[] = (thread.participants?.data ?? []).map((p: any) => String(p.id));
      if (participants.length !== 2 || !participants.includes(this.igUserId) || !participants.includes(igUserId)) return undefined;
      const msgs: any[] = thread.messages?.data ?? [];
      const result = msgs.map((m) => ({
          id: String(m.id || ''),
          fromId: String(m.from?.id || ''),
          text: String(m.message || '').trim(),
          createdAt: new Date(m.created_time ?? ''),
          replyToMid: typeof m.reply_to?.mid === 'string' ? m.reply_to.mid : undefined,
          instagramShares: nativeShareReferences(m.shares?.data),
          isStoryMention: Boolean(m.story?.mention) || (Array.isArray(m.shares?.data) &&
            m.shares.data.some((share: { link?: string; url?: string } | null) =>
              isInstagramStoryUrl(share?.link ?? share?.url))),
        }));
      if (!result.length || result.some((m) => !m.id || !participants.includes(m.fromId) || !Number.isFinite(m.createdAt.getTime()))) return undefined;
      return result.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchLiveBroadcasts(): Promise<Date[] | undefined> {
    if (!this.igUserId || !this.accessToken) return;
    const data = await this.readShareProof(`${encodeURIComponent(this.igUserId)}/live_media`,
      new URLSearchParams({ fields: 'id,timestamp', limit: '5' }));
    if (!Array.isArray(data?.data)) return;
    const starts: Date[] = [];
    for (const item of data.data) {
      const start = new Date(item?.timestamp);
      if (typeof item?.id !== 'string' || !item.id || typeof item.timestamp !== 'string' || !Number.isFinite(start.getTime())) return;
      starts.push(start);
    }
    return starts;
  }

  private async readShareProof(path: string, query: URLSearchParams, signal = AbortSignal.timeout(2500)) {
    if (!this.accessToken) return undefined;
    try {
      const response = await fetch(`${this.baseUrl}/${path}?${query}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal,
        redirect: 'error',
      });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  }

  async fetchReviewedRitualComment(commentId: string, purpose?: 'live21-private'): Promise<ReviewedRitualComment | undefined> {
    if (!/^\d{6,30}$/.test(commentId)) return;
    const row = await this.readShareProof(commentId, new URLSearchParams({
      fields: 'id,text,timestamp,from,hidden,media{id,username,media_product_type,caption}',
    }));
    // The two official posts specifically solicit this reminder. Never unhide or publicly reply.
    const explicitPrivateRequest = purpose==='live21-private' && row?.hidden===true &&
      LIVE21_POSTS.includes(row.media?.id) && typeof row.text==='string' &&
      /^[\s\p{P}\p{S}]*live+[\s\p{P}\p{S}\uFE0F]*$/iu.test(row.text);
    if (row?.id !== commentId || (row.hidden !== false && !explicitPrivateRequest) ||
        row.media?.username !== FOLLOW_INSTAGRAM_USERNAME ||
        !['FEED', 'REELS'].includes(row.media.media_product_type) ||
        !/^\d{6,30}$/.test(row.media.id ?? '') || !/^\d{6,30}$/.test(row.from?.id ?? '') ||
        row.from.id === this.igUserId || typeof row.from.username !== 'string' ||
        row.from.username.toLowerCase() === FOLLOW_INSTAGRAM_USERNAME ||
        typeof row.text !== 'string' || !Number.isFinite(Date.parse(row.timestamp ?? ''))) return;
    return {
      id: commentId, fromId: String(row.from.id), username: row.from.username, publicVisible: row.hidden===false,
      mediaId: String(row.media.id), text: row.text.trim(), timestamp: row.timestamp,
      liveCta: /\b(?:coment[ae]|digit[ae]|escrev[ae]|mand[ae]|envi[ae])\s+(?:a palavra\s+)?["“'‘]?live\b/i.test(row.media.caption ?? ''),
      storeCta: hasStoreCallToAction(String(row.media.caption ?? '')),
    };
  }

  async fetchDirectShareReferences(mid: string, senderId: string): Promise<InstagramShareReference[]> {
    const data = await this.readShareProof(encodeURIComponent(mid), new URLSearchParams({
      fields: 'id,from,shares{id,link}',
    }));
    if (data?.id !== mid || String(data.from?.id) !== senderId) return [];
    return nativeShareReferences(data.shares?.data);
  }

  private async fetchOwnReels() {
    const rows: Array<{ id: string; shortcode?: string; caption: string }> = [];
    const query = new URLSearchParams({
      fields: 'id,username,caption,media_type,media_product_type,permalink',
      limit: '100',
    });
    const signal = AbortSignal.timeout(12_000);
    const seen = new Set<string>();
    for (let page = 0; page < 12; page++) {
      const data = await this.readShareProof('me/media', query, signal);
      if (!Array.isArray(data?.data)) return rows.length ? rows : undefined;
      for (const item of data.data) {
        if (typeof item?.id !== 'string' || (typeof item.username === 'string' &&
            item.username.toLowerCase() !== FOLLOW_INSTAGRAM_USERNAME)) continue;
        rows.push({
          id: item.id, shortcode: instagramMediaPermalink(item.permalink),
          caption: typeof item.caption === 'string' ? item.caption : '',
        });
      }
      const next = data.paging?.cursors?.after;
      if (!data.paging?.next || typeof next !== 'string' || !next || seen.has(next)) break;
      seen.add(next);
      query.set('after', next);
    }
    return rows;
  }

  async verifyRitualReel(references: InstagramShareReference[]): Promise<RitualReelProof> {
    if (!this.ownMedia || Date.now() >= this.ownMedia.expiresAt) {
      this.ownMedia = { expiresAt: Date.now() + 300_000, rows: this.fetchOwnReels() };
    }
    const rows = await this.ownMedia.rows;
    if (!rows) this.ownMedia = undefined;
    const matched = (rows ?? []).filter((item) => references.some((ref) =>
      ref.permalink ? ref.permalink === item.shortcode : ref.mediaId === item.id));
    if (!matched.length) {
      const missing = references.filter((ref) => ref.mediaId && /^\d{6,30}$/.test(ref.mediaId) &&
        !rows?.some((row) => row.id === ref.mediaId));
      const signal = AbortSignal.timeout(2500);
      for (const mediaId of new Set(missing.map((ref) => ref.mediaId!))) {
        const item = await this.readShareProof(mediaId, new URLSearchParams({
          fields: 'id,username,caption,media_type,media_product_type,permalink',
        }), signal);
        if (item?.id !== mediaId || typeof item.username !== 'string' ||
            item.username.toLowerCase() !== FOLLOW_INSTAGRAM_USERNAME) continue;
        const shortcode = instagramMediaPermalink(item.permalink);
        if (!missing.some((ref) => ref.mediaId === mediaId && (!ref.permalink || ref.permalink === shortcode))) continue;
        const media = { id: mediaId, shortcode, caption: typeof item.caption === 'string' ? item.caption : '' };
        rows?.push(media);
        matched.push(media);
      }
    }
    if (!matched.length) return rows ? 'media_not_owned_or_not_reel' : 'media_source_unavailable';
    if (matched.some((m) => blocksRitualTrigger(m.caption))) return 'ritual_cta_missing';
    if (matched.every((m) => hasStoreCallToAction(m.caption))) return 'verified_store';
    return matched.some((m) => hasStoreCallToAction(m.caption)) ? 'ritual_cta_missing' : 'verified';
  }

  /**
   * Consulta leve de nome público para personalizar {primeiro_nome} no convite de Natal.
   */
  async fetchUserFirstName(igUserId: string): Promise<string | undefined> {
    return this.fetchUserProfileField(igUserId, 'name');
  }

  async fetchUserUsername(igUserId: string): Promise<string | undefined> {
    return this.fetchUserProfileField(igUserId, 'username');
  }

  private async fetchUserProfileField(igUserId: string, field: 'name' | 'username'): Promise<string | undefined> {
    if (!this.accessToken || !igUserId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_500);
    try {
      const res = await fetch(`${this.baseUrl}/${encodeURIComponent(igUserId)}?fields=${field}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal,
      });
      if (!res.ok) return undefined;
      const data: any = await res.json().catch(() => ({}));
      return typeof data?.[field] === 'string' ? data[field].trim() : undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Lista vídeos/posts recentes da conta oficial para o Caça-Comentários (janela 7 dias).
   */
  async fetchRecentOwnMedia(limit = 15): Promise<IgMediaSummary[]> {
    if (!this.accessToken) return [];
    const url = `${this.baseUrl}/me/media?fields=id,caption,media_type,permalink,timestamp,comments_count&limit=${limit}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) return [];
    const json: any = await res.json().catch(() => ({}));
    const rows: any[] = Array.isArray(json?.data) ? json.data : [];
    return rows.map((m) => ({
      id: String(m.id || ''),
      caption: String(m.caption || '').slice(0, 120),
      mediaType: String(m.media_type || ''),
      permalink: m.permalink ? String(m.permalink) : undefined,
      timestamp: String(m.timestamp || ''),
      commentsCount: typeof m.comments_count === 'number' ? m.comments_count : undefined,
    }));
  }

  /**
   * Lê comentários de um vídeo/post próprio (até 2 páginas / 100 comentários por chamada).
   */
  async fetchMediaComments(mediaId: string, limit = 100): Promise<IgMediaComment[]> {
    if (!this.accessToken || !mediaId) return [];
    const out: IgMediaComment[] = [];
    let nextUrl: string | null =
      `${this.baseUrl}/${encodeURIComponent(mediaId)}/comments?fields=id,text,timestamp,from{id,username}&limit=50`;

    for (let page = 0; page < 4 && nextUrl && out.length < limit; page++) {
      const res = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      if (!res.ok) break;
      const json: any = await res.json().catch(() => ({}));
      const rows: any[] = Array.isArray(json?.data) ? json.data : [];
      for (const c of rows) {
        const fromId = String(c.from?.id || '');
        if (!c.id || !fromId) continue;
        out.push({
          id: String(c.id),
          text: String(c.text || '').trim(),
          timestamp: String(c.timestamp || ''),
          fromId,
          username: c.from?.username ? String(c.from.username) : undefined,
        });
      }
      const next: string | undefined = json?.paging?.next;
      nextUrl = next && next !== nextUrl ? next : null;
    }
    return out.slice(0, limit);
  }
}
