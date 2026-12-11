import { DM_WINDOW_HOURS, HUMAN_PAUSE_MINUTES } from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { NormalizedEvent } from '../types.ts';
import type { FunnelEngine } from './funnel-engine.ts';
import type { MetaClient } from './meta-client.ts';
import { checkCreatorRadar } from './creator-radar.ts';

/**
 * Retomada automática após expiração da pausa humana de 20 min.
 *
 * Regras de segurança:
 * - Nunca retoma opt-out, comprador confirmado, creator ativa, saúde, reclamação, B2B ou efeito incerto.
 * - Revalida o histórico oficial da Meta (quando disponível) antes de retomar para garantir
 *   que a equipe não respondeu nos últimos 20 min e que a última mensagem ainda é do lead.
 * - Roda dentro do mutex de conversa no Redis (mesmo consumidor, zero concorrência/duplicação).
 */
export class HumanPauseResumer {
  private config: AppConfig;
  private repo: EngineRepository;
  private meta: MetaClient;
  private engine: FunnelEngine;
  private withLock: <T>(igUserId: string, fn: () => Promise<T>) => Promise<T>;

  constructor(deps: {
    config: AppConfig;
    repo: EngineRepository;
    meta: MetaClient;
    engine: FunnelEngine;
    withLock?: <T>(igUserId: string, fn: () => Promise<T>) => Promise<T>;
  }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.meta = deps.meta;
    this.engine = deps.engine;
    this.withLock = deps.withLock ?? (async (_igUserId, fn) => fn());
  }

  async runOnce(
    now: Date = new Date(),
  ): Promise<{ checked: number; resumed: number; skipped: number }> {
    if (this.config.engineMode !== 'LIVE' || !this.repo.getExpiredHumanPausesToResume) {
      return { checked: 0, resumed: 0, skipped: 0 };
    }

    const candidates = await this.repo.getExpiredHumanPausesToResume(now, 10);
    let resumed = 0;
    let skipped = 0;

    for (const candidate of candidates) {
      await this.withLock(candidate.igUserId, async () => {
        const conv = await this.repo.getConversation(candidate.igUserId);
        if (
          !conv ||
          conv.optOut ||
          conv.isBuyer ||
          conv.isExistingCreator ||
          conv.holdReason ||
          ['STOPPED', 'BOUGHT', 'HUMAN_PAUSED'].includes(conv.stage) ||
          !conv.humanPausedUntil ||
          conv.humanPausedUntil.getTime() > now.getTime()
        ) {
          skipped += 1;
          return;
        }
        if (await checkCreatorRadar(this.repo, this.meta, conv, now, { skipProfile: true }) || conv.isExistingCreator) {
          skipped += 1;
          return;
        }

        // Busca a última mensagem recebida do lead (preferindo conferência oficial na Meta quando disponível)
        let latestMid: string | undefined;
        let latestText = '';
        let latestAt: Date | undefined;
        let latestReplyToMid: string | undefined;

        if (this.meta.fetchDirectHistory) {
          const history = await this.meta.fetchDirectHistory(conv.igUserId, 8);
          if (!history || history.length === 0) {
            skipped += 1;
            return;
          }
          const latest = history[0];
          // Se a última mensagem real na Meta for da própria Follow, equipe já respondeu!
          if (latest.fromId !== conv.igUserId) {
            conv.humanPausedUntil = undefined;
            conv.lastOutboundAt = latest.createdAt;
            await this.repo.upsertConversation(conv);
            skipped += 1;
            return;
          }
          const lastOwn = history.find((m) => m.fromId === this.config.igUserId);
          if (
            lastOwn &&
            now.getTime() - Math.max(lastOwn.createdAt.getTime(), latest.createdAt.getTime()) <
              HUMAN_PAUSE_MINUTES * 60_000
          ) {
            conv.humanPausedUntil = new Date(
              Math.max(lastOwn.createdAt.getTime(), latest.createdAt.getTime()) +
                HUMAN_PAUSE_MINUTES * 60_000,
            );
            await this.repo.upsertConversation(conv);
            skipped += 1;
            return;
          }
          latestMid = latest.id;
          latestText = latest.text;
          latestAt = latest.createdAt;
          latestReplyToMid = latest.replyToMid;
        } else {
          const ledger = await this.repo.getRecentLedger(conv.igUserId, 10);
          const lastMsg = ledger.filter((m) => m.direction !== 'OUTBOUND_PUBLIC_REPLY').at(-1);
          if (!lastMsg || lastMsg.direction !== 'INBOUND') {
            conv.humanPausedUntil = undefined;
            await this.repo.upsertConversation(conv);
            skipped += 1;
            return;
          }
          latestMid = lastMsg.metaMid;
          latestText = lastMsg.bodyText;
          latestAt = lastMsg.occurredAt;
        }

        if (!latestMid || !latestAt || !latestText.trim()) {
          conv.humanPausedUntil = undefined;
          conv.metadata = { ...conv.metadata, pauseResumeCheckedMid: latestMid || 'empty' };
          await this.repo.upsertConversation(conv);
          skipped += 1;
          return;
        }

        if (conv.metadata.pauseResumeCheckedMid === latestMid) {
          conv.humanPausedUntil = undefined;
          await this.repo.upsertConversation(conv);
          skipped += 1;
          return;
        }

        if (now.getTime() - latestAt.getTime() > DM_WINDOW_HOURS * 60 * 60_000) {
          conv.humanPausedUntil = undefined;
          conv.metadata = { ...conv.metadata, pauseResumeCheckedMid: latestMid };
          await this.repo.upsertConversation(conv);
          skipped += 1;
          return;
        }

        // Limpa a pausa expirada e marca o MID como já avaliado para evitar loop
        conv.humanPausedUntil = undefined;
        conv.metadata = { ...conv.metadata, pauseResumeCheckedMid: latestMid };
        await this.repo.upsertConversation(conv);

        const resumedEvent: NormalizedEvent = {
          eventKey: `pause-resume:${latestMid}`,
          eventType: 'dm_inbound',
          igAccountId: this.config.igUserId,
          igUserId: conv.igUserId,
          metaMid: latestMid,
          replyToMid: latestReplyToMid,
          textBody: latestText,
          isEcho: false,
          occurredAt: latestAt,
          rawPayload: { source: 'human_pause_resumer', resumedAt: now.toISOString() },
        };

        await this.repo.recordRawEventIfNew(resumedEvent);
        const outcome = await this.engine.processEvent(resumedEvent, now);
        await this.repo.markRawEventStatus(
          resumedEvent.eventKey,
          outcome.status === 'IGNORED' ? 'IGNORED' : 'PROCESSED',
          {
            outcomeStatus: outcome.status,
            outcomeReason: outcome.reason || 'pause_resumed',
            outcomeAction: outcome.action,
          },
        );
        if (outcome.status === 'PROCESSED') {
          resumed += 1;
        } else {
          skipped += 1;
        }
      });
    }

    return { checked: candidates.length, resumed, skipped };
  }
}
