import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class B2cMockMeta implements MetaClient {
  sent: Array<{ target: string; text: string }> = [];
  async sendDirectMessage(target: string, text: string) {
    this.sent.push({ target, text });
    return { ok: true, messageId: `b2c_${this.sent.length}` };
  }
  async sendPrivateReplyToComment() {
    return { ok: true, messageId: 'pr' };
  }
  async sendPublicCommentReply() {
    return { ok: true, messageId: 'pub' };
  }
}

test('Funil Cliente Final (B2C): envia loja pública com preços de dezembro sem misturar cupom/brinde de creator', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new B2cMockMeta();
  const ai: AiBrain = {
    async decide() {
      return {
        action: 'SEND_B2C_STORE',
        reason: 'b2c_detected',
        intentTag: 'b2c_personal',
        estimatedCostBrl: 0.001,
        provider: 'gemini',
      };
    },
  };

  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-03T16:00:00Z');

  // 1. Rota determinística: pessoa diz explicitamente que não é creator / uso pessoal
  const ev1: NormalizedEvent = {
    eventKey: 'b2c:1',
    eventType: 'dm_inbound',
    igAccountId: 'ig_follow',
    igUserId: 'client_b2c_1',
    metaMid: 'm_b2c_1',
    textBody: 'Não sou creator, só quero comprar pra uso pessoal!',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  };
  const r1 = await engine.processEvent(ev1, now);
  assert.equal(r1.status, 'PROCESSED');
  assert.match(meta.sent[0].text, /https:\/\/follownutrition\.com\.br\/\?utm_source=instagram/);
  assert.match(meta.sent[0].text, /269,90/);
  assert.match(meta.sent[0].text, /154,90/);
  assert.match(meta.sent[0].text, /79,90/);
  assert.doesNotMatch(meta.sent[0].text, /\/ritual28\//);

  const conv1 = await repo.getConversation('client_b2c_1');
  assert.equal(conv1?.activeCampaign, 'B2C_LOJA');
  assert.equal(conv1?.stage, 'LINK_SENT');

  // 2. Rota via IA (SEND_B2C_STORE) em frase livre
  const ev2: NormalizedEvent = {
    eventKey: 'b2c:2',
    eventType: 'dm_inbound',
    igAccountId: 'ig_follow',
    igUserId: 'client_b2c_2',
    metaMid: 'm_b2c_2',
    textBody: 'Quero tomar no dia a dia mas não tenho tempo de gravar vídeo',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  };
  const r2 = await engine.processEvent(ev2, now);
  assert.equal(r2.status, 'PROCESSED');
  assert.match(meta.sent[1].text, /269,90/);
  assert.doesNotMatch(meta.sent[1].text, /CREATOR28/);
});
