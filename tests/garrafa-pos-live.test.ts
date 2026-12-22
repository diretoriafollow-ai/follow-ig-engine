import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { COPO_REPLY, GARRAFA_AVULSA_URL, renderB2cStoreMessage, renderCheckoutLinkMessage, renderOfferMessage } from '../src/config/knowledge-base.ts';
import { InMemoryRepository, type LearnedSkillSummary } from '../src/db/repository.ts';
import { PluggableAiBrain, type AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class MockMeta implements MetaClient {
  sent: Array<{ kind: string; target: string; text: string }> = [];
  async sendDirectMessage(target: string, text: string) {
    this.sent.push({ kind: 'dm', target, text });
    return { ok: true, messageId: `dm_${this.sent.length}` };
  }
  async sendPrivateReplyToComment(target: string, text: string) {
    this.sent.push({ kind: 'private_reply', target, text });
    return { ok: true, messageId: `pr_${this.sent.length}` };
  }
  async sendPublicCommentReply(target: string, text: string) {
    this.sent.push({ kind: 'public_reply', target, text });
    return { ok: true, messageId: `pub_${this.sent.length}` };
  }
}

test('renderB2cStoreMessage alterna automaticamente entre oferta da Live (21-22/12) e Pós-Live (23/12+) com Garrafa Follow 600 ml', () => {
  const liveMsg = renderB2cStoreMessage(new Date('2026-12-22T01:30:00Z'));
  assert.match(liveMsg, /Garrafa Follow 600 ml/);
  assert.match(liveMsg, /276,88/);
  assert.match(liveMsg, /241,71/);
  assert.match(liveMsg, /489,92/);
  assert.match(liveMsg, /39,90/);
  assert.ok(liveMsg.includes(GARRAFA_AVULSA_URL));

  const postLiveMsg = renderB2cStoreMessage(new Date('2026-12-23T12:00:00Z'));
  assert.match(postLiveMsg, /259,88/);
  assert.match(postLiveMsg, /Garrafa Follow 600 ml/);
  assert.match(postLiveMsg, /489,92/);
  assert.doesNotMatch(postLiveMsg, /276,88/);
});

test('Comentário GARRAFA no vídeo de revelação responde no privado com a nova Garrafa Follow 600 ml e link avulso', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      return { action: 'NO_REPLY', reason: 'unused', intentTag: 'unused', estimatedCostBrl: 0, provider: 'fallback' };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-22T01:35:00Z');
  const ev: NormalizedEvent = {
    eventKey: 'comment:garrafa:1',
    eventType: 'comment',
    igAccountId: 'ig_follow',
    igUserId: 'lead_garrafa_1',
    commentId: 'c_garrafa_1',
    mediaId: 'm_video_garrafa',
    textBody: 'Garrafa 🧡',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  };
  const out = await engine.processEvent(ev, now);
  assert.equal(out.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
  assert.equal(meta.sent[0].kind, 'private_reply');
  assert.equal(meta.sent[0].text, COPO_REPLY);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);
  assert.match(meta.sent[0].text, /39,90/);
});

test('PluggableAiBrain injeta ops_learned_skills compartilhada no systemInstruction', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' });
  const repo = new InMemoryRepository(true) as InMemoryRepository & {
    listActiveLearnedSkills: () => Promise<LearnedSkillSummary[]>;
  };
  repo.listActiveLearnedSkills = async () => [
    { shortCode: 'S12', category: 'campanha', title: 'Garrafa Follow 600 ml', ruleText: 'Nunca mencionar 5 dias úteis.' },
  ];
  let capturedSystem = '';
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    capturedSystem = body.systemInstruction?.parts?.[0]?.text || '';
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ action: 'REPLY_ONLY', replyText: 'Oi!', reason: 'ok', intentTag: 'faq' }) }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
  try {
    const brain = new PluggableAiBrain(config, repo);
    const conv = await repo.upsertConversation({
      igUserId: 'u_skill',
      stage: 'NEW',
      activeCampaign: 'RITUAL28',
      isBuyer: false,
      isExistingCreator: false,
      optOut: false,
      reentryCampaigns: [],
      metadata: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const res = await brain.decide({ conversation: conv, recentMessages: [], incomingText: 'A garrafa já saiu?' });
    assert.equal(res.action, 'REPLY_ONLY');
    assert.match(capturedSystem, /MEMÓRIA VIVA DA OPERAÇÃO/);
    assert.match(capturedSystem, /\[S12\]\[campanha\] Garrafa Follow 600 ml/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Oferta do Direct Ritual 28 (#teamFollow) apresenta Garrafa Follow 600 ml, R$233,92 / R$226,90 no Pix e valor agregado', async () => {
  const repo = new InMemoryRepository(true);
  const std = (await repo.getOffer('STANDARD229'))!;
  assert.equal(std.priceBrl, 233.92);
  assert.equal(std.listPriceBrl, 359.5);
  const offerText = renderOfferMessage(std, false);
  assert.match(offerText, /R\$359,50/);
  assert.match(offerText, /R\$233,92/);
  assert.match(offerText, /R\$226,90 no Pix/);
  assert.match(offerText, /R\$132,60/);
  assert.match(offerText, /Garrafa Follow 600 ml/);
  assert.match(offerText, /2 cartelas de Adesivos Follow/);
  assert.match(offerText, /garantia de 30 dias/i);
  const linkText = renderCheckoutLinkMessage(std);
  assert.match(linkText, /https:\/\/follownutrition\.com\.br\/ritual28\//);
  assert.match(linkText, /Garrafa Follow 600 ml/);
  assert.match(linkText, /R\$226,90 no Pix/);
});
