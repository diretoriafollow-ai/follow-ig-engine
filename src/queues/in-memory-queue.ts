import type { FunnelEngine } from '../services/funnel-engine.ts';
import type { EngineJob, NormalizedEvent, QueuePriority } from '../types.ts';
import { classifyEventPriority } from './priority-router.ts';

export interface QueueAuditEntry {
  jobId: string;
  priority: QueuePriority;
  igUserId: string;
  finishedAtMs: number;
  latencyMs: number;
}

/**
 * Fila de prioridade em memória para testes determinísticos de carga,
 * ultrapassagem de fila (P1 > P2 > P3 > P4) e recuperação pós-reinício.
 */
export class InMemoryPriorityQueue {
  private queues: Record<QueuePriority, EngineJob[]> = {
    P1_HOT_DM: [],
    P2_NEW_DM: [],
    P3_COMMENTS: [],
    P4_FOLLOWUP: [],
  };
  private completedIds = new Set<string>();
  private processingOrder: QueueAuditEntry[] = [];

  enqueue(event: NormalizedEvent): EngineJob {
    const priority = classifyEventPriority(event);
    const job: EngineJob = {
      jobId: event.eventKey,
      priority,
      event,
      enqueuedAtMs: Date.now(),
    };
    this.queues[priority].push(job);
    return job;
  }

  pendingCount(): number {
    return (
      this.queues.P1_HOT_DM.length +
      this.queues.P2_NEW_DM.length +
      this.queues.P3_COMMENTS.length +
      this.queues.P4_FOLLOWUP.length
    );
  }

  private dequeueNext(): EngineJob | null {
    const order: QueuePriority[] = ['P1_HOT_DM', 'P2_NEW_DM', 'P3_COMMENTS', 'P4_FOLLOWUP'];
    for (const p of order) {
      if (this.queues[p].length > 0) {
        return this.queues[p].shift()!;
      }
    }
    return null;
  }

  /**
   * Processa até maxJobs itens respeitando estritamente P1 > P2 > P3 > P4.
   * Suporta simular parada abrupta no meio da fila (stopAfter) e retomada após reinício.
   */
  async drain(
    engine: FunnelEngine,
    opts?: { stopAfter?: number; now?: Date },
  ): Promise<{ processed: number; order: QueueAuditEntry[] }> {
    let processed = 0;
    const limit = opts?.stopAfter ?? Number.POSITIVE_INFINITY;

    while (processed < limit) {
      const job = this.dequeueNext();
      if (!job) break;
      if (this.completedIds.has(job.jobId)) continue;

      await engine.processEvent(job.event, opts?.now ?? new Date());
      this.completedIds.add(job.jobId);
      const finishedAtMs = Date.now();
      this.processingOrder.push({
        jobId: job.jobId,
        priority: job.priority,
        igUserId: job.event.igUserId,
        finishedAtMs,
        latencyMs: finishedAtMs - job.enqueuedAtMs,
      });
      processed += 1;
    }

    return { processed, order: [...this.processingOrder] };
  }
}
