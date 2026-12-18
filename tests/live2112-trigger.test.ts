import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class Live2112MockMeta implements MetaClient {
  dms: Array<{ target: string; text: string }> = [];
  privateReplies: Array<{ commentId: string; text: string }> = [];
  publicReplies: Array<{ commentId: string; text: string }> = [];

  async sendDirectMessage(target: string, text: string) {
    this.dms.push({ target, text });
    return { ok: true, messageId: `dm_${this.dms.length}` };
  }
  async sendPrivateReplyToComment(commentId: string, text: string) {
    this.privateReplies.push({ commentId, text });
    return { ok: true, messageId: `pr_${this.privateReplies.length}` };
  }
  async sendPublicCommentReply(commentId: string, text: string) {
    this.publicReplies.push({ commentId, text });
    return { ok: true, messageId: `pub_${this.publicReplies.length}` };
  }
  async fetchUserFirstName() {
    return 'Camila';
  }
}

const noopAi: AiBrain = {
  async decide() {
    return { action: 'NO_REPLY', reason: 'noop', intentTag: 'noop', estimatedCostBrl: 0, provider: 'gemini' };
  },
};

test('Gatilho LIVE (21/12): comentário LIVE envia Direct VIP sem preços + ACK público, mantém idempotência e preserva stage existente', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new Live2112MockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: noopAi });
  const now = new Date('2026-12-18T14:00:00Z');

  // 1. Novo lead comenta LIVE no carrossel
  const ev1: NormalizedEvent = {
    eventKey: 'comment:c_live_1',
    eventType: 'comment',
    igAccountId: 'ig_follow',
    igUserId: 'user_live_1',
    commentId: 'c_live_1',
    mediaId: 'm_carrossel',
    textBody: 'LIVE! Acho que a Mayara vai estar 🧡',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  };
  const r1 = await engine.processEvent(ev1, now);
  assert.equal(r1.status, 'PROCESSED');
  assert.equal(meta.privateReplies.length, 1);
  assert.equal(meta.publicReplies.length, 1);
  assert.match(meta.privateReplies[0].text, /lista VIP da Live Oficial de segunda-feira, 21\/12, às 20h/);
  assert.doesNotMatch(meta.privateReplies[0].text, /R\$|249|269|229|276|—/);
  assert.match(meta.publicReplies[0].text, /lista VIP da Live/);

  const conv1 = await repo.getConversation('user_live_1');
  assert.ok(conv1?.reentryCampaigns.includes('LIVE2112'));
  assert.equal(typeof conv1?.metadata.live2112VipAt, 'string');

  // 2. Segundo comentário LIVE da mesma pessoa é ignorado (idempotência 1x)
  const r2 = await engine.processEvent({ ...ev1, eventKey: 'comment:c_live_2', commentId: 'c_live_2' }, now);
  assert.equal(r2.status, 'IGNORED');
  assert.equal(r2.reason, 'already_invited_this_campaign');
  assert.equal(meta.privateReplies.length, 1);

  // 3. Lead já em OFFER_SENT comenta LIVE: recebe convite VIP sem perder o stage OFFER_SENT
  await repo.upsertConversation({
    igUserId: 'user_offer_1',
    stage: 'OFFER_SENT',
    activeCampaign: 'RITUAL28',
    entrySource: 'comment_ritual',
    reentryCampaigns: [],
    optOut: false,
    metadata: {},
    createdAt: now,
    updatedAt: now,
  });

  const r3 = await engine.processEvent({
    ...ev1,
    eventKey: 'comment:c_live_3',
    igUserId: 'user_offer_1',
    commentId: 'c_live_3',
    textBody: 'LIVE',
  }, now);
  assert.equal(r3.status, 'PROCESSED');
  const convOffer = await repo.getConversation('user_offer_1');
  assert.equal(convOffer?.stage, 'OFFER_SENT');
  assert.ok(convOffer?.reentryCampaigns.includes('LIVE2112'));

  // 4. DM "LIVE" direta envia confirmação VIP
  const r4 = await engine.processEvent({
    eventKey: 'dm:live_dm_1',
    eventType: 'dm_inbound',
    igAccountId: 'ig_follow',
    igUserId: 'user_dm_live',
    metaMid: 'm_live_dm_1',
    textBody: 'Quero a LIVE!',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  }, now);
  assert.equal(r4.status, 'PROCESSED');
  assert.equal(meta.dms.length, 1);
  assert.match(meta.dms[0].text, /21\/12, às 20h/);

  // 5. Após 22/12 23h59 BRT (2026-12-23T03:00:00Z), gatilho LIVE não dispara mais
  const afterEnd = new Date('2026-12-23T03:05:00Z');
  const r5 = await engine.processEvent({
    ...ev1,
    eventKey: 'comment:c_live_expired',
    igUserId: 'user_live_expired',
    commentId: 'c_live_expired',
    textBody: 'LIVE',
    occurredAt: afterEnd,
  }, afterEnd);
  assert.equal(r5.status, 'IGNORED');
  assert.equal(meta.privateReplies.length, 2);
});
