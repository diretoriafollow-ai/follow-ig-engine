import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import type { MetaClient } from '../src/services/meta-client.ts';

class StubMeta implements MetaClient {
  sent: Array<{ recipientId: string; text: string }> = [];
  async sendDirectMessage(recipientId: string, text: string) {
    this.sent.push({ recipientId, text });
    return { ok: true, messageId: `fu_${this.sent.length}` };
  }
  async sendPrivateReplyToComment() {
    return { ok: true, messageId: 'pr' };
  }
  async sendPublicCommentReply() {
    return { ok: true, messageId: 'pub' };
  }
}

test('FollowupRunner envia 1x para elegível dentro da janela 24h e cancela comprador/expirado', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new StubMeta();
  const runner = new FollowupRunner({config,repo,meta,refreshBuyer:async()=>false});

  const base = new Date('2026-12-02T12:00:00Z');
  const t20 = new Date(base.getTime() + 20 * 60_000);

  // Lead 1: elegível (LINK_SENT há 15 min, janela 24h aberta)
  await repo.upsertConversation({
    igUserId: 'fu_ok',
    stage: 'LINK_SENT',
    activeCampaign: 'RITUAL28',
    lastInboundAt: base,
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: { confirmedCheckoutMid: 'm_checkout_ok' },
    createdAt: base,
    updatedAt: base,
  });
  await repo.appendLedgerMessage({
    igUserId: 'fu_ok', direction: 'OUTBOUND_BOT', metaMid: 'm_checkout_ok', stepName: 'LINK',
    campaignCode: 'RITUAL28', bodyText: 'Checkout', occurredAt: new Date(base.getTime() + 1_000),
  });
  await repo.scheduleFollowup({
    igUserId: 'fu_ok',
    stage: 'CHECKOUT',
    inboundAt:base,campaignCode:'RITUAL28',anchorMid:'m_checkout_ok',
    scheduledFor: new Date(base.getTime() + 15 * 60_000),
    status: 'PENDING',
  });

  // Lead 2: pagou na Yampi -> DEVE cancelar
  await repo.upsertConversation({
    igUserId: 'fu_paid',
    stage: 'LINK_SENT',
    activeCampaign: 'RITUAL28',
    lastInboundAt: base,
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: base,
    updatedAt: base,
  });
  await repo.upsertBuyer({
    yampiOrderId: 'ord_paid_1',
    igUserId: 'fu_paid',
    identityHash: 'h_paid_1',
    paidAt: base,
    boxesCount: 4,
  });
  await repo.scheduleFollowup({
    igUserId: 'fu_paid',
    stage: 'CHECKOUT',
    scheduledFor: new Date(base.getTime() + 15 * 60_000),
    status: 'PENDING',
  });

  // Lead 3: janela 24h vencida -> DEVE cancelar
  await repo.upsertConversation({
    igUserId: 'fu_old',
    stage: 'OFFER_SENT',
    activeCampaign: 'RITUAL28',
    lastInboundAt: new Date(base.getTime() - 25 * 60 * 60_000),
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: base,
    updatedAt: base,
  });
  await repo.scheduleFollowup({
    igUserId: 'fu_old',
    stage: 'OFFER',
    scheduledFor: new Date(base.getTime() + 15 * 60_000),
    status: 'PENDING',
  });

  const res = await runner.runOnce(t20);
  assert.equal(res.checked, 3);
  assert.equal(res.sent, 1);
  assert.equal(res.cancelled, 2);
  assert.equal(meta.sent.length, 1);
  assert.equal(meta.sent[0].recipientId, 'fu_ok');

  // Segunda passagem -> zero duplicação
  const res2 = await runner.runOnce(t20);
  assert.equal(res2.checked, 0);
  assert.equal(meta.sent.length, 1);
});
