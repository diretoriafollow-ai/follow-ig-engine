import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { classifyEventPriority } from '../src/queues/priority-router.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import {
  STORY_EMOJI_2312_HOOK_COPY,
  STORY_EMOJI_2312_LINK_COPY,
  STORY_EMOJI_2312_URL,
  STORY_EMOJI_2312_WINNER_DETAILS_COPY,
  STORY_EMOJI_2312_WINNER_UID,
} from '../src/services/story-emoji-2312.ts';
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

test('Dinâmica Story Emoji 23/12: resposta só com emoji (e texto) envia gancho curto uma única vez e envia link R$241,71 no Pix ao responder "Sim"', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Dinâmica Story Emoji deve ser 100% determinística (zero custo IA)');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const t1 = new Date('2026-12-23T12:00:00Z');
  const t2 = new Date('2026-12-23T12:01:00Z');
  const t3 = new Date('2026-12-23T12:02:00Z');

  // 1. Participante responde o Story apenas com um emoji "🍓" -> deve entrar na fila P1 e receber o gancho curto!
  const evEmoji: NormalizedEvent = {
    eventKey: 'story_reply:mid_emoji_1',
    eventType: 'story_reply',
    igAccountId: config.igUserId,
    igUserId: 'user_story_1',
    metaMid: 'mid_emoji_1',
    textBody: '🍓',
    isEcho: false,
    occurredAt: t1,
    rawPayload: { message: { reply_to: { story: { id: 'story_ep_emoji' } } } },
  };
  assert.equal(classifyEventPriority(evEmoji), 'P1_HOT_DM');
  const r1 = await engine.processEvent(evEmoji, t1);
  assert.equal(r1.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
  assert.equal(meta.sent[0].text, STORY_EMOJI_2312_HOOK_COPY);
  assert.match(meta.sent[0].text, /241,71 no Pix/);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);

  // 2. Mesma pessoa manda um 2º palpite no Story -> registra palpite, mas NÃO repete o gancho (zero spam)
  const r2 = await engine.processEvent({
    eventKey: 'story_reply:mid_emoji_2',
    eventType: 'story_reply',
    igAccountId: config.igUserId,
    igUserId: 'user_story_1',
    metaMid: 'mid_emoji_2',
    textBody: 'ou é 🔥?',
    isEcho: false,
    occurredAt: t2,
    rawPayload: { message: { reply_to: { story: { id: 'story_ep_emoji' } } } },
  }, t2);
  assert.equal(r2.status, 'IGNORED');
  assert.equal(meta.sent.length, 1);

  const conv = await repo.getConversation('user_story_1');
  const guesses = (conv?.metadata?.storyEmoji2312 as { guesses?: unknown[] })?.guesses ?? [];
  assert.equal(guesses.length, 2);

  // 3. Participante responde "Sim, quero!" no Direct -> prioridade P1_HOT_DM e envio imediato do link /garrafa28/
  const evSim: NormalizedEvent = {
    eventKey: 'dm:mid_sim_1',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'user_story_1',
    metaMid: 'mid_sim_1',
    textBody: 'Sim, quero!',
    isEcho: false,
    occurredAt: t3,
    rawPayload: {},
  };
  assert.equal(classifyEventPriority(evSim), 'P1_HOT_DM');
  const r3 = await engine.processEvent(evSim, t3);
  assert.equal(r3.status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);
  assert.equal(meta.sent[1].text, STORY_EMOJI_2312_LINK_COPY);
  assert.ok(meta.sent[1].text.includes(STORY_EMOJI_2312_URL));
});

test('Dinâmica Story Emoji 23/12: funciona para qualquer pessoa (inclusive quem já conversou antes ou creator ativa) mas protege opt-out e suporte', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      return { action: 'NO_REPLY', reason: 'unused', intentTag: 'unused', estimatedCostBrl: 0, provider: 'fallback' };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const t = new Date('2026-12-23T14:00:00Z');

  // Lead já existente em OFFER_SENT + creator ativa participando da dinâmica -> recebe gancho sem quebrar stage
  await repo.upsertConversation({
    igUserId: 'user_existing_creator',
    stage: 'OFFER_SENT',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: true,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-10T10:00:00Z'),
    updatedAt: new Date('2026-12-10T10:00:00Z'),
  });
  const rCreator = await engine.processEvent({
    eventKey: 'story_reply:mid_cr_1',
    eventType: 'story_reply',
    igAccountId: config.igUserId,
    igUserId: 'user_existing_creator',
    metaMid: 'mid_cr_1',
    textBody: 'vi a estrelinha ✨',
    isEcho: false,
    occurredAt: t,
    rawPayload: {},
  }, t);
  assert.equal(rCreator.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);

  // Lead com optOut = true -> continua protegida (ZERO envio!)
  await repo.upsertConversation({
    igUserId: 'user_optout',
    stage: 'STOPPED',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: true,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-10T10:00:00Z'),
    updatedAt: new Date('2026-12-10T10:00:00Z'),
  });
  const rOpt = await engine.processEvent({
    eventKey: 'story_reply:mid_opt_1',
    eventType: 'story_reply',
    igAccountId: config.igUserId,
    igUserId: 'user_optout',
    metaMid: 'mid_opt_1',
    textBody: '🍓',
    isEcho: false,
    occurredAt: t,
    rawPayload: {},
  }, t);
  assert.notEqual(rOpt.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);

  // Participante que responde "Não, obrigada, vou esperar o sorteio" após o gancho -> NÃO envia link!
  const rNo = await engine.processEvent({
    eventKey: 'dm:mid_cr_no',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'user_existing_creator',
    metaMid: 'mid_cr_no',
    textBody: 'Não obrigada, vou esperar o resultado!',
    isEcho: false,
    occurredAt: new Date('2026-12-23T14:02:00Z'),
    rawPayload: {},
  }, new Date('2026-12-23T14:02:00Z'));
  assert.notEqual(rNo.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
});

test('Dinâmica Story Emoji 23/12: vencedora (@ellensaldanhaofc) recebe detalhes do envio na próxima reposição uma única vez ao responder, mesmo sendo creator ativa, compradora e em pausa humana', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Resposta programada da vencedora deve ser 100% determinística');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const t1 = new Date('2026-12-25T18:05:00Z');
  const t2 = new Date('2026-12-25T18:06:00Z');

  await repo.upsertConversation({
    igUserId: STORY_EMOJI_2312_WINNER_UID,
    username: 'ellensaldanhaofc',
    stage: 'BOUGHT',
    activeCampaign: 'RITUAL28',
    isBuyer: true,
    isExistingCreator: true,
    optOut: false,
    humanPausedUntil: new Date('2026-12-25T18:14:00Z'), // pausa humana de 20 min gerada pelo anúncio manual
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-10T10:00:00Z'),
    updatedAt: new Date('2026-12-25T17:54:00Z'),
  });

  // 1. Ellen responde com entusiasmo após o anúncio da vitória -> dispara automaticamente a Mensagem #2
  const r1 = await engine.processEvent({
    eventKey: 'dm:mid_ellen_reply_1',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: STORY_EMOJI_2312_WINNER_UID,
    metaMid: 'mid_ellen_reply_1',
    textBody: 'Aiii que felicidade!! Muito obrigada 🧡🎉',
    isEcho: false,
    occurredAt: t1,
    rawPayload: {},
  }, t1);
  assert.equal(r1.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
  assert.equal(meta.sent[0].text, STORY_EMOJI_2312_WINNER_DETAILS_COPY);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml \+ 2 cartelas de adesivos/);
  assert.match(meta.sent[0].text, /próxima reposição gratuita de 4 caixas/);

  // 2. Se Ellen mandar uma segunda mensagem logo em seguida -> NÃO duplica (volta ao fluxo manual de creator)
  const r2 = await engine.processEvent({
    eventKey: 'dm:mid_ellen_reply_2',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: STORY_EMOJI_2312_WINNER_UID,
    metaMid: 'mid_ellen_reply_2',
    textBody: 'Amei demais, combinado!',
    isEcho: false,
    occurredAt: t2,
    rawPayload: {},
  }, t2);
  assert.equal(r2.status, 'IGNORED');
  assert.equal(r2.reason, 'existing_creator_manual_only');
  assert.equal(meta.sent.length, 1);
});
