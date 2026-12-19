import { createHash } from 'node:crypto';
import type { EngineRepository } from '../db/repository.ts';
import type { QueueDispatcher } from '../queues/bullmq-manager.ts';
import type { NormalizedEvent } from '../types.ts';

export const P0_DIRECT_SCOPE = 'spec08_p0';
export const P0_REVIEW_RETRY = 'p0_context_20261214';
export const P0_REVIEW_RETRY_REASONS = [
  'p0_intent_unproven','p0_acceptance_unproven','commercial_context_unproven','unverified_product_reply',
] as const;
export const P0_RECOVERY_WINDOW_MS = (24 * 60 - 2) * 60_000;

// Limit review to failure modes addressed by the patch. A reason alone never authorizes a send.
export const P0_SOURCE_REASONS = [
  'unverified_free_reply','unverified_product_reply','commercial_context_unproven',
  'creator_profile_unavailable','creator_profile_unavailable_exhausted',
  'explicit_one_box_manual','reel_ritual_cta_missing','reel_reference_unproven','reel_media_source_unavailable',
  'silent_acknowledgment','ai_non_actionable_handoff:human_paused',
  'ai_handoff:prazo_entrega','ai_handoff:duvida_geral','ai_handoff:human_paused','ai_handoff:objection_price_downsell_refused',
] as const;

export const P0_LEGACY_HOLDS = [
  'ai_handoff:prazo_entrega','ai_handoff:duvida_geral','ai_handoff:human_paused',
  'ai_handoff:objection_price_downsell_refused','explicit_one_box_manual',
] as readonly string[];

export function p0ReviewKey(igUserId: string, latestMid: string): string {
  const hash = createHash('sha256').update(`${igUserId}:${latestMid}:resume:scope=${P0_DIRECT_SCOPE}`).digest('hex');
  return `reviewed-direct:${hash.slice(0, 28)}`;
}

export async function queueCommercialRecovery(
  repo: EngineRepository, queue: QueueDispatcher, accountId: string, now = new Date(),
): Promise<number> {
  const candidates = await repo.listP0RecoveryCandidates?.(accountId, now, 10, true) ?? [];
  let queued = 0;
  for (const { igUserId, latestMid } of candidates) {
    const directReview = { action: 'resume', latestMid, scope: P0_DIRECT_SCOPE } as const;
    const event: NormalizedEvent = {
      eventKey: p0ReviewKey(igUserId, latestMid), eventType: 'dm_inbound', igAccountId: accountId,
      igUserId, textBody: '', isEcho: false, occurredAt: now, directReview,
      rawPayload: { reviewAction: 'resume', directReview },
    };
    const recorded = await repo.recordRawEventIfNew(event);
    if (recorded.inserted) {
      await queue.enqueueEvent(event);
      queued++;
    }
  }
  return queued;
}
