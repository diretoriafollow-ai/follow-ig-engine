import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { buildServer } from '../src/server.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import {
  MetaGraphClient,
  type MetaClient,
  type MetaSendResult,
  type NativeDirectMessage,
  parseMetaWebhookPayload,
} from '../src/services/meta-client.ts';
import { type AlertTransport, OpsAlertMonitor } from '../src/services/ops-alerts.ts';
import { HumanPauseResumer } from '../src/services/pause-resumer.ts';
import type { NormalizedEvent } from '../src/types.ts';

class MockMeta implements MetaClient {
  sent: Array<{ target: string; text: string; messageId: string }> = [];
  nextResult?: MetaSendResult;
  directHistory?: NativeDirectMessage[];

  async sendDirectMessage(target: string, text: string): Promise<MetaSendResult> {
    if (this.nextResult) {
      const r = this.nextResult;
      this.nextResult = undefined;
      return r;
    }
    const messageId = `mid_prof_${this.sent.length + 1}`;
    this.sent.push({ target, text, messageId });
    return { ok: true, messageId };
  }
  async sendPrivateReplyToComment() {
    return { ok: true, messageId: 'pr_1' };
  }
  async sendPublicCommentReply() {
    return { ok: true, messageId: 'pub_1' };
  }
  async fetchDirectHistory() {
    return this.directHistory;
  }
  async verifyRitualReel() {
    return 'ritual_cta_missing' as const;
  }
}

class ConfigurableAi implements AiBrain {
  calls = 0;
  nextDecision: Awaited<ReturnType<AiBrain['decide']>> = {
    action: 'REPLY_ONLY',
    replyText: 'Resposta contextual padrão 🧡',
    reason: 'test',
    intentTag: 'general',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  async decide() {
    this.calls += 1;
    return this.nextDecision;
  }
}

function ev(partial: Partial<NormalizedEvent> & { igUserId: string }): NormalizedEvent {
  const now = new Date('2026-12-09T15:00:00Z');
  return {
    eventKey: partial.eventKey || `ev:${Math.random()}`,
    eventType: partial.eventType || 'dm_inbound',
    igAccountId: 'ig_follow_official',
    igUserId: partial.igUserId,
    metaMid: partial.metaMid || `mid_${Math.random()}`,
    replyToMid: partial.replyToMid,
    textBody: partial.textBody ?? '',
    isEcho: partial.isEcho ?? false,
    isImageOnly: partial.isImageOnly,
    isMediaOnly: partial.isMediaOnly,
    signedMetaWebhook: partial.signedMetaWebhook,
    instagramShares: partial.instagramShares,
    directReview: partial.directReview,
    occurredAt: partial.occurredAt || now,
    rawPayload: {},
  };
}

function harness(envOverrides: Record<string, string> = {}) {
  const config = loadConfig({
    ENGINE_MODE: 'LIVE',
    AI_PROVIDER: 'gemini',
    IG_USER_ID: 'ig_follow_official',
    ...envOverrides,
  });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const ai = new ConfigurableAi();
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-09T15:00:00Z');
  return { config, repo, meta, ai, engine, now };
}

test('Convites livres gerados pela IA (AI_CREATOR_INTEREST) liberam oferta ao receber aceite natural', async () => {
  const { engine, repo, meta, now } = harness();
  const realCases = [
    ['u1', 'Para garantir o seu Ritual 28 Dias com o nosso convite especial, me confirma se você tem interesse em fazer parte do nosso time de creators, tá bom?', 'Tenho interesse sim!!'],
    ['u2', 'Você entra pro #teamFollow com seu cupom. Posso te mandar os detalhes da condição?', 'Pode sim'],
    ['u3', 'Para entrar no #teamFollow, o primeiro passo é o Ritual de 28 dias. Posso te enviar as condições especiais?', 'Claro pode sim 🥰'],
    ['u4', 'Vou te explicar certinho como funciona o #teamFollow e a nossa condição especial para o Ritual de 28 dias, tá bom?', 'Siim'],
    ['u5', 'Tem interesse em entrar pro #teamFollow?', 'Tenho'],
    ['u6', 'Quer conferir a condição para entrar no #teamFollow?', 'Sim'],
    ['u7', 'A porta de entrada do #teamFollow é o Ritual 28 Dias. Te envio os detalhes?', 'Siimm'],
    ['u8', 'No #teamFollow você ganha comissão. Quer que te mande os detalhes e as condições?', 'Sim claro'],
    ['u9', 'No nosso modelo você garante o Ritual de 28 dias. Vou te enviar a condição especial por aqui, tá bom?', 'Ok'],
    ['u10', 'Posso te passar como funciona a condição especial do Ritual para você conhecer o HydroGlow?', 'Pode sim'],
  ] as const;

  for (const [igUserId, aiPrompt, leadReply] of realCases) {
    await repo.upsertConversation({
      igUserId,
      stage: 'NEW',
      activeCampaign: 'RITUAL28',
      isBuyer: false,
      isExistingCreator: false,
      optOut: false,
      reentryCampaigns: [],
      metadata: { coldHydrated: true },
      createdAt: now,
      updatedAt: now,
    });
    await repo.appendLedgerMessage({
      igUserId,
      direction: 'OUTBOUND_BOT',
      metaMid: `ai_prompt_${igUserId}`,
      stepName: 'AI_CREATOR_INTEREST',
      campaignCode: 'RITUAL28',
      bodyText: aiPrompt,
      occurredAt: now,
    });
    const t1 = new Date(now.getTime() + 5_000);
    const res = await engine.processEvent(ev({ igUserId, textBody: leadReply, occurredAt: t1 }), t1);
    assert.equal(res.action, 'SENT_OFFER', `Esperava SENT_OFFER para ${igUserId} ("${leadReply}")`);
    assert.match(meta.sent.at(-1)!.text, /233,92/);
  }
});

test('Respostas reais ao FOLLOWUP_OFFER ("Sim ficou", "Ficou sim", "Qual seria a opção?", "valor pesado") disparam Downsell 2 caixas', async () => {
  const { engine, repo, meta, now } = harness();
  const replies = [
    'Sim ficou',
    'Ficou sim',
    'Qual seria a opção?',
    'Sim, me manda as outras opções por favor',
    'Achei alto nesse momento, quero ver outras opções',
    'Oie... TD bem? Realmente as 4 caixas ficaram num valor pesado pra mim',
  ];

  for (const [idx, reply] of replies.entries()) {
    const igUserId = `ds_real_${idx}`;
    const at = (s: number) => new Date(now.getTime() + s * 1000);
    await engine.processEvent(ev({ igUserId, textBody: 'RITUAL', occurredAt: at(0) }), at(0));
    await engine.processEvent(ev({ igUserId, textBody: 'Sim', occurredAt: at(1) }), at(1));
    await repo.appendLedgerMessage({
      igUserId,
      direction: 'OUTBOUND_BOT',
      metaMid: `fu_offer_${idx}`,
      stepName: 'FOLLOWUP_OFFER',
      campaignCode: 'RITUAL28',
      bodyText: OFFICIAL_COPIES.followupOffer,
      occurredAt: at(2),
    });
    const res = await engine.processEvent(ev({ igUserId, textBody: reply, occurredAt: at(3) }), at(3));
    assert.equal(res.action, 'SENT_DOWNSELL', `Falhou para "${reply}"`);
    assert.match(meta.sent.at(-1)!.text, /119,00/);
    assert.match(meta.sent.at(-1)!.text, /não inclui os brindes, mas podem ser adquiridos à parte/i);
  }
});

test('IA reativada avança oferta, link pós-FAQ, downsell em 3 passos e B2C sem cair em commercial_context_unproven', async () => {
  const { engine, repo, meta, ai, now } = harness();
  const igUserId = 'ai_flow_lead';
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  // 1. Convite -> aceite em linguagem livre via IA ("Sim pode, eu só vi na internet e fiquei curiosa")
  await engine.processEvent(ev({ igUserId, textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  ai.nextDecision = {
    action: 'SEND_OFFER',
    reason: 'natural_acceptance',
    intentTag: 'accept_invite',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rOffer = await engine.processEvent(
    ev({ igUserId, textBody: 'Sim pode, eu só vi na internet e fiquei curiosa', occurredAt: at(2) }),
    at(2),
  );
  assert.equal(rOffer.action, 'SENT_OFFER');

  // 2. Dúvida sobre parcelamento com menção a R$229,90 em REPLY_ONLY (não pode ser bloqueado por CREATOR_SALES_TEXT!)
  ai.nextDecision = {
    action: 'REPLY_ONLY',
    replyText: 'Os R$229,90 podem ser parcelados em até 2x sem juros no cartão ou com 3% de desconto no Pix 🧡',
    reason: 'installment_faq',
    intentTag: 'duvida_pagamento',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rFaq = await engine.processEvent(
    ev({ igUserId, textBody: 'Como fica o parcelamento?', occurredAt: at(4) }),
    at(4),
  );
  assert.equal(rFaq.status, 'PROCESSED');
  assert.match(meta.sent.at(-1)!.text, /2x sem juros/);

  // 3. Pedido natural de link após FAQ ("Qual o link pra comprar amiga?") -> envia LINK validado!
  const rLink = await engine.processEvent(
    ev({ igUserId, textBody: 'Qual o link pra comprar amiga?', occurredAt: at(6) }),
    at(6),
  );
  assert.equal(rLink.action, 'SENT_LINK');
  assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/ritual28\//);

  // 4. Downsell via IA + aceite livre do downsell ("Faz sim!") -> 3 passos preservados
  const dsUser = 'ai_downsell_lead';
  await engine.processEvent(ev({ igUserId: dsUser, textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  await engine.processEvent(ev({ igUserId: dsUser, textBody: 'Bom diaa, Camille! Pode passar os detalhes sim, por favor!', occurredAt: at(2) }), at(2));
  assert.match(meta.sent.at(-1)!.text, /233,92/);
  ai.nextDecision = {
    action: 'SEND_DOWNSELL',
    reason: 'budget_constraint',
    intentTag: 'objection_price',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rDs = await engine.processEvent(
    ev({ igUserId: dsUser, textBody: 'Esse mês estou apertada com contas, teria algo menor?', occurredAt: at(4) }),
    at(4),
  );
  assert.equal(rDs.action, 'SENT_DOWNSELL');
  const rDsInvite = await engine.processEvent(
    ev({ igUserId: dsUser, textBody: 'Faz sim!', occurredAt: at(6) }),
    at(6),
  );
  assert.equal(rDsInvite.action, 'SENT_DOWNSELL_LINK_INVITE');
  ai.nextDecision = {
    action: 'SEND_DOWNSELL_LINK',
    reason: 'wants_2box_link',
    intentTag: 'accept_downsell',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rDsLink = await engine.processEvent(
    ev({ igUserId: dsUser, textBody: 'Adoraria, pode me mandar esse de duas caixas sim', occurredAt: at(8) }),
    at(8),
  );
  assert.equal(rDsLink.action, 'SENT_DOWNSELL_LINK');
  assert.match(meta.sent.at(-1)!.text, /promocode=RITUAL2/);

  // 5. Lead em WAIT_INTEREST esclarece em linguagem livre que não grava conteúdo -> IA SEND_B2C_STORE funciona!
  const b2cSwitch = 'wait_to_b2c';
  await engine.processEvent(ev({ igUserId: b2cSwitch, textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  ai.nextDecision = {
    action: 'SEND_B2C_STORE',
    reason: 'personal_use_detected',
    intentTag: 'b2c_switch',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rB2c = await engine.processEvent(
    ev({ igUserId: b2cSwitch, textBody: 'Sou tímida com câmera, queria só experimentar tomando em casa', occurredAt: at(3) }),
    at(3),
  );
  assert.equal(rB2c.action, 'SENT_B2C_OPTIONS');
  assert.equal((await repo.getConversation(b2cSwitch))?.activeCampaign, 'B2C_LOJA');
});

test('Erro transitório da IA retorna retryable sem corromper stage para HUMAN_PAUSED e emojis soltos não acionam IA', async () => {
  const { engine, repo, ai, now } = harness();
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  await engine.processEvent(ev({ igUserId: 'err_lead', textBody: 'RITUAL', occurredAt: at(0) }), at(0));

  // Emoji não listado anteriormente (🫶, 🥹, 🤍) -> silêncio limpo, zero chamadas à IA
  for (const emoji of ['🫶', '🥹', '🤍', '🙌']) {
    const rEmoji = await engine.processEvent(ev({ igUserId: 'err_lead', textBody: emoji, occurredAt: at(2) }), at(2));
    assert.equal(rEmoji.reason, 'silent_acknowledgment');
  }
  assert.equal(ai.calls, 0);

  // Falha transitória da Gemini -> retryable: true, mantém WAIT_INTEREST (zero estado zumbi!)
  ai.nextDecision = {
    action: 'HANDOFF_HUMAN',
    reason: 'gemini_error:503 UNAVAILABLE',
    intentTag: 'ai_error',
    estimatedCostBrl: 0,
    provider: 'fallback',
    transientError: true,
    errorDetail: '503 UNAVAILABLE',
  };
  const rErr = await engine.processEvent(
    ev({ igUserId: 'err_lead', textBody: 'Vocês entregam em Portugal?', occurredAt: at(4) }),
    at(4),
  );
  assert.equal(rErr.status, 'HELD');
  assert.equal(rErr.retryable, true);
  const conv = await repo.getConversation('err_lead');
  assert.equal(conv?.stage, 'WAIT_INTEREST');
  assert.equal(conv?.holdReason, undefined);
});

test('Rajada de mensagens: coalesce do turno e mensagem enviada durante latência do bot NÃO são descartadas', async () => {
  const { engine, meta, ai, now } = harness();
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  // Caso A: lead manda "Oii" em t=0s, bot responde em t=4s; lead mandou pergunta em t=2s (durante a latência!)
  const r1 = await engine.processEvent(ev({ igUserId: 'burst_latency', textBody: 'Oii', occurredAt: at(0) }), at(4));
  assert.equal(r1.action, 'SENT_GREETING');
  ai.nextDecision = {
    action: 'REPLY_ONLY',
    replyText: 'O HydroGlow tem sabor Morango com Lichia e zero açúcar 🧡',
    reason: 'product_faq',
    intentTag: 'duvida_sabor',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const r2 = await engine.processEvent(
    ev({ igUserId: 'burst_latency', textBody: 'Qual o sabor do produto?', occurredAt: at(2) }),
    at(5),
  );
  assert.equal(r2.status, 'PROCESSED');
  assert.match(meta.sent.at(-1)!.text, /Morango com Lichia/);

  // Caso B: debounce coalesced ("Ainda nao conheço" + "Pode sim") após convite
  await engine.processEvent(ev({ igUserId: 'burst_coalesce', textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  await engine.recordCoalescedInbound(
    ev({ igUserId: 'burst_coalesce', metaMid: 'm_c1', textBody: 'Ainda nao conheço', occurredAt: at(2) }),
    at(2),
  );
  ai.nextDecision = {
    action: 'SEND_OFFER',
    reason: 'combined_burst_accept',
    intentTag: 'accept_invite',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rMerged = await engine.processEvent(
    ev({ igUserId: 'burst_coalesce', metaMid: 'm_c2', textBody: 'Pode sim', occurredAt: at(3) }),
    at(5),
  );
  assert.equal(rMerged.action, 'SENT_OFFER');
});

test('HumanPauseResumer retoma automaticamente após 20 min quando a equipe não respondeu e respeita resposta humana', async () => {
  const { config, engine, repo, meta, now } = harness();
  const resumer = new HumanPauseResumer({ config, repo, meta, engine });
  const atMin = (m: number) => new Date(now.getTime() + m * 60_000);

  // Lead recebe convite, humano envia msg (pausa 20 min), lead responde "Pode sim" durante a pausa (fica retido)
  await engine.processEvent(ev({ igUserId: 'lead_resume', textBody: 'RITUAL', occurredAt: atMin(0) }), atMin(0));
  const inviteMid = meta.sent[0].messageId;
  await engine.processEvent(
    ev({
      igUserId: 'lead_resume',
      eventType: 'dm_echo',
      isEcho: true,
      metaMid: 'human_mid_1',
      textBody: 'Oi! Já te respondo rapidinho',
      occurredAt: atMin(1),
    }),
    atMin(1),
  );
  const duringPause = await engine.processEvent(
    ev({ igUserId: 'lead_resume', metaMid: 'lead_mid_pause', textBody: 'Pode sim', replyToMid: inviteMid, occurredAt: atMin(2) }),
    atMin(2),
  );
  assert.equal(duringPause.reason, 'human_pause_active');

  // Antes de 20 min (aos 15 min) -> não retoma
  const before = await resumer.runOnce(atMin(15));
  assert.equal(before.resumed, 0);

  // Após 25 min, conferindo histórico oficial na Meta: última msg ainda é do lead -> retoma e envia oferta!
  meta.directHistory = [
    { id: 'lead_mid_pause', fromId: 'lead_resume', text: 'Pode sim', createdAt: atMin(2), replyToMid: inviteMid },
    { id: 'human_mid_1', fromId: config.igUserId, text: 'Oi! Já te respondo rapidinho', createdAt: atMin(1) },
    { id: inviteMid, fromId: config.igUserId, text: OFFICIAL_COPIES.inviteStandard, createdAt: atMin(0) },
  ];
  const after = await resumer.runOnce(atMin(25));
  assert.equal(after.checked, 1);
  assert.equal(after.resumed, 1);
  assert.match(meta.sent.at(-1)!.text, /233,92/);

  // Segunda passagem -> zero duplicação
  const second = await resumer.runOnce(atMin(26));
  assert.equal(second.resumed, 0);
});

test('Erro 429 da Meta é retentável sem queimar idempotency_key e Reel com texto faz fallback seguro', async () => {
  const { engine, meta, ai, now } = harness();
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  // 1. Rate-limit 429 na oferta -> FAILED + retryable: true; na tentativa seguinte reabre e envia!
  await engine.processEvent(ev({ igUserId: 'retry_meta', textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  meta.nextResult = { ok: false, uncertain: false, errorCode: '429', errorMessage: 'Rate limited' };
  const rFail = await engine.processEvent(ev({ igUserId: 'retry_meta', textBody: 'Sim', occurredAt: at(2) }), at(2));
  assert.equal(rFail.status, 'HELD');
  assert.equal(rFail.retryable, true);

  const rOk = await engine.processEvent(ev({ igUserId: 'retry_meta', textBody: 'Sim', occurredAt: at(3) }), at(3));
  assert.equal(rOk.action, 'SENT_OFFER');

  // 2. Reel com pergunta de rótulo responde só pelo texto aprovado.
  ai.nextDecision = {
    action: 'REPLY_ONLY',
    replyText: 'O HydroGlow tem sabor Morango com Lichia 🧡',
    reason: 'reel_with_question',
    intentTag: 'duvida_sabor',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rReelText = await engine.processEvent(
    ev({
      igUserId: 'reel_plus_text',
      eventType: 'reel_share',
      signedMetaWebhook: true,
      instagramShares: [{ mediaId: '999999999999' }],
      textBody: 'Qual é o sabor desse produto?',
      occurredAt: at(5),
    }),
    at(5),
  );
  assert.equal(rReelText.status, 'PROCESSED');
  assert.match(meta.sent.at(-1)!.text, /Morango com Lichia/);
});

test('rótulo responde sobre taurina, preparo e dose sem IA ou oferta e põe uso contínuo na fila humana', async () => {
  const { engine,repo,meta,ai,now } = harness();
  const at = (s:number) => new Date(now.getTime()+s*1000);
  const turn = (s:number,textBody:string) => engine.processEvent(ev({igUserId:'label-fixture',metaMid:'label-'+s,
    textBody,occurredAt:at(s)}),at(s));
  await turn(1,'O HydroGlow não contém taurina mesmo? Pode me mandar o link também?');
  assert.equal(meta.sent.at(-1)?.text,'O HydroGlow Strawberry Lychee não contém taurina.');
  assert.doesNotMatch(meta.sent.at(-1)!.text,/https?:\/\//);
  await turn(2,'Como preparo o sachê?');
  assert.match(meta.sent.at(-1)!.text,/250 a 300 mL/);
  await turn(3,'Qual a dose diária?');
  assert.match(meta.sent.at(-1)!.text,/1 dose ao dia para adultos a partir de 19 anos/);
  await turn(4,'E aquela parte de energia para o dia a dia?');
  assert.match(meta.sent.at(-1)!.text,/não indica efeito estimulante/);
  assert.equal((await turn(5,'O uso é contínuo?')).reason,'health_sensitive');
  assert.equal((await turn(6,'Posso tomar junto com meu remédio? E quero o link.')).status,'HELD');
  assert.equal((await repo.getConversation('label-fixture'))?.holdReason,'health_sensitive');
  assert.equal(meta.sent.length,4);
  assert.equal(ai.calls,0);
});

test('nenhum texto livre de fórmula, tratamento ou alegação chega ao transporte', async () => {
  const {engine,repo,meta,ai,now} = harness();
  const drafts = [
    'Tem taurina para dar energia, e o uso contínuo mantém os resultados. Quer o link?',
    'Use o HydroGlow como tratamento para melhorar a concentração.',
    'Extrato de banaba, lótus e pectina.',
  ];
  for (const [i,replyText] of drafts.entries()) {
    ai.nextDecision = {action:'REPLY_ONLY',intentTag:'faq_geral',reason:'fixture',estimatedCostBrl:0,provider:'gemini',replyText};
    const outcome = await engine.processEvent(ev({igUserId:'generated-fixture-'+i,metaMid:'draft-'+i,
      textBody:'Queria saber mais sobre o perfil',occurredAt:now}),now);
    assert.equal(outcome.status,'HELD');
  }
  const unknown = await engine.processEvent(ev({igUserId:'unknown-label',metaMid:'unknown-label-mid',
    textBody:'Tem extrato de banaba? Quero comprar.',occurredAt:now}),now);
  assert.equal(unknown.reason,'health_sensitive');
  assert.equal((await repo.getConversation('unknown-label'))?.holdReason,'health_sensitive');
  assert.equal(meta.sent.length,0);
});

test('explicação do produto ("Me explicas sobrevo produto" ou rascunho amplo da IA com zero açúcar) traz valor completo sem cair em "O rótulo informa" e mantém o avanço pro link', async () => {
  const { engine, meta, ai, now } = harness();
  const at = (s: number) => new Date(now.getTime() + s * 1000);
  const uid = 'lead_explain_product_value';

  // 1. Lead recebe convite -> aceita -> recebe oferta -> pede "Me explicas sobrevo produto"
  await engine.processEvent(ev({ igUserId: uid, metaMid: 'ep_1', textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  await engine.processEvent(ev({ igUserId: uid, metaMid: 'ep_2', textBody: 'Pode', occurredAt: at(5) }), at(5));
  const rExplain = await engine.processEvent(
    ev({ igUserId: uid, metaMid: 'ep_3', textBody: 'Me explicas sobrevo produto', occurredAt: at(10) }),
    at(10),
  );
  assert.equal(rExplain.status, 'PROCESSED');
  assert.equal(rExplain.action, 'SENT_FAQ_EXPLORE');
  const explainText = meta.sent.at(-1)!.text;
  assert.doesNotMatch(explainText, /O rótulo informa/i);
  assert.match(explainText, /colágeno hidrolisado/i);
  assert.match(explainText, /eletrólitos balanceados/i);
  assert.match(explainText, /Morango com Lichia/i);
  assert.match(explainText, /Hidratação de dentro pra fora/i);
  assert.match(explainText, /zero açúcar, sem lactose e sem glúten/i);
  assert.equal(ai.calls, 0);

  // 2. Depois da explicação, lead diz "Sim, manda o link" -> envia link do Ritual normalmente!
  const rLink = await engine.processEvent(
    ev({ igUserId: uid, metaMid: 'ep_4', textBody: 'Sim, manda o link', occurredAt: at(20) }),
    at(20),
  );
  assert.equal(rLink.status, 'PROCESSED');
  assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/ritual28\//);

  // 3. Mesmo quando passa pela IA com explicação ampla citando zero açúcar + colágeno + eletrólitos, NUNCA reduz para nutrition ("52 kcal")
  const uidAi = 'lead_ai_explain_overview';
  ai.nextDecision = {
    action: 'REPLY_ONLY',
    intentTag: 'faq_produto',
    reason: 'explicacao_ampla',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
    replyText:
      'O HydroGlow reúne colágeno hidrolisado, eletrólitos, vitamina C e biotina no sabor Morango com Lichia, zero açúcar e sem glúten nem lactose.',
  };
  const rAi = await engine.processEvent(
    ev({ igUserId: uidAi, metaMid: 'ep_ai_1', textBody: 'Me fala melhor desse suplemento de vocês', occurredAt: at(30) }),
    at(30),
  );
  assert.equal(rAi.status, 'PROCESSED');
  assert.equal(rAi.action, 'SENT_FAQ_LABEL_OVERVIEW');
  const aiOut = meta.sent.at(-1)!.text;
  assert.doesNotMatch(aiOut, /O rótulo informa/i);
  assert.match(aiOut, /eletrólitos balanceados/i);
  assert.match(aiOut, /zero açúcar, sem lactose e sem glúten/i);

  // 4. Typo "O que é esse hudroglow" responde com explicação completa de valor, e pitch de creator com "foco em treino" NÃO dispara falso rótulo de efeito estimulante
  const rTypo = await engine.processEvent(
    ev({ igUserId: 'lead_typo_hudro', metaMid: 'ep_typo_1', textBody: 'O que é esse hudroglow', occurredAt: at(40) }),
    at(40),
  );
  assert.equal(rTypo.action, 'SENT_FAQ_EXPLORE');
  assert.match(meta.sent.at(-1)!.text, /Hidratação de dentro pra fora/i);

  ai.nextDecision = {
    action: 'SEND_INVITE',
    intentTag: 'creator_pitch',
    reason: 'parceria_creator',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rPitch = await engine.processEvent(
    ev({
      igUserId: 'lead_creator_foco',
      metaMid: 'ep_pitch_1',
      textBody: 'Olá! Sou criadora UGC com foco em treino e rotina saudável, ajudo mulheres e gostaria de apresentar meu perfil para parceria.',
      occurredAt: at(50),
    }),
    at(50),
  );
  assert.notEqual(rPitch.action, 'SENT_FAQ_LABEL_STIMULATION');
  assert.equal(rPitch.action, 'SENT_INVITE');
});

test('verifyRitualReel percorre o acervo além de 500 posts e confere autoria fora do cache', async (t) => {
  const laterFeed = '180000000000100';
  const individualOwn = '180000000000101';
  const individualForeign = '180000000000102';
  const pages: string[] = [];
  const individualReads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'graph.instagram.com');
    if (url.pathname === '/v27.0/me/media') {
      const after = url.searchParams.get('after') ?? '0';
      pages.push(after);
      assert.equal(url.searchParams.get('limit'), '100');
      return Number(after) < 6
        ? Response.json({ data: Array.from({length: 100}, (_, i) => ({ id: String(181000000000000 + Number(after) * 100 + i), caption: '' })),
          paging: { next: 'https://example.test/must-not-follow', cursors: { after: String(Number(after) + 1) } } })
        : Response.json({ data: [{ id: laterFeed, media_product_type: 'FEED', media_type: 'VIDEO',
          caption: 'Segue a nossa página', permalink: 'https://www.instagram.com/follownutrition.br/p/LaterFeed/' }] });
    }
    const id = url.pathname.split('/').at(-1)!;
    individualReads.push(id);
    assert.equal(url.searchParams.get('fields'), 'id,username,caption,media_type,media_product_type,permalink');
    if (id === individualOwn) return Response.json({ id, username: 'FollowNutrition.br', caption: '', permalink: 'https://instagram.com/reel/FromAd' });
    return Response.json({ id, username: 'other_creator', caption: 'Comente RITUAL.' });
  });
  const client = new MetaGraphClient({ igUserId: 'ig_follow_official', graphVersion: 'v27.0', accessToken: 'fixture' });
  assert.equal(await client.verifyRitualReel([{ permalink: 'LaterFeed' }]), 'verified');
  assert.equal(await client.verifyRitualReel([{ mediaId: individualForeign }]), 'media_not_owned_or_not_reel');
  assert.equal(await client.verifyRitualReel([{ mediaId: individualOwn, permalink: 'wrong' }]), 'media_not_owned_or_not_reel');
  assert.equal(await client.verifyRitualReel([{ mediaId: individualOwn, permalink: 'FromAd' }]), 'verified');
  assert.equal(await client.verifyRitualReel([{ mediaId: individualOwn }]), 'verified');
  assert.deepEqual(pages, ['0', '1', '2', '3', '4', '5', '6']);
  assert.deepEqual(individualReads, [individualForeign, individualOwn, individualOwn]);
});

test('Referência nativa usa shares{id,link}, confere MID/autor e rejeita Story e tipos impróprios', async (t) => {
  const goodMid = 'native_fixture_mid';
  const from = 'native_sender';
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    assert.equal(url.searchParams.get('fields'), 'id,from,shares{id,link}');
    const result = {
      id: goodMid, from: { id: from },
      shares: { data: [
        { link: 'https://instagram.com/reel/OwnShortcode/' },
        { id: '180000000000123', type: 'ig_post', url: 'https://instagram.com/p/AnotherShortcode/' },
        { id: '180000000000124', link: 'https://instagram.com/stories/follow/999/' },
        { id: '180000000000125', type: 'story', link: 'https://instagram.com/reel/No/' },
      ] },
    };
    return Response.json(result);
  });
  const client = new MetaGraphClient({ igUserId: 'ig_follow_official', graphVersion: 'v27.0', accessToken: 'fixture' });
  assert.deepEqual(await client.fetchDirectShareReferences(goodMid, from), [
    { mediaId: undefined, permalink: 'OwnShortcode' },
    { mediaId: '180000000000123', permalink: 'AnotherShortcode' },
  ]);
  assert.deepEqual(await client.fetchDirectShareReferences('different_mid', from), []);
  assert.deepEqual(await client.fetchDirectShareReferences(goodMid, 'different_sender'), []);
});

test('verifyRitualReel aceita legendas NATAL e COPO com partilha permitida', async (t) => {
  const rows = [
    { id: '180000000000010', media_product_type: 'REELS', caption: 'Quer seu copo grátis? Comente NATAL aqui 👇' },
    { id: '180000000000011', media_product_type: 'REELS', caption: 'Mande COPO nos comentários para receber o convite!' },
    { id: '180000000000012', media_product_type: 'REELS', caption: 'Não comente NATAL aqui.' },
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data: rows }));
  const client = new MetaGraphClient({ igUserId: 'ig_follow_official', graphVersion: 'v22.0', accessToken: 'fixture' });
  assert.equal(await client.verifyRitualReel([{ mediaId: '180000000000010' }]), 'verified');
  assert.equal(await client.verifyRitualReel([{ mediaId: '180000000000011' }]), 'verified');
  assert.equal(await client.verifyRitualReel([{ mediaId: '180000000000012' }]), 'ritual_cta_missing');
});

test('A rota autenticada da revisão mantém o recorte Reel separado e devolve a ação do consumidor', async (t) => {
  const { config, repo, engine, meta, now } = harness({ DASHBOARD_API_KEY: 'fixture_dash' });
  const igUserId = '180000000000456', latestMid = 'reviewed_reel_fixture';
  meta.directHistory = [{ id: latestMid, fromId: igUserId, text: 'RITUAL', createdAt: now }];
  const queued: NormalizedEvent[] = [];
  const app = buildServer({ config, repo, queue: {
    async enqueueEvent(event) {
      queued.push(event);
      const outcome = await engine.processEvent(event, now);
      await repo.markRawEventStatus(event.eventKey, 'PROCESSED', { reviewOutcome: outcome.action ?? outcome.reason });
      return { queue: 'P4_FOLLOWUP', jobId: event.eventKey };
    },
    async getQueueCounts() { return {} as Awaited<ReturnType<QueueDispatcher['getQueueCounts']>>; },
    async close() {},
  } });
  t.after(() => app.close());
  const body = { entries: [{ igUserId, latestMid, action: 'resume', scope: 'reel_share' }] };
  const url = '/api/dashboard/reviewed-direct';
  assert.equal((await app.inject({ method: 'POST', url, payload: body })).statusCode, 401);
  const headers = { 'x-dashboard-key': 'fixture_dash' };
  assert.equal((await app.inject({ method: 'POST', url, headers, payload:
    { entries: [{ ...body.entries[0], action: 'reply', text: 'Oi' }] } })).statusCode, 400);
  const review = await app.inject({ method: 'POST', url, headers, payload: body });
  assert.equal(review.statusCode, 200);
  assert.equal(queued[0].eventType, 'reel_share');
  const status = await app.inject({ method: 'POST', url: url + '/status', headers, payload: { jobs: review.json().jobs } });
  assert.equal(status.json().items[0].outcome, 'review_share_reference_unproven');
  assert.equal(meta.sent.length, 0);
});

test('Imagem/print em LINK_SENT sinaliza triagem sem destruir stage, e /diagnostics + /release-hold + alertas funcionam', async (t) => {
  const { config, engine, repo, meta, now } = harness({ DASHBOARD_API_KEY: 'secret_dash' });
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  await engine.processEvent(ev({ igUserId: 'img_lead', textBody: 'RITUAL', occurredAt: at(0) }), at(0));
  await engine.processEvent(ev({ igUserId: 'img_lead', textBody: 'Sim', occurredAt: at(1) }), at(1));
  await engine.processEvent(ev({ igUserId: 'img_lead', textBody: 'Ok', occurredAt: at(2) }), at(2));

  // Lead envia print de comprovante sem texto
  const [imgEv] = parseMetaWebhookPayload({
    entry: [{
      id: 'ig_follow_official',
      messaging: [{
        sender: { id: 'img_lead' },
        recipient: { id: 'ig_follow_official' },
        timestamp: at(3).getTime(),
        message: { mid: 'mid_img_1', attachments: [{ type: 'image', payload: { url: 'https://cdn/pix.jpg' } }] },
      }],
    }],
  });
  assert.equal(imgEv.isImageOnly, true);
  const rImg = await engine.processEvent(imgEv, at(3));
  assert.equal(rImg.status, 'HELD');
  assert.equal(rImg.reason, 'media_attachment_in_checkout_stage');
  assert.equal((await repo.getConversation('img_lead'))?.stage, 'LINK_SENT');

  // Se logo depois a pessoa digita "Acabei de pagar!", ainda responde normalmente!
  const rPaid = await engine.processEvent(ev({ igUserId: 'img_lead', textBody: 'Acabei de pagar!', occurredAt: at(4) }), at(4));
  assert.equal(rPaid.action, 'SENT_PURCHASE_CONFIRMED');
  assert.equal((await repo.getConversation('img_lead'))?.holdReason, undefined);

  // Valida endpoints /api/dashboard/diagnostics e /api/dashboard/release-hold
  const dummyQueue: QueueDispatcher = {
    async enqueueEvent(e) { return { queue: 'P1_HOT_DM', jobId: e.eventKey }; },
    async getQueueCounts() {
      return {
        P1_HOT_DM: { waiting: 0, active: 0, failed: 0 },
        P2_NEW_DM: { waiting: 0, active: 0, failed: 0 },
        P3_COMMENTS: { waiting: 0, active: 0, failed: 0 },
        P4_FOLLOWUP: { waiting: 0, active: 0, failed: 0 },
      };
    },
    async close() {},
  };
  const app = buildServer({ config, repo, queue: dummyQueue, meta });
  t.after(() => app.close());

  await engine.processEvent(ev({ igUserId: '1000001', textBody: 'Sou gestante, posso tomar?', occurredAt: at(5) }), at(5));
  const diagRes = await app.inject({
    method: 'GET',
    url: '/api/dashboard/diagnostics?hours=24',
    headers: { 'x-dashboard-key': 'secret_dash' },
  });
  assert.equal(diagRes.statusCode, 200);
  assert.equal(diagRes.json().urgentHeldLast24h, 1);

  const relRes = await app.inject({
    method: 'POST',
    url: '/api/dashboard/release-hold',
    headers: { 'x-dashboard-key': 'secret_dash' },
    payload: { igUserId: '1000001' },
  });
  assert.equal(relRes.statusCode, 200);
  assert.equal(relRes.json().restoredStage, 'NEW');

  // OpsAlertMonitor dispara alerta de atendimento sensível urgente
  const alerts: string[] = [];
  const transport: AlertTransport = {
    isConfigured: () => true,
    async send(m) { alerts.push(m); return { ok: true }; },
  };
  await engine.processEvent(ev({ igUserId: '1000002', textBody: 'Meu pedido está atrasado', occurredAt: at(6) }), at(6));
  const monitor = new OpsAlertMonitor({ config, repo, queue: dummyQueue, transport });
  const check = await monitor.checkAndNotify(Date.now());
  assert.ok(check.alertsSent.includes('urgent_human_handoff'));
  assert.equal(alerts.length, 1);
});

test('Revisão aceita "Ainda não fechei" (não é compra confirmada) e "Bom dia, podemos prosseguir, ?" avança oferta', async () => {
  const { config, engine, repo, meta, now } = harness();
  const t0 = now;
  const t1 = new Date(now.getTime() + 60_000);
  const t2 = new Date(now.getTime() + 25 * 60_000);

  // 1. "Ainda não fechei ❤️👀🙈 Estou sem dinheiro..." -> aceita reply perguntando se houve dúvida
  await repo.upsertConversation({
    igUserId: 'lead_not_closed',
    stage: 'LINK_SENT',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: t0,
    updatedAt: t0,
  });
  meta.directHistory = [
    { id: 'mid_not_closed', fromId: 'lead_not_closed', text: 'Ainda não fechei ❤️👀🙈\nEstou sem dinheiro...', createdAt: t1 },
    { id: 'mid_fu_ck', fromId: config.igUserId, text: 'Deu certo de fechar? Ficou alguma dúvida?', createdAt: t0 },
  ];
  const rNotClosed = await engine.processEvent(
    ev({
      igUserId: 'lead_not_closed',
      directReview: {
        action: 'reply',
        latestMid: 'mid_not_closed',
        text: 'Fica tranquila! 🧡 Ficou alguma dúvida sobre o Ritual ou sobre as formas de pagamento?',
      },
    }),
    t2,
  );
  assert.equal(rNotClosed.action, 'SENT_REVIEWED_REPLY');

  // 2. "Bom dia, podemos prosseguir," + "?" após convite IA -> resume envia OFERTA R$229,90
  await repo.upsertConversation({
    igUserId: 'lead_proceed',
    stage: 'NEW',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: {},
    createdAt: t0,
    updatedAt: t0,
  });
  await repo.appendLedgerMessage({
    igUserId: 'lead_proceed',
    direction: 'OUTBOUND_BOT',
    metaMid: 'mid_ai_inv',
    stepName: 'AI_CREATOR_INTEREST',
    campaignCode: 'RITUAL28',
    bodyText: 'Com o kit do #teamFollow você recebe 10% de comissão. Posso te enviar as condições por aqui?',
    occurredAt: t0,
  });
  meta.directHistory = [
    { id: 'mid_qmark', fromId: 'lead_proceed', text: '?', createdAt: new Date(t1.getTime() + 1000) },
    { id: 'mid_prosseguir', fromId: 'lead_proceed', text: 'Bom dia, podemos prosseguir,', createdAt: t1 },
    { id: 'mid_ai_inv', fromId: config.igUserId, text: 'Com o kit do #teamFollow você recebe 10% de comissão. Posso te enviar as condições por aqui?', createdAt: t0 },
  ];
  const rProceed = await engine.processEvent(
    ev({ igUserId: 'lead_proceed', directReview: { action: 'resume', latestMid: 'mid_qmark' } }),
    t2,
  );
  assert.equal(rProceed.action, 'SENT_OFFER');
  assert.match(meta.sent.at(-1)!.text, /233,92/);
});

test('Contexto real 11/12: não sequestra parceria com FAQ_EXPLORE, não trava "ganhar uma caixa" e libera downsell para objeção de investimento', async () => {
  const { engine, repo, meta, ai, now } = harness();
  const at = (s: number) => new Date(now.getTime() + s * 1000);

  // 1. "conhecer melhor a marca e propor uma parceria" -> NÃO dispara FAQ_EXPLORE; usa SEND_INVITE oficial!
  ai.nextDecision = {
    action: 'SEND_INVITE',
    reason: 'creator_pitch',
    intentTag: 'CREATOR_PITCH',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rPitch = await engine.processEvent(
    ev({
      igUserId: 'lead_pitch',
      textBody: 'Tenho interesse em conhecer melhor a marca e propor uma parceria de divulgação por recebidos ou permutas',
      occurredAt: at(1),
    }),
    at(1),
  );
  assert.equal(rPitch.action, 'SENT_INVITE');
  assert.doesNotMatch(meta.sent.at(-1)!.text, /suplemento assim/);
  assert.equal((await repo.getConversation('lead_pitch'))?.stage, 'WAIT_INTEREST');

  // 2. "Gostaria muito de ganhar uma caixa" -> NÃO trava em explicit_one_box_manual!
  const rGift = await engine.processEvent(
    ev({ igUserId: 'lead_gift_box', textBody: 'Gostaria muito de ganhar uma caixa, faço dieta e posto minha rotina', occurredAt: at(2) }),
    at(2),
  );
  assert.equal(rGift.action, 'SENT_INVITE');
  const rGiftYes = await engine.processEvent(
    ev({ igUserId: 'lead_gift_box', textBody: 'Sim', occurredAt: at(10) }),
    at(10),
  );
  assert.equal(rGiftYes.action, 'SENT_OFFER');

  // 3. "Eu queroooooo" + SEND_INVITE -> envia convite oficial (sem depender de regex de palavra-chave)
  const rQuero = await engine.processEvent(
    ev({ igUserId: 'lead_quero', textBody: 'Eu queroooooo', occurredAt: at(12) }),
    at(12),
  );
  assert.equal(rQuero.action, 'SENT_INVITE');

  // 4. Convite livre da IA ("Quer que eu te conte como funciona?") -> promove WAIT_INTEREST e "Sim" envia oferta!
  ai.nextDecision = {
    action: 'REPLY_ONLY',
    replyText: 'Que fofura, amamos o carinho! 💕 Você pode entrar pro nosso #teamFollow com o Ritual de 28 dias. Quer que eu te conte como funciona?',
    reason: 'warm_invite',
    intentTag: 'CREATOR_INTEREST',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  await engine.processEvent(ev({ igUserId: 'lead_conte', textBody: 'Queria tanto ser influ de vcs', occurredAt: at(20) }), at(20));
  assert.equal((await repo.getConversation('lead_conte'))?.stage, 'WAIT_INTEREST');
  const rConteYes = await engine.processEvent(ev({ igUserId: 'lead_conte', textBody: 'Sim', occurredAt: at(30) }), at(30));
  assert.equal(rConteYes.action, 'SENT_OFFER');

  // 5. "no momento não consigo investir esse valor" em OFFER_SENT -> envia DOWNSELL 2 caixas R$119 (não HANDOFF_HUMAN!)
  const rBudget = await engine.processEvent(
    ev({ igUserId: 'lead_conte', textBody: 'Hmm, no momento não consigo investir esse valor, mas retorno em breve', occurredAt: at(40) }),
    at(40),
  );
  assert.equal(rBudget.action, 'SENT_DOWNSELL');
  assert.match(meta.sent.at(-1)!.text, /119,00/);

  // 6. "Ainda não sei" após oferta -> NÃO dispara downsell automático mesmo se a IA tentar SEND_DOWNSELL
  await engine.processEvent(ev({ igUserId: 'lead_undecided', textBody: 'RITUAL', occurredAt: at(50) }), at(50));
  await engine.processEvent(ev({ igUserId: 'lead_undecided', textBody: 'Sim', occurredAt: at(55) }), at(55));
  ai.nextDecision = {
    action: 'SEND_DOWNSELL',
    reason: 'premature_downsell',
    intentTag: 'UNDECIDED',
    estimatedCostBrl: 0.001,
    provider: 'gemini',
  };
  const rUndecided = await engine.processEvent(
    ev({ igUserId: 'lead_undecided', textBody: 'Ainda não sei', occurredAt: at(60) }),
    at(60),
  );
  assert.equal(rUndecided.status, 'IGNORED');
  assert.equal(rUndecided.reason, 'commercial_context_unproven');
});
