import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import {
  B2C_KIT_URLS,
  BRINDE_GARRAFA28_URL,
  COPO_REPLY,
  OFFICIAL_COPIES,
  PUBLIC_COMMENT_ACK,
  renderB2cStoreMessage,
  renderBrindeOfferMessage,
  renderCheckoutLinkMessage,
  renderOfferMessage,
} from '../src/config/knowledge-base.ts';
import { InMemoryRepository, type LearnedSkillSummary } from '../src/db/repository.ts';
import { PluggableAiBrain, type AiBrain } from '../src/services/ai-brain.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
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

test('renderB2cStoreMessage apresenta as 2 opções principais com Garrafa Follow de brinde e pergunta interesse na quantidade', () => {
  const b2cMsg = renderB2cStoreMessage(new Date('2026-12-23T12:00:00Z'));
  assert.match(b2cMsg, /Garrafa Follow/);
  assert.match(b2cMsg, /4 caixas.*241,71/);
  assert.match(b2cMsg, /8 caixas.*489,92/);
  assert.match(b2cMsg, /Qual quantidade/i);
  assert.doesNotMatch(b2cMsg, /https?:\/\//);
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

test('Oferta do Direct Ritual 28 (#teamFollow) e Link seguem exatamente as copys aprovadas por Miguel', async () => {
  const repo = new InMemoryRepository(true);
  const std = (await repo.getOffer('STANDARD229'))!;
  assert.equal(std.priceBrl, 233.92);
  assert.equal(std.listPriceBrl, 359.5);
  assert.match(OFFICIAL_COPIES.inviteStandard, /Como somos uma marca nova/);
  assert.match(OFFICIAL_COPIES.inviteStandard, /Garrafa Follow de brinde/);
  const offerText = renderOfferMessage(std, false);
  assert.match(offerText, /De R\$359,50 por R\$233,92, são R\$125 de desconto:/);
  assert.match(offerText, /Garrafa Follow \+ Adesivos de brinde/);
  assert.match(offerText, /garantia de 30 dias/i);
  const linkText = renderCheckoutLinkMessage(std);
  assert.match(linkText, /Esse link já está com a condição aplicada:/);
  assert.match(linkText, /https:\/\/follownutrition\.com\.br\/ritual28\//);
  assert.match(linkText, /R\$226 no Pix/);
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
    assert.match(meta.sent[0].text, /Garrafa Follow \+ Adesivos de brinde/);
    assert.match(meta.sent[0].text, /233,92/);
    assert.match(meta.sent[0].text, /R\$125 de desconto/);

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
  assert.match(meta.sent[0].text, /Garrafa Follow \+ Adesivos de brinde/);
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
  assert.match(meta.sent[0].text, /4 caixas.*241,71/);
  assert.match(meta.sent[0].text, /8 caixas.*489,92/);
  assert.match(meta.sent[0].text, /Qual quantidade/i);

  const kitReplyAt = new Date('2026-12-22T12:24:00Z');
  const resKit = await engine.processEvent({
    eventKey: 'b2c_in_kit4',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: uid,
    metaMid: 'mid_b2c_kit4',
    textBody: 'Quero o de 4 caixas',
    isEcho: false,
    occurredAt: kitReplyAt,
    rawPayload: {},
  }, kitReplyAt);
  assert.equal(resKit.action, 'SENT_B2C_STORE_LINK');
  assert.ok(meta.sent[1].text.includes(B2C_KIT_URLS['4']));
});

test('Comentário ou DM BRINDE envia oferta de 4 caixas + Garrafa Follow de brinde (/garrafa28/) por R$241,71 no Pix', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Regra determinística BRINDE não deve usar IA');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-23T14:15:00Z');

  // 1. Lead nova comentando "BRINDE"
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
  assert.match(meta.sent[0].text, /Garrafa Follow \+ Adesivos de brinde/);
  assert.match(meta.sent[0].text, /R\$241,71 no Pix/);
  assert.ok(meta.sent[0].text.includes(BRINDE_GARRAFA28_URL));
  assert.equal(meta.sent[1].kind, 'public_reply');
  assert.equal(meta.sent[1].text, PUBLIC_COMMENT_ACK.BRINDE);

  // 2. Lead que já estava em OFFER_SENT (#TeamFollow) comenta "Quero o brinde!" -> recebe oferta sem destruir stage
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

  // 4. Palavra "BRINDE" no Direct (DM) envia 4 caixas com /garrafa28/ e agenda follow-up de checkout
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
  assert.ok(meta.sent[4].text.includes(BRINDE_GARRAFA28_URL));

  // 5. Render direto pós-23/12 mantém oferta de 4 caixas com brinde (/garrafa28/)
  const postLiveBrinde = renderBrindeOfferMessage(new Date('2026-12-24T12:00:00Z'));
  assert.match(postLiveBrinde, /4 caixas/);
  assert.match(postLiveBrinde, /241,71/);
  assert.ok(postLiveBrinde.includes(BRINDE_GARRAFA28_URL));
});

test('Nova cadência acelerada de follow-ups dispara 3 toques dentro de 24h em INVITE, OFFER (com link no toque 2) e CHECKOUT', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      throw new Error('Nao deveria acionar IA');
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const runner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => false });
  // 09h00 BRT = 12h00 UTC
  const t0 = new Date('2026-12-24T12:00:00Z');
  const atMin = (m: number) => new Date(t0.getTime() + m * 60_000);

  // 1. Lead no fluxo #teamFollow: recebe convite -> 3 toques de INVITE (60m, 300m, 960m)
  await engine.processEvent({
    eventKey: 'fu3:inv',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_inv',
    metaMid: 'mid_fu_inv',
    textBody: 'RITUAL',
    isEcho: false,
    occurredAt: t0,
    rawPayload: {},
  }, t0);
  assert.equal((await runner.runOnce(atMin(60))).sent, 1);
  assert.equal((await runner.runOnce(atMin(300))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /Garrafa Follow/);
  // 16h depois de 09h BRT = 01h BRT (fora de 08h-22h30), então dispara às 08h05 BRT (23h05 após t0, ainda dentro da janela 24h!)
  assert.equal((await runner.runOnce(atMin(23 * 60 + 5))).sent, 1);

  // 2. Lead em OFFER_SENT: 3 toques (45m, 240m com link /ritual28/, 840m com gancho de 2 caixas)
  const tOfferBase = new Date('2026-12-24T11:00:00Z'); // 08h00 BRT
  const atOff = (m: number) => new Date(tOfferBase.getTime() + m * 60_000);
  await engine.processEvent({
    eventKey: 'fu3:off0',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_off',
    metaMid: 'mid_fu_off0',
    textBody: 'RITUAL',
    isEcho: false,
    occurredAt: tOfferBase,
    rawPayload: {},
  }, tOfferBase);
  await engine.processEvent({
    eventKey: 'fu3:off1',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_off',
    metaMid: 'mid_fu_off1',
    textBody: 'Sim',
    isEcho: false,
    occurredAt: atOff(1),
    rawPayload: {},
  }, atOff(1));
  assert.equal((await runner.runOnce(atOff(46))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /Quer que eu te envie o link do Ritual de 4 caixas/);
  assert.equal((await runner.runOnce(atOff(241))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/ritual28\//);
  assert.equal((await runner.runOnce(atOff(841))).sent, 1); // 22h01 BRT
  assert.match(meta.sent.at(-1)!.text, /opção menor de 2 caixas/i);

  // 3. Lead em LINK_SENT (#teamFollow): 3 toques (30m, 180m, 720m)
  const tLinkBase = new Date('2026-12-24T11:00:00Z');
  const atLk = (m: number) => new Date(tLinkBase.getTime() + m * 60_000);
  await engine.processEvent({
    eventKey: 'fu3:lk0',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_lk',
    metaMid: 'mid_fu_lk0',
    textBody: 'RITUAL',
    isEcho: false,
    occurredAt: tLinkBase,
    rawPayload: {},
  }, tLinkBase);
  await engine.processEvent({
    eventKey: 'fu3:lk1',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_lk',
    metaMid: 'mid_fu_lk1',
    textBody: 'Sim',
    isEcho: false,
    occurredAt: atLk(1),
    rawPayload: {},
  }, atLk(1));
  await engine.processEvent({
    eventKey: 'fu3:lk2',
    eventType: 'dm_inbound',
    igAccountId: config.igUserId,
    igUserId: 'lead_fu_lk',
    metaMid: 'mid_fu_lk2',
    textBody: 'Quero o link',
    isEcho: false,
    occurredAt: atLk(2),
    rawPayload: {},
  }, atLk(2));
  assert.equal((await runner.runOnce(atLk(32))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /O link abriu certinho pra você/);
  assert.equal((await runner.runOnce(atLk(182))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /Passando só pra saber se você conseguiu seguir pelo link/);
  assert.equal((await runner.runOnce(atLk(722))).sent, 1);
  assert.match(meta.sent.at(-1)!.text, /R\$226 no Pix/);
});

test('Correção de causas raiz no Direct: regras de conteúdo após oferta, "Detalhes" no Story Emoji e 10%/3% em REPLY_ONLY não ficam sem resposta', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai: AiBrain = {
    async decide() {
      return {
        action: 'REPLY_ONLY',
        replyText: 'Você ganha 10% de comissão com seu cupom e no Pix tem 3% de desconto 🧡',
        reason: 'official_pct_faq',
        intentTag: 'faq_geral',
        estimatedCostBrl: 0.001,
        provider: 'gemini',
      };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const t0 = new Date('2026-12-24T12:00:00Z');
  const at = (s: number) => new Date(t0.getTime() + s * 1000);

  // 1. Pergunta "quais são as regras de conteudo?" após oferta responde deterministicamente sem cair em unverified_free_reply
  await engine.processEvent({
    eventKey: 'rc:1', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'lead_regras',
    metaMid: 'm_rc_1', textBody: 'RITUAL', isEcho: false, occurredAt: t0, rawPayload: {},
  }, t0);
  await engine.processEvent({
    eventKey: 'rc:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'lead_regras',
    metaMid: 'm_rc_2', textBody: 'Sim', isEcho: false, occurredAt: at(5), rawPayload: {},
  }, at(5));
  const rRules = await engine.processEvent({
    eventKey: 'rc:3', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'lead_regras',
    metaMid: 'm_rc_3', textBody: 'quais são as regras de conteudo?', isEcho: false, occurredAt: at(10), rawPayload: {},
  }, at(10));
  assert.equal(rRules.action, 'SENT_FAQ_CREATOR_REFILL');
  assert.match(meta.sent.at(-1)!.text, /2 conteúdos distintos em collab/);

  // 2. REPLY_ONLY da IA citando 10% ou 3% oficiais é entregue (não fica retido em unverified_free_reply)
  const rPct = await engine.processEvent({
    eventKey: 'rc:4', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'lead_regras',
    metaMid: 'm_rc_4', textBody: 'Tem alguma vantagem adicional no programa?', isEcho: false, occurredAt: at(15), rawPayload: {},
  }, at(15));
  assert.equal(rPct.action, 'SENT_AI_REPLY');
  assert.match(meta.sent.at(-1)!.text, /10%.*3%/);

  // 3. "Detalhes" após gancho do Story Emoji 23/12 envia imediatamente o link /garrafa28/
  const tStory = new Date('2026-12-23T20:00:00Z');
  await engine.processEvent({
    eventKey: 'se_det:1', eventType: 'story_reply', igAccountId: config.igUserId, igUserId: 'lead_se_det',
    metaMid: 'm_se_1', textBody: '🧡', isEcho: false, occurredAt: tStory, rawPayload: {},
  }, tStory);
  const rDet = await engine.processEvent({
    eventKey: 'se_det:2', eventType: 'dm_inbound', igAccountId: config.igUserId, igUserId: 'lead_se_det',
    metaMid: 'm_se_2', textBody: 'Detalhes', isEcho: false, occurredAt: new Date(tStory.getTime() + 60_000), rawPayload: {},
  }, new Date(tStory.getTime() + 60_000));
  assert.equal(rDet.action, 'SENT_STORY_EMOJI_2312_LINK');
  assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/garrafa28\//);
});
