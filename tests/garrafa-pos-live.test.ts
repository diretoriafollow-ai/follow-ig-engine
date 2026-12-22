import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import {
  BRINDE_PRODUCT_URL,
  COPO_REPLY,
  GARRAFA_AVULSA_URL,
  PUBLIC_COMMENT_ACK,
  renderB2cStoreMessage,
  renderBrindeOfferMessage,
  renderCheckoutLinkMessage,
  renderOfferMessage,
} from '../src/config/knowledge-base.ts';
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

const GARRAFA_HOOKS = [
  'Oii! Lançamos o novo brinde oficial da Follow: a Garrafa Follow 600 ml com adesivos 🧡 Você tem interesse em garantir a sua grátis no Ritual?',
  'Oii! Acabou de chegar o nosso novo brinde oficial (Garrafa Follow 600 ml + adesivos) 🧡 Quer que eu te mostre como ganhar ela grátis hoje?',
  'Oii! Passando rapidinho porque acabamos de lançar a nova Garrafa Follow 600 ml (sem vidro, com tampa inox e adesivos) 🧡 Tem interesse em receber esse brinde novo no Ritual?',
];

test('Todas as 3 variações do gancho da Garrafa 600 ml (REVIEWED_FOLLOWUP) reconhecem "Sim" e enviam a oferta #teamFollow atualizada mesmo para lead que já recebeu oferta/link antigos', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const ai: AiBrain = {
    async decide() {
      throw new Error('Regra determinística deveria resolver "Sim" sem gastar IA');
    },
  };

  for (const [idx, hookText] of GARRAFA_HOOKS.entries()) {
    const repo = new InMemoryRepository(true);
    const meta = new MockMeta();
    const engine = new FunnelEngine({ config, repo, meta, ai });
    const uid = `lead_garrafa_hook_${idx}`;
    const priorStage = idx === 0 ? 'OFFER_SENT' : idx === 1 ? 'LINK_SENT' : 'WAIT_INTEREST';
    const oldAt = new Date('2026-12-18T14:00:00Z');
    const hookAt = new Date('2026-12-22T12:00:00Z');
    const replyAt = new Date('2026-12-22T12:04:00Z');
    const linkReplyAt = new Date('2026-12-22T12:06:00Z');

    await repo.upsertConversation({
      igUserId: uid,
      stage: priorStage,
      activeCampaign: 'RITUAL28',
      isBuyer: false,
      isExistingCreator: false,
      optOut: false,
      reentryCampaigns: [],
      metadata: {},
      createdAt: oldAt,
      updatedAt: oldAt,
    });
    // Simula recibo antigo já enviado em 18/12 (não deve bloquear nova oferta pós-gancho!)
    await repo.reserveSendIntent({
      idempotencyKey: `${uid}:RITUAL28:OFFER:RITUAL28`,
      igUserId: uid,
      channel: 'DM',
      stepName: 'OFFER',
      campaignCode: 'RITUAL28',
      status: 'RESERVED',
      decisionSource: 'RULE',
      renderedText: 'oferta antiga copo',
    });
    await repo.completeSendIntent(`${uid}:RITUAL28:OFFER:RITUAL28`, 'SENT', { metaMessageId: 'mid_old_offer' });
    await repo.reserveSendIntent({
      idempotencyKey: `${uid}:RITUAL28:LINK:RITUAL28`,
      igUserId: uid,
      channel: 'DM',
      stepName: 'LINK',
      campaignCode: 'RITUAL28',
      status: 'RESERVED',
      decisionSource: 'RULE',
      renderedText: 'link antigo copo',
    });
    await repo.completeSendIntent(`${uid}:RITUAL28:LINK:RITUAL28`, 'SENT', { metaMessageId: 'mid_old_link' });
    await repo.appendLedgerMessage({
      igUserId: uid,
      direction: 'OUTBOUND_BOT',
      metaMid: `mid_hook_${idx}`,
      stepName: 'REVIEWED_FOLLOWUP',
      campaignCode: 'RITUAL28',
      bodyText: hookText,
      occurredAt: hookAt,
    });

    const resOffer = await engine.processEvent({
      eventKey: `dm_sim_${idx}`,
      eventType: 'dm_inbound',
      igAccountId: config.igUserId,
      igUserId: uid,
      metaMid: `mid_in_sim_${idx}`,
      textBody: 'Sim',
      isEcho: false,
      occurredAt: replyAt,
      rawPayload: {},
    }, replyAt);

    assert.equal(resOffer.status, 'PROCESSED', `variacao ${idx} deveria enviar oferta`);
    assert.equal(meta.sent.length, 1);
    assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);
    assert.match(meta.sent[0].text, /233,92/);
    assert.match(meta.sent[0].text, /226,90 no Pix/);

    const resLink = await engine.processEvent({
      eventKey: `dm_link_${idx}`,
      eventType: 'dm_inbound',
      igAccountId: config.igUserId,
      igUserId: uid,
      metaMid: `mid_in_link_${idx}`,
      textBody: 'Quero sim, pode mandar',
      isEcho: false,
      occurredAt: linkReplyAt,
      rawPayload: {},
    }, linkReplyAt);

    assert.equal(resLink.status, 'PROCESSED', `variacao ${idx} deveria avançar para novo link`);
    assert.equal(meta.sent.length, 2);
    assert.match(meta.sent[1].text, /https:\/\/follownutrition\.com\.br\/ritual28\//);
  }
});

test('Envio visual via Instagram Web (dm_echo com foto antes ou depois + gancho da Garrafa) não dispara pausa humana de 20 min e responde "Sim" imediatamente', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Nao deveria acionar IA');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const uid = 'lead_web_echo';
  const t0 = new Date('2026-12-22T12:10:00Z');
  const t1 = new Date('2026-12-22T12:10:04Z');
  const t2 = new Date('2026-12-22T12:10:08Z');
  const tReply = new Date('2026-12-22T12:11:30Z');

  await repo.upsertConversation({
    igUserId: uid,
    stage: 'OFFER_SENT',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-17T10:00:00Z'),
    updatedAt: new Date('2026-12-17T10:00:00Z'),
  });

  // Foto enviada antes do texto (echo sem body)
  await engine.processEvent({
    eventKey: 'echo_img_before',
    eventType: 'dm_echo',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_echo_img_before',
    textBody: '',
    isEcho: true,
    occurredAt: t0,
    rawPayload: {},
  }, t0);

  // Texto do gancho enviado pelo Web visual
  const echoHook = await engine.processEvent({
    eventKey: 'echo_hook_text',
    eventType: 'dm_echo',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_echo_hook',
    textBody: GARRAFA_HOOKS[1],
    isEcho: true,
    occurredAt: t1,
    rawPayload: {},
  }, t1);
  assert.equal(echoHook.action, 'RECORD_GARRAFA_HOOK_ECHO');

  // Foto enviada depois do texto também não deve pausar
  const echoImgAfter = await engine.processEvent({
    eventKey: 'echo_img_after',
    eventType: 'dm_echo',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_echo_img_after',
    textBody: '',
    isEcho: true,
    occurredAt: t2,
    rawPayload: {},
  }, t2);
  assert.equal(echoImgAfter.action, 'RECORD_BOT_ECHO');

  const convAfterEcho = await repo.getConversation(uid);
  assert.equal(convAfterEcho?.humanPausedUntil, undefined);

  // Lead responde "Sim!" apenas 1m30 depois -> motor responde na hora!
  const res = await engine.processEvent({
    eventKey: 'in_fast_sim',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_in_fast_sim',
    textBody: 'Sim!',
    isEcho: false,
    occurredAt: tReply,
    rawPayload: {},
  }, tReply);

  assert.equal(res.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
  assert.match(meta.sent[0].text, /233,92/);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);
});

test('Lead B2C_LOJA respondendo "Sim" após gancho da Garrafa recebe oferta pública completa do Site Novo com cupom e Pix', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Nao deveria acionar IA');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const uid = 'lead_b2c_garrafa';
  const hookAt = new Date('2026-12-22T12:20:00Z');
  const replyAt = new Date('2026-12-22T12:22:00Z');

  await repo.upsertConversation({
    igUserId: uid,
    stage: 'LINK_SENT',
    activeCampaign: 'B2C_LOJA',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-18T10:00:00Z'),
    updatedAt: new Date('2026-12-18T10:00:00Z'),
  });
  await engine.processEvent({
    eventKey: 'b2c_echo_hook',
    eventType: 'dm_echo',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_b2c_hook',
    textBody: GARRAFA_HOOKS[0],
    isEcho: true,
    occurredAt: hookAt,
    rawPayload: {},
  }, hookAt);

  const res = await engine.processEvent({
    eventKey: 'b2c_in_sim',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_b2c_sim',
    textBody: 'Sim, quero!',
    isEcho: false,
    occurredAt: replyAt,
    rawPayload: {},
  }, replyAt);

  assert.equal(res.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
  assert.match(meta.sent[0].text, /follownutrition\.com\.br/);
  assert.match(meta.sent[0].text, /241,71/);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);
});

test('Comentário BRINDE no Episódio 08 (e próximos vídeos) envia oferta de 4 caixas + Garrafa 600 ml por R$241,71 no Pix com link da página de produto + resposta pública', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Regra determinística BRINDE não deve usar IA');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-22T12:15:00Z');

  // 1. Lead nova comentando "BRINDE" no Ep 08
  const res1 = await engine.processEvent({
    eventKey: 'comment:ep08_brinde_1',
    eventType: 'comment',
    igAccountId: config.igUserId,
    igUserId: 'lead_ep08_1',
    commentId: 'c_ep08_1',
    mediaId: 'm_ep08',
    textBody: 'BRINDE 🧡',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  }, now);

  assert.equal(res1.status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);
  assert.equal(meta.sent[0].kind, 'private_reply');
  assert.match(meta.sent[0].text, /4 caixas de HydroGlow/);
  assert.match(meta.sent[0].text, /Garrafa Follow 600 ml/);
  assert.match(meta.sent[0].text, /R\$241,71 no Pix/);
  assert.match(meta.sent[0].text, /BRINDE10/);
  assert.ok(meta.sent[0].text.includes(BRINDE_PRODUCT_URL));
  assert.equal(meta.sent[1].kind, 'public_reply');
  assert.equal(meta.sent[1].text, PUBLIC_COMMENT_ACK.BRINDE);

  // 2. Lead que já estava em OFFER_SENT (#TeamFollow) comenta "Quero o brinde!" em vídeo futuro -> recebe oferta sem destruir stage
  await repo.upsertConversation({
    igUserId: 'lead_ep08_existing',
    stage: 'OFFER_SENT',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: new Date('2026-12-18T10:00:00Z'),
    updatedAt: new Date('2026-12-18T10:00:00Z'),
  });
  const res2 = await engine.processEvent({
    eventKey: 'comment:ep09_brinde_2',
    eventType: 'comment',
    igAccountId: config.igUserId,
    igUserId: 'lead_ep08_existing',
    commentId: 'c_ep09_2',
    mediaId: 'm_ep09_futuro',
    textBody: 'Quero o brinde!',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  }, now);
  assert.equal(res2.status, 'PROCESSED');
  assert.equal(meta.sent.length, 4);
  const existingConv = await repo.getConversation('lead_ep08_existing');
  assert.equal(existingConv?.stage, 'OFFER_SENT');
  assert.equal(existingConv?.activeCampaign, 'RITUAL28');

  // 3. Reclamação sobre brinde quebrado NÃO dispara oferta comercial
  const resComplaint = await engine.processEvent({
    eventKey: 'comment:ep08_complaint',
    eventType: 'comment',
    igAccountId: config.igUserId,
    igUserId: 'lead_complaint',
    commentId: 'c_ep08_complaint',
    mediaId: 'm_ep08',
    textBody: 'Meu brinde veio quebrado',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  }, now);
  assert.notEqual(resComplaint.status, 'PROCESSED');
  assert.equal(meta.sent.length, 4);

  // 4. Palavra "BRINDE" no Direct (DM) também responde com a oferta
  const resDm = await engine.processEvent({
    eventKey: 'dm:brinde_1',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_dm_brinde',
    metaMid: 'mid_dm_brinde_1',
    textBody: 'brinde',
    isEcho: false,
    occurredAt: now,
    rawPayload: {},
  }, now);
  assert.equal(resDm.status, 'PROCESSED');
  assert.equal(meta.sent.length, 5);
  assert.match(meta.sent[4].text, /R\$241,71 no Pix/);

  // 5. Após 22/12 23h59 BRT, copy do gatilho BRINDE adapta automaticamente para Pós-Live
  const postLiveBrinde = renderBrindeOfferMessage(new Date('2026-12-23T12:00:00Z'));
  assert.match(postLiveBrinde, /Ritual 56 Dias/);
  assert.match(postLiveBrinde, /BRINDE10/);
  assert.doesNotMatch(postLiveBrinde, /241,71/);
});
