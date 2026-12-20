import { liveRequest } from '../services/live2112.ts';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { FunnelEngine } from '../services/funnel-engine.ts';
import { isLive1212OfferTrigger } from '../services/live1212.ts';
import type { EngineJob, NormalizedEvent, QueuePriority } from '../types.ts';
import { classifyEventPriority } from './priority-router.ts';

export interface QueueDispatcher {
  enqueueEvent(event: NormalizedEvent): Promise<{ queue: QueuePriority; jobId: string }>;
  getQueueCounts(): Promise<Record<QueuePriority, { waiting: number; active: number; failed: number }>>;
  withConversationLock?<T>(igUserId: string, fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const QUEUE_NAMES: Record<QueuePriority, string> = {
  P1_HOT_DM: 'follow-ig-p1-hot-dm',
  P2_NEW_DM: 'follow-ig-p2-new-dm',
  P3_COMMENTS: 'follow-ig-p3-comments',
  P4_FOLLOWUP: 'follow-ig-p4-followup',
};

// A fast reply never wrote a debounce marker. A prior marker must not suppress it.
export function debounceInbound(event: NormalizedEvent, priority: QueuePriority, delay: number) {
    const isFastTrackReply = liveRequest(event.textBody) || isLive1212OfferTrigger(event.textBody) ||
      /^(?:ritual|natal|copo|sim+|s|ok+|claro|pode|quero|manda|envia|passa|certo|perfeito|show|beleza|blz|combinado|diga|tenho|ficou|faz|link|comprei|paguei|👍|👌|✅)\b/i.test(
        event.textBody.trim(),
      ) || /\b(?:link|condi[çc][ãa]o|proposta|valor|pre[çc]o|puxado|caro|duas caixas|2 caixas|op[çc][ãa]o menor)\b/i.test(event.textBody);

    return priority === 'P1_HOT_DM' &&
      event.eventType === 'dm_inbound' &&
      !event.isEcho &&
      !event.directReview &&
      !isFastTrackReply &&
      delay > 0;
}

export class BullMqManager implements QueueDispatcher {
  private connection: Redis;
  private queues: Record<QueuePriority, Queue<EngineJob>>;
  private workers: Worker<EngineJob>[] = [];
  private config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
    this.connection = new Redis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });

    const defaultJobOptions = {
      attempts: 4,
      backoff: { type: 'exponential' as const, delay: 5000 },
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    };

    this.queues = {
      P1_HOT_DM: new Queue(QUEUE_NAMES.P1_HOT_DM, {
        connection: this.connection,
        defaultJobOptions,
      }),
      P2_NEW_DM: new Queue(QUEUE_NAMES.P2_NEW_DM, {
        connection: this.connection,
        defaultJobOptions,
      }),
      P3_COMMENTS: new Queue(QUEUE_NAMES.P3_COMMENTS, {
        connection: this.connection,
        defaultJobOptions,
      }),
      P4_FOLLOWUP: new Queue(QUEUE_NAMES.P4_FOLLOWUP, {
        connection: this.connection,
        defaultJobOptions,
      }),
    };
  }

  async enqueueEvent(event: NormalizedEvent): Promise<{ queue: QueuePriority; jobId: string }> {
    const priority = classifyEventPriority(event);
    const jobId = event.eventKey.replace(/:/g, '_');
    const payload: EngineJob = {
      jobId,
      priority,
      event,
      enqueuedAtMs: Date.now(),
    };
    const shouldDebounce = debounceInbound(event, priority, this.config.dmDebounceMs);
    if (shouldDebounce) {
      await this.connection.set(
        `follow:ig:latest_dm:${event.igUserId}`,
        event.eventKey,
        'PX',
        Math.max(30_000, this.config.dmDebounceMs * 4),
      );
      await this.queues[priority].add(event.eventType, payload, {
        jobId,
        delay: this.config.dmDebounceMs,
      });
    } else {
      await this.queues[priority].add(event.eventType, payload, { jobId });
    }
    return { queue: priority, jobId };
  }

  /**
   * Garante ordem estrita dentro de cada conversa (mutex no Redis por igUserId),
   * permitindo paralelismo entre conversas diferentes sem jamais atropelar mensagens.
   */
  async withConversationLock<T>(igUserId: string, fn: () => Promise<T>): Promise<T> {
    const lockKey = `follow:ig:lock:${igUserId}`;
    const token = `${process.pid}-${Date.now()}-${Math.random()}`;
    const maxWaitMs = 20_000;
    const start = Date.now();

    while (Date.now() - start < maxWaitMs) {
      const acquired = await this.connection.set(lockKey, token, 'PX', 45_000, 'NX');
      if (acquired === 'OK') {
        try {
          return await fn();
        } finally {
          const current = await this.connection.get(lockKey);
          if (current === token) {
            await this.connection.del(lockKey);
          }
        }
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`conversation_lock_timeout:${igUserId}`);
  }

  startWorkers(engine: FunnelEngine, repo: EngineRepository): void {
    const handleJob = async (job: {
      data: EngineJob;
      attemptsMade?: number;
      opts?: { attempts?: number };
    }) => {
      const event: NormalizedEvent = {
        ...job.data.event,
        occurredAt: new Date(job.data.event.occurredAt),
      };
      await this.withConversationLock(event.igUserId, async () => {
        try {
          // Debounce de rajada: se já chegou uma DM mais nova do mesmo lead na janela de espera,
          // grava esta mensagem no ledger como COALESCED_INBOUND e deixa o último job responder o bloco inteiro.
          let coalesced = false;
          if (debounceInbound(event, job.data.priority, this.config.dmDebounceMs)) {
            const latestKey = await this.connection.get(`follow:ig:latest_dm:${event.igUserId}`);
            coalesced = !!latestKey && latestKey !== event.eventKey;
          }

          const outcome = coalesced ? (await engine.recordCoalescedInbound(event) ?? {
            status: 'PROCESSED' as const, reason: 'coalesced_into_newer_dm', action: 'COALESCED',
          }) : await engine.processEvent(event);
          if (outcome.retryable) {
            const maxAttempts = job.opts?.attempts ?? 4;
            const currentAttempt = (job.attemptsMade ?? 0) + 1;
            if (currentAttempt < maxAttempts) {
              throw new Error(outcome.reason || 'retryable_engine_error');
            }
            const exhaustedReason = outcome.reason
              ? `${outcome.reason}_exhausted`
              : 'retryable_error_exhausted';
            await repo.markRawEventStatus(event.eventKey, 'FAILED', {
              reviewOutcome: event.directReview ? exhaustedReason : undefined,
              outcomeStatus: 'FAILED',
              outcomeReason: exhaustedReason,
              outcomeAction: outcome.action,
            });
            console.error(
              `[worker] tentativas esgotadas (${currentAttempt}/${maxAttempts}) para ${event.eventKey}: ${exhaustedReason}`,
            );
            return;
          }

          await repo.markRawEventStatus(event.eventKey, outcome.status === 'IGNORED' ? 'IGNORED' : 'PROCESSED', {
            reviewOutcome: event.directReview ? (outcome.action ?? outcome.reason ?? outcome.status) : undefined,
            reviewMetaAccepted: event.directReview?.action === 'resume' && event.directReview.scope === 'spec08_p0'
              ? Boolean(outcome.status === 'PROCESSED' && outcome.metaMessageId) : undefined,
            outcomeStatus: outcome.status,
            outcomeReason: outcome.reason,
            outcomeAction: outcome.action,
          });
          if (event.eventType === 'reel_share' && outcome.reason?.startsWith('reel_')) {
            console.info('Reel Direct', outcome.reason);
          }
        } catch (err: any) {
          await repo.markRawEventStatus(event.eventKey, 'FAILED', {
            outcomeStatus: 'FAILED',
            outcomeReason: String(err?.message || 'worker_exception').slice(0, 120),
          });
          throw err;
        }
      });
    };

    // P1: Direct quente — alta concorrência, zero atraso por comentários
    this.workers.push(
      new Worker<EngineJob>(QUEUE_NAMES.P1_HOT_DM, handleJob, {
        connection: this.connection.duplicate(),
        concurrency: this.config.metaDmConcurrency,
      }),
    );

    // P2: Reels compartilhados / Stories no DM
    this.workers.push(
      new Worker<EngineJob>(QUEUE_NAMES.P2_NEW_DM, handleJob, {
        connection: this.connection.duplicate(),
        concurrency: Math.max(4, Math.floor(this.config.metaDmConcurrency / 2)),
      }),
    );

    // P3: Comentários — rate limit exato abaixo do teto de 750/h da Meta (padrão 500/h)
    this.workers.push(
      new Worker<EngineJob>(QUEUE_NAMES.P3_COMMENTS, handleJob, {
        connection: this.connection.duplicate(),
        concurrency: 3,
        limiter: {
          max: this.config.metaCommentPrivateReplyMaxPerHour,
          duration: 3_600_000,
        },
      }),
    );

    // P4: Follow-ups de baixa prioridade
    this.workers.push(
      new Worker<EngineJob>(QUEUE_NAMES.P4_FOLLOWUP, handleJob, {
        connection: this.connection.duplicate(),
        concurrency: 2,
      }),
    );

    for (const w of this.workers) {
      w.on('failed', (job, err) => {
        console.error(`[worker:${w.name}] job ${job?.id} falhou:`, err.message);
      });
    }
  }

  async getQueueCounts() {
    const out = {} as Record<
      QueuePriority,
      { waiting: number; active: number; failed: number }
    >;
    for (const key of Object.keys(this.queues) as QueuePriority[]) {
      const counts = await this.queues[key].getJobCounts('waiting', 'active', 'failed');
      out[key] = {
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        failed: counts.failed ?? 0,
      };
    }
    return out;
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.close()));
    await Promise.all(Object.values(this.queues).map((q) => q.close()));
    await this.connection.quit();
  }
}
