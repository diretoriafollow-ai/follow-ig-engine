import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { InMemoryPriorityQueue } from '../src/queues/in-memory-queue.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class FastMockMeta implements MetaClient {
  sentKeys = new Set<string>();
  dmCount = 0;
  privateReplyCount = 0;
  publicReplyCount = 0;

  async sendDirectMessage(recipientId: string, _text: string) {
    this.dmCount += 1;
    const id = `dm_${this.dmCount}_${recipientId}`;
    this.sentKeys.add(id);
    return { ok: true, messageId: id };
  }
  async sendPrivateReplyToComment(commentId: string, _text: string) {
    this.privateReplyCount += 1;
    const id = `pr_${this.privateReplyCount}_${commentId}`;
    this.sentKeys.add(id);
    return { ok: true, messageId: id };
  }
  async sendPublicCommentReply(commentId: string, _text: string) {
    this.publicReplyCount += 1;
    const id = `pub_${this.publicReplyCount}_${commentId}`;
    this.sentKeys.add(id);
    return { ok: true, messageId: id };
  }
}

const noopAi: AiBrain = {
  async decide() {
    return {
      action: 'REPLY_ONLY',
      replyText: 'Resposta teste',
      reason: 'stress',
      intentTag: 'stress',
      estimatedCostBrl: 0,
      provider: 'gemini',
    };
  },
};

test('Teste de pico: 15 leads quentes (P1) furam fila de 150 comentários NATAL (P3) sem atraso', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new FastMockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: noopAi });
  const queue = new InMemoryPriorityQueue();
  const now = new Date('2026-12-02T16:00:00Z');

  // Prepara 15 leads que já receberam o convite e estão em WAIT_INTEREST
  for (let i = 1; i <= 15; i++) {
    await repo.upsertConversation({
      igUserId: `hot_lead_${i}`,
      stage: 'WAIT_INTEREST',
      activeCampaign: 'NATAL2026',
      isBuyer: false,
      isExistingCreator: false,
      optOut: false,
      reentryCampaigns: ['NATAL2026'],
      metadata: {},
      createdAt: now,
      updatedAt: now,
    });
    await repo.appendLedgerMessage({
      igUserId:`hot_lead_${i}`,direction:'OUTBOUND_BOT',metaMid:`accepted_invite_${i}`,stepName:'INVITE',
      campaignCode:'NATAL2026',bodyText:'Posso te passar a condição do Ritual?',occurredAt:new Date(now.getTime()-1_000),
    });
  }

  // Rajada de 150 comentários NATAL chega PRIMEIRO (fila P3)
  for (let i = 1; i <= 150; i++) {
    const ev: NormalizedEvent = {
      eventKey: `comment:cmt_burst_${i}`,
      eventType: 'comment',
      igAccountId: 'ig_follow',
      igUserId: `commenter_${i}`,
      commentId: `cmt_burst_${i}`,
      textBody: 'NATAL',
      isEcho: false,
      occurredAt: now,
      rawPayload: {},
    };
    await repo.recordRawEventIfNew(ev);
    queue.enqueue(ev);
  }

  // Logo depois, 15 leads quentes dizem "Sim" no Direct (fila P1)
  for (let i = 1; i <= 15; i++) {
    const ev: NormalizedEvent = {
      eventKey: `dm_inbound:mid_hot_${i}`,
      eventType: 'dm_inbound',
      igAccountId: 'ig_follow',
      igUserId: `hot_lead_${i}`,
      metaMid: `mid_hot_${i}`,
      textBody: 'Sim!',
      isEcho: false,
      occurredAt: now,
      rawPayload: {},
    };
    await repo.recordRawEventIfNew(ev);
    queue.enqueue(ev);
  }

  const { processed, order } = await queue.drain(engine, { now });
  assert.equal(processed, 165);

  // PROVA: Os primeiros 15 jobs processados são 100% da fila P1_HOT_DM!
  const first15 = order.slice(0, 15);
  assert.ok(first15.every((item) => item.priority === 'P1_HOT_DM'));
  assert.equal(meta.dmCount, 15);
  assert.equal(meta.privateReplyCount, 150);
  assert.equal(meta.publicReplyCount, 150);
});

test('Teste de reinício abrupto: para após 40/150 eventos, reinicia motor e conclui 150 com ZERO duplicações', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new FastMockMeta();
  const queue = new InMemoryPriorityQueue();
  const now = new Date('2026-12-02T16:00:00Z');

  for (let i = 1; i <= 150; i++) {
    const ev: NormalizedEvent = {
      eventKey: `comment:cmt_rec_${i}`,
      eventType: 'comment',
      igAccountId: 'ig_follow',
      igUserId: `rec_user_${i}`,
      commentId: `cmt_rec_${i}`,
      textBody: 'RITUAL',
      isEcho: false,
      occurredAt: now,
      rawPayload: {},
    };
    await repo.recordRawEventIfNew(ev);
    queue.enqueue(ev);
  }

  // Instância 1 processa 40 e "cai" (simula restart do container no Railway)
  const engineBeforeCrash = new FunnelEngine({ config, repo, meta, ai: noopAi });
  const part1 = await queue.drain(engineBeforeCrash, { stopAfter: 40, now });
  assert.equal(part1.processed, 40);
  assert.equal(queue.pendingCount(), 110);

  // Simula até reentrega duplicada dos 10 primeiros eventos pela Meta após o restart
  for (let i = 1; i <= 10; i++) {
    queue.enqueue({
      eventKey: `comment:cmt_rec_${i}`,
      eventType: 'comment',
      igAccountId: 'ig_follow',
      igUserId: `rec_user_${i}`,
      commentId: `cmt_rec_${i}`,
      textBody: 'RITUAL',
      isEcho: false,
      occurredAt: now,
      rawPayload: {},
    });
  }

  // Instância 2 sobe conectada ao mesmo banco e fila e drena o resto
  const engineAfterRestart = new FunnelEngine({ config, repo, meta, ai: noopAi });
  const part2 = await queue.drain(engineAfterRestart, { now });

  assert.equal(part1.processed + part2.processed, 150);
  assert.equal(meta.privateReplyCount, 150); // EXATAMENTE 150, ZERO duplicados!
  assert.equal(meta.publicReplyCount, 150);
});
