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

test('Funil Cliente Final (B2C): apresenta 2 opções curtas, pergunta interesse e envia link direto do kit escolhido', async () => {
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
  const now = new Date('2026-12-23T16:00:00Z');

  // 1. Rota determinística: uso pessoal sem quantidade -> apresenta 2 opções e pergunta quantidade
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
  assert.equal(r1.action, 'SENT_B2C_OPTIONS');
  assert.match(meta.sent[0].text, /4 caixas.*241,71/);
  assert.match(meta.sent[0].text, /8 caixas.*489,92/);
  assert.match(meta.sent[0].text, /Qual quantidade/i);
  assert.doesNotMatch(meta.sent[0].text, /\/ritual28\//);

  const conv1 = await repo.getConversation('client_b2c_1');
  assert.equal(conv1?.activeCampaign, 'B2C_LOJA');
  assert.equal(conv1?.stage, 'WAIT_INTEREST');
  assert.equal(conv1?.optOut, false);

  // 1b. Cliente escolhe "8 caixas" -> recebe link direto de 8 caixas com garrafa
  const t1 = new Date(now.getTime() + 60_000);
  const r1Kit = await engine.processEvent({ ...ev1, eventKey: 'b2c:1_kit8', metaMid: 'm_b2c_1_kit8', textBody: 'Quero o de 8 caixas', occurredAt: t1 }, t1);
  assert.equal(r1Kit.action, 'SENT_B2C_STORE_LINK');
  assert.match(meta.sent[1].text, /seguro\.follownutrition\.com\.br\/b\/LX3TUMZSZWGW/);
  assert.equal((await repo.getConversation('client_b2c_1'))?.stage, 'LINK_SENT');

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
  assert.equal(r2.action, 'SENT_B2C_OPTIONS');
  assert.match(meta.sent[2].text, /4 caixas/);
  assert.match(meta.sent[2].text, /8 caixas/);
  assert.doesNotMatch(meta.sent[2].text, /CREATOR28/);

  // 2b. Escolhe "4 caixas" -> recebe link direto /garrafa28/
  const r2Kit = await engine.processEvent({ ...ev2, eventKey: 'b2c:2_kit4', metaMid: 'm_b2c_2_kit4', textBody: '4 caixas', occurredAt: t1 }, t1);
  assert.equal(r2Kit.action, 'SENT_B2C_STORE_LINK');
  assert.match(meta.sent[3].text, /https:\/\/follownutrition\.com\.br\/garrafa28\//);

  // Follow-up de checkout B2C dispara aos 30 min (cadência acelerada!)
  const followups = new FollowupRunner({config,repo,meta,refreshBuyer:async()=>false});
  assert.equal((await followups.runOnce(new Date(t1.getTime() + 31 * 60_000))).sent, 2);
  for (const reminder of meta.sent.slice(4, 6)) {
    assert.equal(reminder.text, OFFICIAL_COPIES.followupB2cCheckout);
    assert.doesNotMatch(reminder.text, /frete grátis|#teamFollow/);
  }

  // Um pedido de link após escolha preserva o kit e não duplica em reentrega.
  const t2 = new Date(t1.getTime() + 35 * 60_000);
  const requestLink = { ...ev1, eventKey: 'b2c:link', metaMid: 'm_b2c_link', textBody: 'Manda o link', occurredAt: t2 };
  assert.equal((await engine.processEvent(requestLink, t2)).status, 'PROCESSED');
  await engine.processEvent(requestLink, t2);
  assert.equal(meta.sent.length, 7);
  assert.match(meta.sent[6].text, /LX3TUMZSZWGW/);
  assert.doesNotMatch(meta.sent[6].text, /CREATOR28|\/ritual28\//);

  // Se a IA indicar uma oferta de creator por engano, o motor não a envia.
  action = 'SEND_DOWNSELL';
  const t3 = new Date(t2.getTime() + 60_000);
  const priceObjection = { ...ev1, eventKey: 'b2c:price', metaMid: 'm_b2c_price', textBody: 'Achei caro', occurredAt: t3 };
  assert.equal((await engine.processEvent(priceObjection, t3)).reason, 'b2c_creator_action_blocked');
  assert.equal(meta.sent.length, 7);

  const t4 = new Date(t3.getTime() + 60_000);
  const optOut = { ...ev1, eventKey: 'b2c:stop', metaMid: 'm_b2c_stop', textBody: 'Não quero receber mensagens. É para uso pessoal.', occurredAt: t4 };
  assert.equal((await engine.processEvent(optOut, t4)).reason, 'opt_out_detected');
  assert.equal((await repo.getConversation(ev1.igUserId))?.optOut, true);
  assert.equal(meta.sent.length, 7);
});
