import crypto from 'node:crypto';
import type { NormalizedEvent } from '../types.ts';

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

export interface NativeDirectMessage {
  id: string;
  fromId: string;
  text: string;
  createdAt: Date;
  replyToMid?: string;
}

export interface MetaClient {
  sendDirectMessage(recipientId: string, text: string): Promise<MetaSendResult>;
  sendPrivateReplyToComment(commentId: string, text: string): Promise<MetaSendResult>;
  sendPublicCommentReply(commentId: string, text: string): Promise<MetaSendResult>;
  verifyTokenIdentity?(): Promise<{ ok: boolean; userId?: string; username?: string; error?: string }>;
  fetchRecentMessagesOnce?(
    igUserId: string,
    limit?: number,
  ): Promise<Array<{ id: string; fromId: string; text: string; createdAt: Date }>>;
  fetchDirectHistory?(igUserId: string, limit?: number): Promise<NativeDirectMessage[] | undefined>;
  fetchUserFirstName?(igUserId: string): Promise<string | undefined>;
  fetchRecentOwnMedia?(limit?: number): Promise<IgMediaSummary[]>;
  fetchMediaComments?(mediaId: string, limit?: number): Promise<IgMediaComment[]>;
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
            a.type === 'story_mention' ||
            (a.type === 'share' && /^https?:\/\/(?:www\.)?instagram\.com\/stories\//i.test(a.payload?.url ?? '')),
          );
          const hasReelShare = attachments.some(
            (a) => a.type === 'ig_reel' || a.type === 'ig_post' || a.type === 'share' || a.type === 'reel',
          );
          const hasAudio = attachments.some((a) => a.type === 'audio');
          const isStoryReply = Boolean(m.message.reply_to?.story);
          const textBody = String(m.message.text || '').trim();

          const eventType = isEcho
            ? 'dm_echo'
            : hasStoryMention
              ? 'story_mention'
              : hasReelShare
                ? 'reel_share'
                : isStoryReply
                  ? 'story_reply'
                  : 'dm_inbound';

          events.push({
            eventKey: `${eventType}:${mid}`,
            eventType,
            igAccountId,
            igUserId: userId,
            metaMid: mid,
            replyToMid: typeof m.message.reply_to?.mid === 'string' ? m.message.reply_to.mid : undefined,
            textBody,
            isEcho,
            isAudioOnly: !isEcho && textBody === '' && hasAudio,
            isMediaOnly: !isEcho && textBody === '' && !hasReelShare && !hasAudio && attachments.length > 0,
            occurredAt: timestamp,
            rawPayload: m,
          });
        }
      }
    }

    // 2. Comentários em posts e Reels
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        if (change.field !== 'comments' || !change.value) continue;
        const v = change.value;
        const commentId = String(v.id || '');
        const fromId = String(v.from?.id || '');
        if (!commentId || !fromId) continue;
        // Ignora comentários feitos pela própria conta oficial
        if (fromId === igAccountId) continue;

        events.push({
          eventKey: `comment:${commentId}`,
          eventType: 'comment',
          igAccountId,
          igUserId: fromId,
          username: v.from?.username ? String(v.from.username) : undefined,
          commentId,
          mediaId: v.media?.id ? String(v.media.id) : undefined,
          textBody: String(v.text || '').trim(),
          isEcho: false,
          occurredAt: v.timestamp ? new Date(v.timestamp) : new Date(),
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

  async fetchDirectHistory(igUserId: string, limit = 14): Promise<NativeDirectMessage[] | undefined> {
    if (!this.accessToken || !this.igUserId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const url = `${this.baseUrl}/me/conversations?user_id=${encodeURIComponent(
        igUserId,
      )}&fields=participants,messages.limit(${limit}){id,from,message,created_time,reply_to}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal,
      });
      if (!res.ok) return undefined;
      const json: any = await res.json().catch(() => ({}));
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
        }));
      if (!result.length || result.some((m) => !m.id || !participants.includes(m.fromId) || !Number.isFinite(m.createdAt.getTime()))) return undefined;
      return result.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Consulta leve de nome público para personalizar {primeiro_nome} no convite de Natal.
   */
  async fetchUserFirstName(igUserId: string): Promise<string | undefined> {
    if (!this.accessToken || !igUserId) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_500);
    try {
      const res = await fetch(`${this.baseUrl}/${encodeURIComponent(igUserId)}?fields=name`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal,
      });
      if (!res.ok) return undefined;
      const data: any = await res.json().catch(() => ({}));
      return typeof data?.name === 'string' ? data.name.trim() : undefined;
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
