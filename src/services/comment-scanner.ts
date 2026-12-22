import { COMMENT_WINDOW_DAYS } from '../config/knowledge-base.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { QueueDispatcher } from '../queues/bullmq-manager.ts';
import type { NormalizedEvent } from '../types.ts';
import type { MetaClient } from './meta-client.ts';

const INTEREST_COMMENT_REGEX =
  /\b(quero|eu quero|valor|preco|preço|quanto|onde|comprar|compro|participar|participo|amei|interesse|interessad[oa]|testar|funciona|manda|envia|ritual|natal|copo|garrafa|garrafinha|brinde|link|como|preciso|desejo|informac|informaç|detalhes|parceria|creator|colageno|colágeno)\b/i;

const ONLY_MENTIONS_OR_EMOJI_REGEX = /^(\s*@[a-z0-9._]+\s*|[\s!?.🧡✨❤️😍👏🥰👍🙏🔥🥳💕💖🎉]+)+$/i;

export interface ScanMediaResult {
  mediaId: string;
  dryRun: boolean;
  totalFetched: number;
  eligibleCount: number;
  enqueuedCount: number;
  skippedReasons: Record<string, number>;
}

/**
 * Ação 2 — Caça-Comentários inteligente (janela oficial de 7 dias da Meta).
 * Varre comentários de um vídeo/post próprio da Follow, filtra apenas comentários
 * com sinal real de interesse (sem spam, sem já-compradores, sem duplicação) e
 * enfileira com segurança na fila P3_COMMENTS (rate limit 500/h).
 */
export class MediaCommentScanner {
  private repo: EngineRepository;
  private meta: MetaClient;
  private queue: QueueDispatcher;
  private igAccountId: string;

  constructor(deps: {
    repo: EngineRepository;
    meta: MetaClient;
    queue: QueueDispatcher;
    igAccountId: string;
  }) {
    this.repo = deps.repo;
    this.meta = deps.meta;
    this.queue = deps.queue;
    this.igAccountId = deps.igAccountId;
  }

  async scanMedia(params: {
    mediaId: string;
    dryRun?: boolean;
    maxEnqueue?: number;
    now?: Date;
  }): Promise<ScanMediaResult> {
    const dryRun = params.dryRun ?? true;
    const maxEnqueue = Math.min(Math.max(params.maxEnqueue ?? 50, 1), 200);
    const now = params.now ?? new Date();
    const skippedReasons: Record<string, number> = {};
    const bump = (reason: string) => {
      skippedReasons[reason] = (skippedReasons[reason] || 0) + 1;
    };

    if (!this.meta.fetchMediaComments) {
      return {
        mediaId: params.mediaId,
        dryRun,
        totalFetched: 0,
        eligibleCount: 0,
        enqueuedCount: 0,
        skippedReasons: { meta_reader_unavailable: 1 },
      };
    }

    const comments = await this.meta.fetchMediaComments(params.mediaId, 150);
    let eligibleCount = 0;
    let enqueuedCount = 0;
    const seenUsers = new Set<string>();

    for (const c of comments) {
      if (c.fromId === this.igAccountId) {
        bump('own_account');
        continue;
      }
      if (seenUsers.has(c.fromId)) {
        bump('duplicate_user_in_post');
        continue;
      }

      const occurredAt = c.timestamp ? new Date(c.timestamp) : now;
      const ageMs = now.getTime() - occurredAt.getTime();
      if (ageMs > COMMENT_WINDOW_DAYS * 24 * 60 * 60_000) {
        bump('older_than_7d');
        continue;
      }

      if (!c.text || ONLY_MENTIONS_OR_EMOJI_REGEX.test(c.text) || !INTEREST_COMMENT_REGEX.test(c.text)) {
        bump('no_interest_signal');
        continue;
      }

      const isBuyer = await this.repo.isConfirmedBuyer(c.fromId);
      if (isBuyer) {
        bump('confirmed_buyer');
        continue;
      }

      const conv = await this.repo.getConversation(c.fromId);
      if (conv && (conv.optOut || conv.stage !== 'NEW' || conv.holdReason)) {
        bump('already_in_funnel_or_protected');
        continue;
      }

      seenUsers.add(c.fromId);
      eligibleCount += 1;

      if (!dryRun && enqueuedCount < maxEnqueue) {
        const event: NormalizedEvent = {
          eventKey: `comment:${c.id}`,
          eventType: 'comment',
          igAccountId: this.igAccountId,
          igUserId: c.fromId,
          username: c.username,
          commentId: c.id,
          mediaId: params.mediaId,
          textBody: c.text,
          isEcho: false,
          isProactiveCommentScan: true,
          occurredAt,
          rawPayload: { source: 'media_comment_scanner', mediaId: params.mediaId },
        };
        const inserted = await this.repo.recordRawEventIfNew(event);
        if (!inserted.inserted) {
          bump('already_recorded');
          continue;
        }
        await this.queue.enqueueEvent(event);
        enqueuedCount += 1;
      }
    }

    return {
      mediaId: params.mediaId,
      dryRun,
      totalFetched: comments.length,
      eligibleCount,
      enqueuedCount,
      skippedReasons,
    };
  }
}
