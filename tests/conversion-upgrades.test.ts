import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { MediaCommentScanner } from '../src/services/comment-scanner.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { type MetaClient, parseMetaWebhookPayload } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class TestMeta implements MetaClient {
  sent: Array<{ channel: string; target: string; text: string }> = [];
  comments: Array<{ id: string; text: string; timestamp: string; fromId: string; username?: string }> = [];

  async sendDirectMessage(target: string, text: string) {
    this.sent.push({ channel: 'DM', target, text });
    return { ok: true, messageId: `m_${this.sent.length}` };
  }
  async sendPrivateReplyToComment(target: string, text: string) {
    this.sent.push({ channel: 'COMMENT_PRIVATE_REPLY', target, text });
    return { ok: true, messageId: `pr_${this.sent.length}` };
  }
  async sendPublicCommentReply(target: string, text: string) {
    this.sent.push({ channel: 'COMMENT_PUBLIC_REPLY', target, text });
    return { ok: true, messageId: `pub_${this.sent.length}` };
  }
  async fetchMediaComments() {
    return this.comments;
  }
}

const dummyAi: AiBrain = {
  async decide() {
    throw new Error('AI não deveria ser chamada neste teste determinístico');
  },
};

test('Story mention fica para revisão sem resposta automática, enquanto áudio pede texto', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new TestMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: dummyAi });
  const now = new Date('2026-12-03T15:00:00Z');

  // 1. Parser identifica story_mention
  const parsed = parseMetaWebhookPayload({
    entry: [
      {
        id: 'ig_follow',
        messaging: [
          {
            sender: { id: 'creator_1' },
            recipient: { id: 'ig_follow' },
            timestamp: now.getTime(),
            message: {
              mid: 'mid_mention_1',
              attachments: [{ type: 'story_mention', payload: { url: 'https://x' } }],
            },
          },
          {
            sender: { id: 'lead_audio' },
            recipient: { id: 'ig_follow' },
            timestamp: now.getTime(),
            message: {
              mid: 'mid_audio_1',
              attachments: [{ type: 'audio', payload: { url: 'https://a' } }],
            },
          },
        ],
      },
    ],
  });

  assert.equal(parsed[0].eventType, 'story_mention');
  assert.equal(parsed[1].isAudioOnly, true);

  // 2. A menção não gera envio que limpe a indicação de não lida, mesmo com reentrega.
  const rMention = await engine.processEvent(parsed[0], now);
  assert.equal(rMention.reason, 'story_mention_for_manual_review');
  await engine.processEvent(parsed[0], now);
  assert.equal(meta.sent.length, 0);
  assert.equal((await repo.getConversation('creator_1'))?.stage, 'NEW');

  // 3. Áudio sem texto -> pede texto educadamente
  const rAudio = await engine.processEvent(parsed[1], now);
  assert.equal(rAudio.status, 'PROCESSED');
  assert.match(meta.sent[0].text, /não consigo ouvir áudio/);
});

test('Gatilho NATAL em Story aguarda aceite e só acompanha a oferta confirmada', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new TestMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: dummyAi });
  const runner = new FollowupRunner({ config, repo, meta });
  const t0 = new Date('2026-12-03T12:00:00Z');

  // 1. Story reply com "NATAL"
  const evCopo: NormalizedEvent = {
    eventKey: 'sr:1',
    eventType: 'story_reply',
    igAccountId: 'ig_follow',
    igUserId: 'lead_copo',
    metaMid: 'm_copo',
    textBody: 'NATAL',
    isEcho: false,
    occurredAt: t0,
    rawPayload: {},
  };
  const r1 = await engine.processEvent(evCopo, t0);
  assert.equal(r1.status, 'PROCESSED');
  assert.match(meta.sent[0].text, /Seleção de Natal/);

  // 2. Após 4h05 sem resposta, envia o primeiro toque do convite.
  const t4h = new Date(t0.getTime() + 245 * 60_000);
  const f1 = await runner.runOnce(t4h);
  assert.equal(f1.sent, 1);
  assert.equal(meta.sent.length, 2);

  // 3. Lead responde "Sim" -> Oferta + agenda follow-up 3h (Ação 1, mesmo sem dm_read!)
  await engine.processEvent(
    { ...evCopo, eventKey: 'dm:2', eventType: 'dm_inbound', metaMid: 'm_sim', textBody: 'Sim sim 🤍🎀💖', occurredAt: new Date(t4h.getTime()+1000) },
    new Date(t4h.getTime()+1000),
  );
  const t7h = new Date(t4h.getTime() + 185 * 60_000);
  const f2 = await runner.runOnce(t7h);
  assert.equal(f2.sent, 1);
  assert.match(meta.sent[3].text, /quer que eu te mande o link\?/i);

  // 4. Lead pede link e depois avisa "Comprei!" (Ação 5)
  const afterReminder = new Date(t7h.getTime() + 5_000);
  const afterLink = new Date(afterReminder.getTime() + 5_000);
  await engine.processEvent(
    { ...evCopo, eventKey: 'dm:3', eventType: 'dm_inbound', metaMid: 'm_link', textBody: 'Quero o link', occurredAt: afterReminder },
    afterReminder,
  );
  const rBought = await engine.processEvent(
    { ...evCopo, eventKey: 'dm:4', eventType: 'dm_inbound', metaMid: 'm_paid', textBody: 'Acabei de pagar o pedido!', occurredAt: afterLink },
    afterLink,
  );
  assert.equal(rBought.status, 'PROCESSED');
  assert.match(meta.sent[5].text, /Muito obrigada pela confiança/);
});

test('Ação 2: MediaCommentScanner filtra spam/comprador/>7d e enfileira só comentários interessados', async () => {
  const repo = new InMemoryRepository(true);
  const meta = new TestMeta();
  const enqueued: NormalizedEvent[] = [];
  const queue: QueueDispatcher = {
    async enqueueEvent(ev) {
      enqueued.push(ev);
      return { queue: 'P3_COMMENTS', jobId: ev.eventKey };
    },
    async getQueueCounts() {
      return {
        P1_HOT_DM: { waiting: 0, active: 0, failed: 0 },
        P2_NEW_DM: { waiting: 0, active: 0, failed: 0 },
        P3_COMMENTS: { waiting: enqueued.length, active: 0, failed: 0 },
        P4_FOLLOWUP: { waiting: 0, active: 0, failed: 0 },
      };
    },
    async close() {},
  };

  const now = new Date('2026-12-03T15:00:00Z');
  await repo.upsertBuyer({
    yampiOrderId: 'ord_1',
    igUserId: 'u_buyer',
    identityHash: 'h1',
    paidAt: now,
    boxesCount: 4,
  });

  meta.comments = [
    { id: 'c1', text: 'Quero muito testar! Qual o valor?', timestamp: '2026-12-02T12:00:00Z', fromId: 'u_good' },
    { id: 'c2', text: '@amiga olha isso', timestamp: '2026-12-02T12:00:00Z', fromId: 'u_spam' },
    { id: 'c3', text: 'Quero!', timestamp: '2026-12-02T12:00:00Z', fromId: 'u_buyer' },
    { id: 'c4', text: 'Quero participar', timestamp: '2026-11-20T12:00:00Z', fromId: 'u_old' },
  ];

  const scanner = new MediaCommentScanner({ repo, meta, queue, igAccountId: 'ig_follow' });
  const preview = await scanner.scanMedia({ mediaId: 'media_1', dryRun: true, now });
  assert.equal(preview.eligibleCount, 1);
  assert.equal(preview.enqueuedCount, 0);

  const live = await scanner.scanMedia({ mediaId: 'media_1', dryRun: false, now });
  assert.equal(live.eligibleCount, 1);
  assert.equal(live.enqueuedCount, 1);
  assert.equal(enqueued[0].igUserId, 'u_good');
  assert.equal(enqueued[0].isProactiveCommentScan, true);
});
