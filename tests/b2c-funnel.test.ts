import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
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
  let action: Awaited<ReturnType<AiBrain['decide']>>['action'] = 'SEND_B2C_STORE';
  const ai: AiBrain = {
    async decide() {
      return {
        action,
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
    textBody: 'Não quero ser creator, quero comprar o ritual para uso pessoal!',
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
  assert.equal(conv1?.optOut, false);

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

  // O follow-up de loja pública não oferece frete grátis para caixa avulsa.
  const followups = new FollowupRunner({config,repo,meta,refreshBuyer:async()=>false});
  assert.equal((await followups.runOnce(new Date(now.getTime() + 46 * 60_000))).sent, 2);
  for (const reminder of meta.sent.slice(2, 4)) {
    assert.equal(reminder.text, OFFICIAL_COPIES.followupB2cCheckout);
    assert.doesNotMatch(reminder.text, /frete grátis|#teamFollow/);
  }

  // Um pedido de link após o card continua na loja e o evento reentregue não duplica.
  const requestLink = { ...ev1, eventKey: 'b2c:link', metaMid: 'm_b2c_link', textBody: 'Manda o link' };
  assert.equal((await engine.processEvent(requestLink, now)).status, 'PROCESSED');
  await engine.processEvent(requestLink, now);
  assert.equal(meta.sent.length, 5);
  assert.match(meta.sent[4].text, /utm_campaign=direct_b2c_dezembro/);
  assert.doesNotMatch(meta.sent[4].text, /CREATOR28|\/ritual28\//);

  // Se a IA indicar uma oferta de creator por engano, o motor não a envia.
  action = 'SEND_DOWNSELL';
  const priceObjection = { ...ev1, eventKey: 'b2c:price', metaMid: 'm_b2c_price', textBody: 'Achei caro' };
  assert.equal((await engine.processEvent(priceObjection, now)).reason, 'b2c_creator_action_blocked');
  assert.equal(meta.sent.length, 5);

  const optOut = { ...ev1, eventKey: 'b2c:stop', metaMid: 'm_b2c_stop', textBody: 'Não quero receber mensagens. É para uso pessoal.' };
  assert.equal((await engine.processEvent(optOut, now)).reason, 'opt_out_detected');
  assert.equal((await repo.getConversation(ev1.igUserId))?.optOut, true);
  assert.equal(meta.sent.length, 5);
});
