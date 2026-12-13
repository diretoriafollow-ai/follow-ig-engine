import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { isReviewedRitualComment, OFFICIAL_COPIES, PUBLIC_COMMENT_ACK } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { buildServer } from '../src/server.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { MetaClient, NativeDirectMessage } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

async function fixture() {
  const id = '12345001234';
  const fromId = '12345005678';
  const mediaId = '12345009012';
  const at = new Date(Date.now() - 60_000);
  const comment = { id, mediaId, fromId, text: 'Ritual 🧡', timestamp: at.toISOString(), username: 'fixture' };
  const sent: Array<{ channel: string; body: string }> = [];
  const jobs: NormalizedEvent[] = [];
  let history: NativeDirectMessage[] | undefined = [];
  let conflict = false;
  const config = loadConfig({
    ENGINE_MODE: 'LIVE', DASHBOARD_API_KEY: 'fixture', IG_USER_ID: '12345003456', META_APP_SECRET: 'fixture_signature',
  });
  const repo = Object.assign(new InMemoryRepository(), { hasRitualCommentConflict: async () => conflict });
  const meta: MetaClient = {
    async fetchReviewedRitualComment() { return comment; },
    async fetchUserUsername() { throw new Error('an official comment already proves the username'); },
    async fetchDirectHistory(_user, _limit, allowAbsent) { assert.equal(allowAbsent, true); return history; },
    async sendDirectMessage() { throw new Error('unexpected DM'); },
    async sendPrivateReplyToComment(_, body) {
      sent.push({ channel: 'private', body });
      return { ok: true, messageId: 'fixture_private' };
    },
    async sendPublicCommentReply(_, body) {
      sent.push({ channel: 'public', body });
      return { ok: true, messageId: 'fixture_public' };
    },
  };
  const queue = { async enqueueEvent(event: NormalizedEvent) { jobs.push(event); } } as QueueDispatcher;
  const app = buildServer({ config, repo, queue, meta });
  const engine = new FunnelEngine({ config, repo, meta, ai: { async decide() { throw new Error('unexpected AI'); } } });
  const request = () => app.inject({
    method: 'POST', url: '/api/dashboard/reviewed-ritual-comments',
    headers: { 'x-dashboard-key': 'fixture' }, payload: { commentIds: [id] },
  });
  return {
    id, fromId, at, comment, jobs, sent, config, repo, app, engine, request,
    setHistory: (newHistory: typeof history) => { history = newHistory; },
    setConflict: () => { conflict = true; },
  };
}

test('reviewed RITUAL sends the standard invitation and only acknowledges publicly after private success', async () => {
  const f = await fixture();
  assert.equal((await f.request()).json().items[0].status, 'queued');
  assert.equal((await f.request()).json().items[0].status, 'already_recorded');
  assert.equal(f.jobs.length, 1);
  assert.equal((await f.engine.processEvent(f.jobs[0])).status, 'PROCESSED');
  assert.deepEqual(f.sent, [
    { channel: 'private', body: OFFICIAL_COPIES.inviteStandard },
    { channel: 'public', body: PUBLIC_COMMENT_ACK.RITUAL },
  ]);
  assert.equal((await f.repo.getConversation(f.fromId))?.stage, 'WAIT_INTEREST');
  await f.engine.processEvent(f.jobs[0]);
  assert.equal(f.sent.length, 2);
  await f.app.close();
});

test('reviewed RITUAL protects active conversations, unknown history, and earlier effects', async () => {
  for (const scenario of ['existing', 'unproven', 'conflict', 'edited', 'paused', 'expired']) {
    const f = await fixture();
    await f.request();
    if (scenario === 'existing') f.setHistory([
      { id: 'fixture_manual', fromId: f.config.igUserId, text: 'Olá', createdAt: f.at },
    ]);
    if (scenario === 'unproven') f.setHistory(undefined);
    if (scenario === 'conflict') f.setConflict();
    if (scenario === 'edited') f.comment.text = 'Ritual 28 dias';
    if (scenario === 'paused') await f.repo.upsertConversation({
      igUserId: f.fromId, stage: 'NEW', activeCampaign: 'RITUAL28', isBuyer: false,
      isExistingCreator: false, optOut: false, reentryCampaigns: [], metadata: {},
      humanPausedUntil: new Date(Date.now() + 60_000), createdAt: f.at, updatedAt: f.at,
    });
    const now = scenario === 'expired' ? new Date(Date.now() + 7 * 86_400_000) : new Date();
    const outcome = await f.engine.processEvent(f.jobs[0], now);
    assert.ok(['HELD', 'IGNORED'].includes(outcome.status), scenario);
    assert.equal(f.sent.length, 0, scenario);
    await f.app.close();
  }
});

test('comment recovery refuses non-RITUAL and expired inputs at queue entry', async () => {
  const f = await fixture();
  assert.equal(isReviewedRitualComment('RITUAL quero 🧡'), true);
  assert.equal(isReviewedRitualComment('RITUAL quero, mas não agora'), false);
  f.comment.text = 'Ritual não, obrigada';
  assert.equal((await f.request()).json().items[0].status, 'comment_or_intent_unproven');
  f.comment.text = 'RITUAL';
  f.comment.timestamp = new Date(Date.now() - 8 * 86_400_000).toISOString();
  assert.equal((await f.request()).json().items[0].status, 'native_window_expired');
  assert.equal(f.jobs.length, 0);
  await f.app.close();
});

test('signed RITUAL comment supplies the username without requiring permission to read the commenter profile', async () => {
  const f = await fixture();
  const payload = JSON.stringify({ object: 'instagram', entry: [{
    id: f.config.igUserId, changes: [{ field: 'comments', value: {
      id: f.id, text: 'RITUAL', timestamp: f.at.toISOString(),
      from: { id: f.fromId, username: f.comment.username }, media: { id: f.comment.mediaId },
    } }],
  }] });
  const signature = createHmac('sha256', 'fixture_signature').update(payload).digest('hex');
  const response = await f.app.inject({
    method: 'POST', url: '/webhook/meta', payload,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${signature}` },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(f.jobs[0]?.signedMetaWebhook, true);
  assert.equal((await f.engine.processEvent(f.jobs[0])).status, 'PROCESSED');
  assert.equal(f.sent[0]?.channel, 'private');
  await f.app.close();
});
