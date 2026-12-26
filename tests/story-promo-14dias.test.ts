import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { classifyEventPriority } from '../src/queues/priority-router.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import {
  STORY_14DIAS_GIFT_REPLY_AWAITING,
  STORY_14DIAS_GREETING_AWAITING,
  STORY_14DIAS_HOOK_COPY,
  STORY_14DIAS_LINK_COPY,
  STORY_14DIAS_PAYMENT_REPLY_AWAITING,
  STORY_14DIAS_URL,
  acceptsStory14DiasOffer,
} from '../src/services/story-promo-14dias.ts';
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

test('Promoção Story 14 Dias (R$99,90 Pix): qualquer resposta ao Story envia Mensagem 1 uma única vez e variações positivas enviam Mensagem 2 com /14dias/', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const ai: AiBrain = {
    async decide() {
      throw new Error('Fluxo principal da promo Story 14 Dias deve ser determinístico');
    },
  };

  const entryInputs = ['QUERO', 'eu quero 🧡', '🔥', 'Sério isso??', ''];
  const positiveReplies = [
    'Sim',
    'Quero',
    'Eu quero sim!',
    'Pode mandar',
    'Manda o link por favor',
    'Claro que sim',
    'Bora!',
    'Ok',
    '👍',
    '😍',
    'Oii, quero sim!',
    'Qual o link?',
  ];

  for (const [idx, replyText] of positiveReplies.entries()) {
    assert.equal(acceptsStory14DiasOffer(replyText), true, `Deveria aceitar resposta positiva: ${replyText}`);
    const repo = new InMemoryRepository(true);
    const meta = new MockMeta();
    const engine = new FunnelEngine({ config, repo, meta, ai });
    const uid = `lead_story14_${idx}`;
    const t1 = new Date('2026-12-26T17:15:00Z');
    const t2 = new Date('2026-12-26T17:16:00Z');
    const t3 = new Date('2026-12-26T17:17:00Z');

    const storyEvent: NormalizedEvent = {
      eventKey: `story14:entry:${idx}`,
      eventType: 'story_reply',
      igAccountId: config.igUserId,
      igUserId: uid,
      metaMid: `mid_s14_entry_${idx}`,
      textBody: entryInputs[idx % entryInputs.length],
      isEcho: false,
      occurredAt: t1,
      rawPayload: { message: { reply_to: { story: { id: '18133415783313781' } } } },
    };
    assert.equal(classifyEventPriority(storyEvent), 'P1_HOT_DM');
    const r1 = await engine.processEvent(storyEvent, t1);
    assert.equal(r1.status, 'PROCESSED');
    assert.equal(meta.sent.length, 1);
    assert.equal(meta.sent[0].text, STORY_14DIAS_HOOK_COPY);

    // Segunda resposta neutra ao Story não duplica Mensagem 1
    const rDup = await engine.processEvent({
      eventKey: `story14:dup:${idx}`,
      eventType: 'story_reply',
      igAccountId: config.igUserId,
      igUserId: uid,
      metaMid: `mid_s14_dup_${idx}`,
      textBody: 'nossa que legal',
      isEcho: false,
      occurredAt: t2,
      rawPayload: { message: { reply_to: { story: { id: '18133415783313781' } } } },
    }, t2);
    assert.equal(rDup.status, 'IGNORED');
    assert.equal(meta.sent.length, 1);

    // Resposta positiva no Direct envia Mensagem 2 verbatim com /14dias/
    const r2 = await engine.processEvent({
      eventKey: `story14:pos:${idx}`,
      eventType: 'dm_inbound',
      igAccountId: config.igUserId,
      igUserId: uid,
      metaMid: `mid_s14_pos_${idx}`,
      textBody: replyText,
      isEcho: false,
      occurredAt: t3,
      rawPayload: {},
    }, t3);
    assert.equal(r2.status, 'PROCESSED', `Resposta "${replyText}" deveria enviar Mensagem 2`);
    assert.equal(meta.sent.length, 2);
    assert.equal(meta.sent[1].text, STORY_14DIAS_LINK_COPY);
    assert.ok(meta.sent[1].text.includes(STORY_14DIAS_URL));
  }
});

test('Promoção Story 14 Dias: dúvidas de pagamento, brinde, sabor, saudação e autonomia da IA mantêm o lead na promo sem misturar #teamFollow ou R$154,90', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const t0 = new Date('2026-12-26T17:20:00Z');
  const at = (min: number) => new Date(t0.getTime() + min * 60_000);

  // 1. Dúvidas determinísticas (cartão/Pix, brinde, sabor, saudação) e depois "Sim" -> envia Mensagem 2
  {
    const repo = new InMemoryRepository(true);
    const meta = new MockMeta();
    const ai: AiBrain = {
      async decide() {
        return {
          action: 'REPLY_ONLY',
          replyText: 'Cada caixa tem 7 sachês, então as 2 caixas dão 14 dias tomando 1 por dia por R$99,90 no Pix 🧡 Quer que eu mande o link?',
          reason: 'promo_duration_faq',
          intentTag: 'faq_promo',
          estimatedCostBrl: 0.001,
          provider: 'gemini',
        };
      },
    };
    const engine = new FunnelEngine({ config, repo, meta, ai });
    const uid = 'lead_story14_doubts';
    // Simula lead que já tinha conversado antes em B2C_LOJA -> NÃO pode vazar R$154,90!
    await repo.upsertConversation({
      igUserId: uid,
      stage: 'LINK_SENT',
      activeCampaign: 'B2C_LOJA',
      isBuyer: false,
      isExistingCreator: false,
      optOut: false,
      reentryCampaigns: [],
      metadata: {},
      createdAt: new Date('2026-12-20T10:00:00Z'),
      updatedAt: new Date('2026-12-20T10:00:00Z'),
    });

    await engine.processEvent({
      eventKey: 's14d:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_1', textBody: 'QUERO', isEcho: false, occurredAt: t0, rawPayload: {},
    }, t0);
    assert.equal(meta.sent[0].text, STORY_14DIAS_HOOK_COPY);

    // Pergunta sobre cartão
    await engine.processEvent({
      eventKey: 's14d:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_2', textBody: 'No cartão fica quanto?', isEcho: false, occurredAt: at(1), rawPayload: {},
    }, at(1));
    assert.equal(meta.sent[1].text, STORY_14DIAS_PAYMENT_REPLY_AWAITING);

    // Pergunta sobre brinde/garrafa
    await engine.processEvent({
      eventKey: 's14d:3', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_3', textBody: 'Vem com a garrafa de brinde?', isEcho: false, occurredAt: at(2), rawPayload: {},
    }, at(2));
    assert.equal(meta.sent[2].text, STORY_14DIAS_GIFT_REPLY_AWAITING);

    // Saudação isolada em contexto
    await engine.processEvent({
      eventKey: 's14d:4', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_4', textBody: 'Oii', isEcho: false, occurredAt: at(3), rawPayload: {},
    }, at(3));
    assert.equal(meta.sent[3].text, STORY_14DIAS_GREETING_AWAITING);

    // Dúvida livre mencionando "2 caixas" -> vai pra IA (não cai no kit B2C R$154,90) e permite R$99,90
    await engine.processEvent({
      eventKey: 's14d:5', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_5', textBody: 'Essas 2 caixas duram quantos dias?', isEcho: false, occurredAt: at(4), rawPayload: {},
    }, at(4));
    assert.match(meta.sent[4].text, /14 dias/);
    assert.match(meta.sent[4].text, /99,90/);

    // Confirmação final -> envia Mensagem 2 com /14dias/
    await engine.processEvent({
      eventKey: 's14d:6', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14d_6', textBody: 'Fechou, pode mandar!', isEcho: false, occurredAt: at(5), rawPayload: {},
    }, at(5));
    assert.equal(meta.sent[5].text, STORY_14DIAS_LINK_COPY);
  }

  // 2. Resposta positiva livre reconhecida pela IA (action: SEND_LINK) -> dispara Mensagem 2 verbatim
  {
    const repo = new InMemoryRepository(true);
    const meta = new MockMeta();
    const ai: AiBrain = {
      async decide() {
        return {
          action: 'SEND_LINK',
          reason: 'lead_positive_freeform',
          intentTag: 'want_promo_link',
          estimatedCostBrl: 0.001,
          provider: 'gemini',
        };
      },
    };
    const engine = new FunnelEngine({ config, repo, meta, ai });
    const uid = 'lead_story14_ai_pos';
    await engine.processEvent({
      eventKey: 's14ai:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14ai_1', textBody: 'QUERO', isEcho: false, occurredAt: t0, rawPayload: {},
    }, t0);
    const rAi = await engine.processEvent({
      eventKey: 's14ai:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14ai_2', textBody: 'Amiga tava precisando disso hoje mesmo, me ajuda a fechar!', isEcho: false, occurredAt: at(1), rawPayload: {},
    }, at(1));
    assert.equal(rAi.status, 'PROCESSED');
    assert.equal(meta.sent[1].text, STORY_14DIAS_LINK_COPY);
  }

  // 3. Pergunta de sabor + pedido explícito de link na mesma mensagem -> envia sabor oficial + Mensagem 2!
  {
    const repo = new InMemoryRepository(true);
    const meta = new MockMeta();
    const ai: AiBrain = {
      async decide() {
        throw new Error('Nao deveria usar IA');
      },
    };
    const engine = new FunnelEngine({ config, repo, meta, ai });
    const uid = 'lead_story14_flavor_link';
    await engine.processEvent({
      eventKey: 's14fl:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14fl_1', textBody: 'QUERO', isEcho: false, occurredAt: t0, rawPayload: {},
    }, t0);
    await engine.processEvent({
      eventKey: 's14fl:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: uid,
      metaMid: 'm_s14fl_2', textBody: 'Qual o sabor? Pode mandar o link!', isEcho: false, occurredAt: at(1), rawPayload: {},
    }, at(1));
    assert.equal(meta.sent.length, 3);
    assert.match(meta.sent[1].text, /Morango com Lichia/);
    assert.equal(meta.sent[2].text, STORY_14DIAS_LINK_COPY);
  }
});

test('Promoção Story 14 Dias: permite cliente que já comprou antes e creator ativa respondendo ao Story, mas preserva opt-out, suporte e DM fora do Story', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      return { action: 'NO_REPLY', reason: 'unused', intentTag: 'unused', estimatedCostBrl: 0, provider: 'fallback' };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const t = new Date('2026-12-26T17:30:00Z');

  // 1. Cliente que já comprou antes (isBuyer=true) responde QUERO ao Story -> pode comprar de novo!
  await repo.upsertConversation({
    igUserId: 'past_buyer_14',
    stage: 'BOUGHT',
    activeCampaign: 'RITUAL28',
    isBuyer: true,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-05T10:00:00Z'),
    updatedAt: new Date('2026-12-05T10:00:00Z'),
  });
  const rBuyer = await engine.processEvent({
    eventKey: 's14b:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: 'past_buyer_14',
    metaMid: 'm_s14b_1', textBody: 'QUERO', isEcho: false, occurredAt: t, rawPayload: {},
  }, t);
  assert.equal(rBuyer.status, 'PROCESSED');
  assert.equal(meta.sent[0].text, STORY_14DIAS_HOOK_COPY);

  const rBuyerLink = await engine.processEvent({
    eventKey: 's14b:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'past_buyer_14',
    metaMid: 'm_s14b_2', textBody: 'Sim!', isEcho: false, occurredAt: new Date(t.getTime() + 30_000), rawPayload: {},
  }, new Date(t.getTime() + 30_000));
  assert.equal(rBuyerLink.status, 'PROCESSED');
  assert.equal(meta.sent[1].text, STORY_14DIAS_LINK_COPY);

  // 2. Opt-out continua 100% bloqueado
  await repo.upsertConversation({
    igUserId: 'optout_14',
    stage: 'STOPPED',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: true,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-05T10:00:00Z'),
    updatedAt: new Date('2026-12-05T10:00:00Z'),
  });
  const rOpt = await engine.processEvent({
    eventKey: 's14o:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: 'optout_14',
    metaMid: 'm_s14o_1', textBody: 'QUERO', isEcho: false, occurredAt: t, rawPayload: {},
  }, t);
  assert.notEqual(rOpt.status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);

  // 3. DM comum "QUERO" fora do Story NÃO dispara a promo exclusiva dos Stories!
  const rDm = await engine.processEvent({
    eventKey: 's14dm:1', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'organic_dm_user',
    metaMid: 'm_s14dm_1', textBody: 'QUERO', isEcho: false, occurredAt: t, rawPayload: {},
  }, t);
  assert.notEqual(rDm.status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);
});
