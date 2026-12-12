import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES, renderOfferMessage } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { classifyEventPriority } from '../src/queues/priority-router.ts';
import { buildServer } from '../src/server.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import {
  acceptsLive1212, isLive1212OfferActive, isLive1212OfferTrigger, LIVE1212_OFFER_COPY,
  Live1212Runner, type Live1212Recipient, type Live1212Store,
} from '../src/services/live1212.ts';
import { MetaGraphClient, parseMetaWebhookPayload, type MetaClient, type MetaSendResult, type NativeDirectMessage } from '../src/services/meta-client.ts';
import { LABEL_REPLIES } from '../src/services/product-label.ts';
import type { NormalizedEvent } from '../src/types.ts';

const account = '1234567001';
const user = '1234567002';
const date = (time: string) => new Date(`2026-12-12T${time}Z`);
const entry = {
  igUserId: user, inviteMid: 'mid_invite_ficticio',
  inviteText: 'Oii, Ana! Aqui é a Camille, da Follow 🧡 Lembrei que você tinha perguntado sobre como funciona. Hoje eu e o Miguel vamos fazer nossa última live do ano e vou falar disso por lá. Também vai ter uma condição especial do Ritual 28 Dias. Quer que eu te mande um lembrete quando a gente entrar?',
};
const invite: NativeDirectMessage = { id: entry.inviteMid, fromId: account, text: entry.inviteText, createdAt: date('12:00:00') };
const accept: NativeDirectMessage = { id: 'mid_aceite_ficticio', fromId: user, text: 'Sim, me manda', createdAt: date('12:01:00') };

async function harness(mode = 'LIVE') {
  let now = date('14:01:00');
  let history: NativeDirectMessage[] | undefined = [accept, invite];
  let result: MetaSendResult = { ok: true, messageId: 'mid_lembrete_ficticio' };
  let broadcasts: Date[] | undefined = [date('14:00:00')];
  let operator: Date | undefined;
  let conflictingRaw = false;
  let sharedPurchase = false;
  let stagedInvite = false;
  let aiCalls = 0;
  let stageCalls = 0;
  let pending = true;
  const observed: string[] = [];
  const rawAckChecks: string[][] = [];
  const sent: string[] = [];
  const config = loadConfig({ ENGINE_MODE: mode, DASHBOARD_API_KEY: 'local-fixture', IG_USER_ID: account });
  const repo = Object.assign(new InMemoryRepository(), {
    live1212SharedPurchase: async () => sharedPurchase,
    live1212RawHistoryConflict: async (_account: string, _user: string, _accepted: string, _invite: string,
      _time: Date, acknowledged: string[] = []) => {
      rawAckChecks.push(acknowledged);
      return conflictingRaw;
    },
    hasStagedLive1212Invite: async () => stagedInvite,
  });
  await repo.upsertConversation({
    igUserId: user, stage: 'WAIT_INTEREST', activeCampaign: 'RITUAL28', isBuyer: false, isExistingCreator: false,
    optOut: false, createdAt: invite.createdAt, updatedAt: invite.createdAt, lastOutboundAt: invite.createdAt,
    reentryCampaigns: [], metadata: {},
  });
  const meta: MetaClient = {
    async sendDirectMessage(_target, text) { sent.push(text); return result; },
    async sendPrivateReplyToComment() { throw new Error('unexpected comment send'); },
    async sendPublicCommentReply() { throw new Error('unexpected public send'); },
    async fetchDirectHistory() { return history; },
    async fetchLiveBroadcasts() { return broadcasts; },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai: { async decide() { aiCalls++; throw new Error('unexpected AI'); } } });
  const store: Live1212Store = {
    async stageLive1212(entries: Live1212Recipient[]) { stageCalls++; return entries.length; },
    async pendingLive1212() { return pending ? [entry] : []; },
    async recordLive1212Check(_user, status, reason) { pending = status === 'pending'; observed.push(reason); },
    async getLive1212Status() { return observed.map((reason) => ({ status: pending ? 'pending' : 'finished', reason, count: 1 })); },
    async getLive1212Signal() { return operator; },
    async setLive1212Signal(observedAt) { operator = observedAt ?? undefined; },
  };
  const clock = () => now;
  const runner = new Live1212Runner({
    store, meta, enabled: mode === 'LIVE', clock, withLock: async (_user, run) => run(),
    send: (recipient, currentTime, live) => engine.sendLive1212Reminder(recipient, currentTime, live),
  });
  return {
    engine, repo, runner, store, config, clock, observed, sent, rawAckChecks, stageCalls: () => stageCalls, aiCalls: () => aiCalls,
    setTime: (value: string) => { now = date(value); },
    setHistory: (value: typeof history) => { history = value; },
    setBroadcasts: (value: typeof broadcasts) => { broadcasts = value; },
    setOperator: (value: typeof operator) => { operator = value; },
    setResult: (value: typeof result) => { result = value; },
    setConflictingRaw: () => { conflictingRaw = true; },
    setSharedPurchase: () => { sharedPurchase = true; },
    setStagedInvite: () => { stagedInvite = true; },
    send: () => engine.sendLive1212Reminder(entry, clock, async () => true),
  };
}

test('reconhece apenas confirmações inequívocas do lembrete', () => {
  for (const text of ['Pode sim', 'Pode mandar', 'Claro! Pode mandar', 'Sim, me manda', 'Manda sim', 'Sim, quero', 'Me avisa quando começarem',
    'Pode', 'Pode ser', 'Combinado', 'Ok', 'Bom dia, Camille! Pode!', 'Oi! Tudo bem? Sim, obrigada']) {
    assert.equal(acceptsLive1212(text), true, text);
  }
  for (const text of ['Vou tentar', 'Não', 'Agora não', 'Sim, mas quero saber do preço', 'Sim?', 'Obrigado', '🧡',
    'Oi! A live fica gravada?', 'Boa tarde, queria entender depois', 'Pode ser amanhã?', 'Pode ser que eu assista']) {
    assert.equal(acceptsLive1212(text), false, text);
  }
});

async function inviteReviewFixture() {
  const h = await harness();
  const offer = await h.repo.getOffer('STANDARD229');
  const previous: NativeDirectMessage = {
    id: 'mid_previous_offer_fixture', fromId: account, text: renderOfferMessage(offer!, false), createdAt: date('06:00:00'),
  };
  const inbound: NativeDirectMessage = { id: 'mid_question_fixture', fromId: user, text: 'Pode me passar a condição?', createdAt: date('06:05:00') };
  const followup: NativeDirectMessage = { id: 'mid_followup_fixture', fromId: account, text: OFFICIAL_COPIES.followupOffer, createdAt: date('07:00:00') };
  const conv = (await h.repo.getConversation(user))!;
  await h.repo.upsertConversation({ ...conv, lastInboundAt: inbound.createdAt, lastOutboundAt: followup.createdAt });
  h.setHistory([followup, inbound, previous]);
  h.setTime('12:00:00');
  const event: NormalizedEvent = {
    eventKey: 'reviewed-direct:fixture', eventType: 'dm_inbound', igAccountId: account, igUserId: user, textBody: '',
    isEcho: false, occurredAt: h.clock(), rawPayload: {},
    directReview: { action: 'followup', scope: 'live1212_invite', latestMid: followup.id, text: entry.inviteText },
  };
  return { ...h, previous, inbound, followup, event, review: () => h.engine.processEvent(event, h.clock()) };
}

test('escopo da live aceita os follow-ups canônicos com oferta ou checkout anterior', async () => {
  const offer = await inviteReviewFixture();
  assert.equal((await offer.review()).action, 'SENT_LIVE1212_INVITE');
  assert.deepEqual(offer.sent, [entry.inviteText]);
  await offer.review();
  assert.equal(offer.sent.length, 1);

  const checkout = await inviteReviewFixture();
  checkout.setHistory([
    { ...checkout.followup, text: OFFICIAL_COPIES.followupCheckout }, checkout.inbound,
    { ...checkout.previous, text: 'https://follownutrition.com.br/ritual28/' },
  ]);
  assert.equal((await checkout.review()).action, 'SENT_LIVE1212_INVITE');
});

test('checkout curto exige passo de follow-up comprovado e histórico recente completo', async () => {
  const h = await inviteReviewFixture();
  const native = { ...h.followup, text: 'Deu certo de fechar? Ficou alguma dúvida?' };
  h.setHistory([native, h.inbound, h.previous]);
  assert.equal((await h.review()).reason, 'live1212_invite_followup_unproven');
  await h.repo.appendLedgerMessage({
    igUserId: user, metaMid: native.id, bodyText: native.text, occurredAt: native.createdAt,
    direction: 'OUTBOUND_BOT', campaignCode: 'RITUAL28', stepName: 'FOLLOWUP_CHECKOUT',
  });
  h.setHistory([native, h.inbound]);
  assert.equal((await h.review()).reason, 'live1212_invite_commercial_proof_missing');
  h.setHistory([native, h.inbound, h.previous]);
  assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE');
});

test('oferta e nota pós-link aceitam pedido explícito, com três horas de intervalo', async () => {
  const h = await inviteReviewFixture();
  const purchase = { ...h.inbound, text: 'Pode me enviar o link do Ritual?' };
  h.setHistory([{ ...h.followup, text: h.previous.text }, purchase]);
  h.setTime('09:59:59');
  assert.equal((await h.review()).reason, 'review_followup_anchor_unproven');
  h.setTime('10:01:00');
  assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE');

  const afterLink = await inviteReviewFixture();
  const note = { ...afterLink.followup, text: OFFICIAL_COPIES.postLinkNote };
  const link = { ...afterLink.previous, text: 'https://follownutrition.com.br/ritual28/', createdAt: date('06:59:59') };
  afterLink.setHistory([note, { ...link, text: 'https://example.com/ritual28/' }, purchase]);
  assert.equal((await afterLink.review()).reason, 'live1212_invite_followup_unproven');
  afterLink.setHistory([note, link, purchase]);
  assert.equal((await afterLink.review()).action, 'SENT_LIVE1212_INVITE');
});

test('convite e FAQ canônicos exigem interesse real do usuário pelo Ritual', async () => {
  const invite = await inviteReviewFixture();
  const standard = { ...invite.followup, text: OFFICIAL_COPIES.inviteStandard };
  invite.setHistory([standard, { ...invite.inbound, text: 'Qual é a condição do Ritual?' }]);
  assert.equal((await invite.review()).action, 'SENT_LIVE1212_INVITE');
  const faq = await inviteReviewFixture();
  const flavor = { ...faq.followup, text: LABEL_REPLIES.flavor, createdAt: date('11:30:00') };
  faq.setHistory([flavor, { ...faq.inbound, text: 'Qual é o sabor do HydroGlow?' }]);
  assert.equal((await faq.review()).action, 'SENT_LIVE1212_INVITE');

  for (const text of ['Oii tudo bem?', 'Quero fazer parceria UGC', 'Tenho alergia, posso tomar?',
    'Já comprei o Ritual', 'Sim, obrigada', 'Quero detalhes depois', 'Qual é o preço?']) {
    const h = await inviteReviewFixture();
    h.setHistory([{ ...h.followup, text: OFFICIAL_COPIES.inviteStandard }, { ...h.inbound, text }]);
    assert.equal((await h.review()).status, 'HELD', text);
    assert.equal(h.sent.length, 0);
  }
});

test('pergunta avulsa de confirmação exige mensagem canônica anterior no mesmo bloco', async () => {
  const h = await inviteReviewFixture();
  const question = { ...h.followup, text: 'Faz sentido pra vc?' };
  const outgoing = { ...h.previous, text: OFFICIAL_COPIES.objectionFilter, createdAt: date('06:59:00') };
  const inbound = { ...h.inbound, text: 'Eu pago pelo primeiro Ritual?' };
  h.setHistory([question, inbound, outgoing]);
  assert.equal((await h.review()).reason, 'live1212_invite_followup_unproven');
  h.setHistory([question, outgoing, inbound]);
  assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE');

  const photo = await inviteReviewFixture();
  const priorOffer = photo.previous;
  const photoRequest = { ...photo.inbound, text: 'Pode me mandar uma foto da caixa?' };
  photo.setHistory([question, { ...outgoing, id: 'mid_faq_fixture' }, photoRequest, priorOffer]);
  assert.equal((await photo.review()).action, 'SENT_LIVE1212_INVITE');
});

test('convite dividido, aceite coloquial e confirmação com saudação mantêm a cadeia canônica', async () => {
  const h = await inviteReviewFixture();
  const welcome = { ...h.previous, id: 'mid_saudacao_camille', text: 'Oii! Aqui é a Camille, da Follow 🧡', createdAt: date('06:00:00') };
  const intro = {
    ...welcome, id: 'mid_intro_ritual', text: OFFICIAL_COPIES.inviteStandard.split('\n\n').slice(1).join('\n\n'),
    createdAt: date('06:00:30'),
  };
  const detailedOffer = { ...h.followup, text: h.previous.text };
  h.setHistory([detailedOffer, { ...h.inbound, text: 'Pode' }, intro, { ...welcome, text: 'Oi, tudo bem?' }]);
  assert.equal((await h.review()).reason, 'live1212_invite_inbound_intent_unproven');
  h.setHistory([detailedOffer, { ...h.inbound, text: 'Pode' }, intro, welcome]);
  assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE');

  const reply = await inviteReviewFixture();
  reply.setHistory([detailedOffer, { ...h.inbound, text: 'Simmm perfeito' }, { ...intro, text: OFFICIAL_COPIES.inviteStandard }]);
  assert.equal((await reply.review()).action, 'SENT_LIVE1212_INVITE');

  const closing = await inviteReviewFixture();
  const cta = { ...detailedOffer, text: 'Faz sentido pra vc ?', createdAt: date('07:00:00') };
  const greeting = { ...welcome, text: 'Oii Ana', id: 'mid_ola_ana', createdAt: date('06:59:40') };
  const offerBefore = { ...detailedOffer, id: 'mid_oferta_antes', createdAt: date('06:05:05') };
  const chain = [{ ...h.inbound, text: 'Claro' }, { ...intro, text: OFFICIAL_COPIES.inviteStandard }];
  closing.setHistory([cta, { ...greeting, text: 'Oii Maria' }, offerBefore, ...chain]);
  assert.equal((await closing.review()).reason, 'live1212_invite_followup_unproven');
  closing.setHistory([cta, greeting, offerBefore, ...chain]);
  assert.equal((await closing.review()).action, 'SENT_LIVE1212_INVITE');
});

test('FAQ comprovada pode responder à composição da caixa, à condição paga ou a como funciona o convite', async () => {
  for (const text of ['Eu pago pelo primeiro ritual? Achei que estavam procurando creators para parceria', 'Como funciona?']) {
    const h = await inviteReviewFixture();
    h.setHistory([{ ...h.followup, text: OFFICIAL_COPIES.objectionFilter }, { ...h.inbound, text },
      { ...h.previous, text: OFFICIAL_COPIES.inviteStandard }]);
    assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE', text);
  }
  const h = await inviteReviewFixture();
  const downsell = { ...h.previous, text: renderOfferMessage((await h.repo.getOffer('DOWNSELL119'))!, false) };
  const faq = { ...h.followup, text: OFFICIAL_COPIES.productExplain };
  const main = { ...h.inbound, text: 'Da caixa' };
  const half = { ...h.inbound, id: 'mid_tem_foto', text: 'Tem foto', createdAt: date('06:04:59') };
  h.setHistory([faq, main, { ...half, createdAt: date('06:03:55') }, downsell]);
  assert.equal((await h.review()).reason, 'live1212_invite_inbound_intent_unproven');
  h.setHistory([faq, main, half, downsell]);
  assert.equal((await h.review()).action, 'SENT_LIVE1212_INVITE');
});

test('escopo preserva janela, três horas, proteção humana, histórico e deduplicação dos primeiros convites', async () => {
  const early = await inviteReviewFixture();
  early.setTime('09:59:59');
  assert.equal((await early.review()).reason, 'review_followup_anchor_unproven');
  early.setTime('14:00:00');
  assert.equal((await early.review()).reason, 'live1212_invite_closed_or_unapproved');

  const moved = await inviteReviewFixture();
  moved.setConflictingRaw();
  assert.equal((await moved.review()).reason, 'review_history_changed_or_unavailable');
  const duplicate = await inviteReviewFixture();
  duplicate.setStagedInvite();
  assert.equal((await duplicate.review()).reason, 'live1212_invite_already_contacted');
  const paid = await inviteReviewFixture();
  paid.setSharedPurchase();
  assert.equal((await paid.review()).reason, 'live1212_buyer');
  const paused = await inviteReviewFixture();
  await paused.repo.upsertConversation({ ...(await paused.repo.getConversation(user))!, humanPausedUntil: date('12:21:00') });
  assert.equal((await paused.review()).reason, 'review_conversation_protected');

  const generic = await inviteReviewFixture();
  const sameWithoutScope = { ...generic.event, directReview: { action: 'followup' as const, latestMid: generic.followup.id, text: entry.inviteText } };
  assert.equal((await generic.engine.processEvent(sameWithoutScope, generic.clock())).reason, 'review_followup_anchor_unproven');
  for (const h of [early, moved, duplicate, paid, paused, generic]) assert.equal(h.sent.length, 0);
});

test('API revisada restringe o escopo, preserva o primeiro payload e tem uma chave por perfil', async () => {
  const h = await inviteReviewFixture();
  const events: NormalizedEvent[] = [];
  const queue = { async enqueueEvent(event) { events.push(event); return { queue: 'P2_NEW_DM', jobId: event.eventKey }; } } as QueueDispatcher;
  const app = buildServer({ config: h.config, repo: h.repo, queue, live1212: { store: h.store, runner: h.runner, clock: h.clock } });
  try {
    const url = '/api/dashboard/reviewed-direct';
    const headers = { 'x-dashboard-key': 'local-fixture' };
    const body = { igUserId: user, ...h.event.directReview };
    const post = (entry: object) => app.inject({ method: 'POST', url, headers, payload: { entries: [entry] } });
    for (const invalid of [{ ...body, action: 'reply' }, { ...body, retryToken: 'x' }, { ...body, text: 'Outro convite' },
      { ...body, text: entry.inviteText.replace('como funciona', 'a oferta https://example.com') }]) {
      assert.equal((await post(invalid)).statusCode, 400);
    }
    const hashed = createHash('sha256').update(`${user}:live1212_invite:20261212`).digest('hex').slice(0, 28);
    const first = await post(body);
    const replay = await post({ ...body, latestMid: 'mid_substituido' });
    assert.deepEqual(first.json().jobs, [`reviewed-direct:${hashed}`]);
    assert.deepEqual(replay.json().jobs, first.json().jobs);
    assert.equal(events.length, 1);
    assert.equal(h.repo.rawEvents.size, 1);
    assert.deepEqual((events[0].rawPayload as { directReview: unknown }).directReview, h.event.directReview);
    h.setTime('14:00:00');
    assert.equal((await post(body)).statusCode, 410);
    assert.equal(events.length, 1);
  } finally {
    await app.close();
  }
});

test('a recuperação fixa exige a retenção original com o mesmo texto e MID', async () => {
  const h = await inviteReviewFixture();
  const original = 'reviewed-direct:' + createHash('sha256').update(`${user}:live1212_invite:20261212`).digest('hex').slice(0, 28);
  let originalEligible = false;
  Object.assign(h.repo, {
    async canRetryLive1212Invite(key: string, target: string, mid: string, text: string) {
      return originalEligible && key === original && target === user && mid === h.followup.id && text === entry.inviteText;
    },
  });
  const jobs: string[] = [];
  const queue = { async enqueueEvent(event: NormalizedEvent) { jobs.push(event.eventKey); } } as unknown as QueueDispatcher;
  const app = buildServer({ config: h.config, repo: h.repo, queue, live1212: { store: h.store, runner: h.runner, clock: h.clock } });
  try {
    const body = { igUserId: user, ...h.event.directReview, retryToken: 'proof-v2-20261212' };
    const post = (entry: object) => app.inject({ method: 'POST', url: '/api/dashboard/reviewed-direct',
      headers: { 'x-dashboard-key': 'local-fixture' }, payload: { entries: [entry] } });
    assert.equal((await post(body)).statusCode, 409);
    originalEligible = true;
    assert.equal((await post({ ...body, latestMid: 'mid_nao_autorizado' })).statusCode, 409);
    assert.equal((await post({ ...body, text: entry.inviteText.replace('Ana', 'Maria') })).statusCode, 409);
    assert.equal((await post({ ...body, retryToken: 'outro-token' })).statusCode, 400);
    const recovered = await post(body);
    assert.equal(recovered.statusCode, 200);
    const hash = createHash('sha256').update(`${user}:live1212_invite:20261212:proof-v2-20261212`).digest('hex').slice(0, 28);
    assert.deepEqual(recovered.json().jobs, [`reviewed-direct:${hash}`]);
    await post(body);
    assert.deepEqual(jobs, [`reviewed-direct:${hash}`]);
    assert.equal(h.sent.length, 0);
  } finally {
    await app.close();
  }
});

test('não envia antes da abertura, com transmissão anterior ou após o corte', async () => {
  const h = await harness();
  h.setTime('13:59:59');
  await h.runner.runOnce();
  assert.equal(h.sent.length, 0);
  h.setTime('14:00:00');
  h.setBroadcasts([date('13:50:00')]);
  await h.runner.runOnce();
  assert.equal(h.sent.length, 0);
  h.setBroadcasts([date('14:00:00')]);
  h.setTime('14:12:00');
  await h.runner.runOnce();
  assert.equal(h.sent.length, 0);
  assert.equal((await h.runner.status()).window, 'expired');
});

test('soletra o template fixo e guarda um recibo único sob retry ou replay', async () => {
  const h = await harness();
  await Promise.all([h.runner.runOnce(), h.runner.runOnce()]);
  assert.deepEqual(h.sent, ['Oii, Ana! Já estamos ao vivo no Instagram da Follow 🧡 Vem acompanhar por aqui: https://www.instagram.com/follownutrition.br/']);
  assert.equal((await h.send()).metaMessageId, 'mid_lembrete_ficticio');
  assert.deepEqual(h.observed, ['SENT_LIVE1212_REMINDER']);
  assert.equal(h.sent.length, 1);
});

test('sinal de operador vale apenas se a Meta estiver indisponível e se ainda for recente', async () => {
  const h = await harness();
  h.setBroadcasts([]);
  h.setOperator(date('14:00:50'));
  await h.runner.runOnce();
  assert.equal(h.sent.length, 0);
  h.setBroadcasts(undefined);
  h.setTime('14:03:00');
  await h.runner.runOnce();
  assert.equal(h.sent.length, 0);
  h.setOperator(date('14:02:31'));
  await h.runner.runOnce();
  assert.equal(h.sent.length, 1);
  assert.equal((await h.runner.status()).signal, 'operator');
});

test('segura recusa, troca de tópico, citação a outro MID, texto alterado ou perda de histórico', async () => {
  const unknown = { ...invite, id: 'mid_outro_topico', text: 'Quer que eu envie o link de compra?', createdAt: date('12:00:20') };
  for (const history of [[{ ...accept, text: 'não, obrigada' }, invite], [accept, unknown, invite],
    [{ ...accept, replyToMid: unknown.id }, invite, unknown], [accept, { ...invite, text: 'edição posterior' }],
    [{ ...accept, id: 'mid_posterior', text: 'A live fica gravada?', createdAt: date('12:01:04') }, accept, invite], undefined]) {
    const h = await harness();
    h.setHistory(history);
    await h.runner.runOnce();
    assert.equal(h.sent.length, 0);
  }
  const validQuote = await harness();
  validQuote.setHistory([{ ...accept, replyToMid: invite.id }, unknown, invite]);
  await validQuote.runner.runOnce();
  assert.equal(validQuote.sent.length, 1);
});

test('aceite ligado ao convite admite apenas agradecimento ou emoji neutro na sequência curta', async () => {
  const thanks = { ...accept, id: 'mid_agradecimento', text: 'Obrigada 🧡', createdAt: date('12:01:06') };
  const emoji = { ...thanks, id: 'mid_emoji', text: '🙏🏽', createdAt: date('12:01:12') };
  const h = await harness();
  h.setHistory([emoji, thanks, { ...accept, text: 'Oii! Pode ser' }, invite]);
  await h.repo.upsertConversation({ ...(await h.repo.getConversation(user))!, lastInboundAt: emoji.createdAt });
  assert.equal((await h.send()).action, 'SENT_LIVE1212_REMINDER');
  assert.deepEqual(h.rawAckChecks, [[emoji.id, thanks.id], [emoji.id, thanks.id]]);
  assert.equal(h.sent.length, 1);

  for (const history of [
    [thanks, invite],
    [{ ...thanks, text: 'Não, deixa para depois' }, accept, invite],
    [{ ...thanks, text: 'Me explica depois, por favor' }, accept, invite],
    [{ ...thanks, text: '👎' }, accept, invite],
    [{ ...thanks, replyToMid: 'mid_outro_assunto' }, accept, invite],
    [{ ...emoji, createdAt: date('12:02:01') }, thanks, accept, invite],
    [{ ...thanks, fromId: account }, accept, invite],
    [{ ...accept, text: 'Combinado', replyToMid: 'mid_outro_assunto' }, invite],
  ]) {
    const blocked = await harness();
    blocked.setHistory(history);
    assert.equal((await blocked.send()).reason, 'live1212_no_current_acceptance');
    assert.equal(blocked.sent.length, 0);
  }
});

test('aceite explícito persiste nas duas perguntas nativas sobre a live e o Team Follow', async () => {
  const h = await harness();
  const agreement = { ...accept, text: 'Oiee, bom dia, Camille!!\nQuero sim.\nEstou tentando conseguir um cartão de crédito emprestado, pois não tenho o valor agora.' };
  const where = { ...accept, id: 'mid_onde_live', text: 'A live será aqui no Instagram?', createdAt: date('12:01:13') };
  const team = { ...accept, id: 'mid_para_participar', text: 'Mas para participar também do #teamFollow?', createdAt: date('12:02:26') };
  h.setHistory([team, where, agreement, invite]);
  await h.repo.upsertConversation({ ...(await h.repo.getConversation(user))!, lastInboundAt: team.createdAt });
  assert.equal((await h.send()).action, 'SENT_LIVE1212_REMINDER');
  assert.deepEqual(h.rawAckChecks, [[team.id, where.id], [team.id, where.id]]);
  assert.equal(h.sent.length, 1);

  const ownLater = { ...where, fromId: account, text: 'Posso explicar depois' };
  for (const history of [
    [team, where, { ...agreement, text: agreement.text + '\nNão quero lembrete.' }, invite],
    [{ ...team, replyToMid: 'mid_outro_assunto' }, where, agreement, invite],
    [{ ...team, text: 'A live ficará gravada?' }, where, agreement, invite],
    [{ ...team, text: 'E o meu pedido, chegou?' }, where, agreement, invite],
    [{ ...team, createdAt: date('12:03:01') }, where, agreement, invite],
    [{ ...team, text: 'Combinado!!' }, ownLater, agreement, invite],
    [team, where, { ...agreement, text: 'Oiee, não precisa me avisar.' }, invite],
    [team, where, invite],
  ]) {
    const h = await harness();
    h.setHistory(history);
    assert.equal((await h.send()).reason, 'live1212_no_current_acceptance');
    assert.equal(h.sent.length, 0);
  }

  const routed = await harness();
  routed.setHistory([team, where, agreement, invite]);
  routed.setTime('12:02:27');
  const event: NormalizedEvent = {
    eventKey: `event:${team.id}`, eventType: 'dm_inbound', igAccountId: account, igUserId: user,
    metaMid: team.id, isEcho: false, signedMetaWebhook: true, textBody: team.text,
    occurredAt: team.createdAt, rawPayload: {},
  };
  assert.equal((await routed.engine.processEvent(event, routed.clock())).reason, 'live1212_reply_recorded');
  assert.equal(routed.sent.length, 0);
  assert.equal(routed.aiCalls(), 0);
});

test('runner de abertura comporta 100 candidatos em rodadas com resposta primeiro e sem repetir', async () => {
  const h = await harness();
  const pending = Array.from({ length: 100 }, (_, i) => ({ ...entry, igUserId: String(100_000 + i) }));
  const replies = new Set(pending.slice(70).map((item) => item.igUserId));
  const visited: string[] = [];
  const store: Live1212Store = {
    ...h.store,
    async pendingLive1212(limit) {
      return [...pending].sort((a, b) => Number(replies.has(b.igUserId)) - Number(replies.has(a.igUserId))).slice(0, limit);
    },
    async recordLive1212Check(userId) { pending.splice(pending.findIndex((item) => item.igUserId === userId), 1); },
  };
  const runner = new Live1212Runner({
    store, clock: h.clock, withLock: async (_user, run) => run(), enabled: true,
    meta: {
      async fetchLiveBroadcasts() { return [date('14:00:00')]; },
      async sendDirectMessage() { throw new Error('unexpected send'); },
      async sendPrivateReplyToComment() { throw new Error('unexpected send'); },
      async sendPublicCommentReply() { throw new Error('unexpected send'); },
    },
    async send(item) { visited.push(item.igUserId); return { status: 'PROCESSED' }; },
  });
  h.setTime('13:59:59');
  await runner.runOnce();
  assert.equal(visited.length, 0);
  h.setTime('14:00:00');
  await runner.runOnce();
  assert.equal(visited.length, 24);
  assert.ok(visited.every((id) => replies.has(id)));
  for (const time of ['14:00:10', '14:00:20', '14:00:30', '14:00:40']) {
    h.setTime(time);
    await runner.runOnce();
  }
  assert.equal(visited.length, 100);
  assert.equal(new Set(visited).size, 100);
});

test('corta comprador, opt-out, pausa, hold, creator e divergência com o webhook recente', async () => {
  for (const changes of [{ optOut: true }, { humanPausedUntil: date('14:10:00') }, { holdReason: 'sac' }, { isExistingCreator: true }]) {
    const h = await harness();
    const conv = await h.repo.getConversation(user);
    await h.repo.upsertConversation({ ...conv!, ...changes });
    assert.equal((await h.send()).reason, 'live1212_conversation_protected');
    assert.equal(h.sent.length, 0);
  }
  const paid = await harness();
  paid.setSharedPurchase();
  assert.equal((await paid.send()).reason, 'live1212_buyer');
  const newer = await harness();
  newer.setConflictingRaw();
  assert.equal((await newer.send()).reason, 'live1212_history_changed');
  const shadow = await harness('SHADOW');
  await shadow.runner.runOnce();
  assert.equal(shadow.sent.length, 0);
});

test('resultado incerto não ganha segundo envio e a janela é revalidada após reservar', async () => {
  const h = await harness();
  h.setResult({ ok: false, uncertain: true, errorCode: 'TIMEOUT' });
  assert.equal((await h.send()).reason, 'uncertain_send');
  assert.equal((await h.send()).reason, 'live1212_intent_uncertain');
  assert.equal(h.sent.length, 1);
  const late = await harness();
  let checks = 0;
  const result = await late.engine.sendLive1212Reminder(entry, late.clock, async () => {
    if (++checks === 2) late.setTime('14:12:00');
    return true;
  });
  assert.equal(result.reason, 'live1212_signal_or_window_closed');
  assert.equal(late.sent.length, 0);
});

test('aceite ao convite reconhecido em webhook não avança o Ritual', async () => {
  const h = await harness();
  h.setTime('12:01:10');
  await h.repo.appendLedgerMessage({
    igUserId: user, direction: 'OUTBOUND_BOT', metaMid: invite.id, bodyText: invite.text, occurredAt: invite.createdAt,
  });
  const event: NormalizedEvent = {
    eventKey: `event:${accept.id}`, eventType: 'dm_inbound', igAccountId: account, igUserId: user,
    metaMid: accept.id, isEcho: false, signedMetaWebhook: true, textBody: accept.text,
    occurredAt: accept.createdAt, rawPayload: {},
  };
  const res = await h.engine.processEvent(event, h.clock());
  assert.equal(res.reason, 'live1212_reply_recorded');
  assert.equal((await h.repo.getConversation(user))?.stage, 'WAIT_INTEREST');
  assert.equal(h.aiCalls(), 0);
  assert.equal(h.sent.length, 0);
});

test('API autenticada aceita dados da campanha sem sair da fila nem expandir reviewed-direct', async () => {
  const h = await harness();
  const queue = { async getQueueCounts() { return {}; } } as unknown as QueueDispatcher;
  const app = buildServer({ config: h.config, repo: h.repo, queue, live1212: { store: h.store, runner: h.runner, clock: h.clock } });
  try {
    const url = '/api/dashboard/live1212';
    const headers = { 'x-dashboard-key': 'local-fixture' };
    h.setTime('13:00:00');
    assert.equal((await app.inject({ method: 'POST', url, payload: { entries: [entry] } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { entries: [entry, entry] } })).statusCode, 400);
    assert.equal((await app.inject({ method: 'POST', url: `${url}/signal`, headers, payload: { active: true } })).statusCode, 409);
    const response = await app.inject({ method: 'POST', url, headers, payload: { entries: [entry] } });
    assert.deepEqual(response.json(), { inserted: 1, alreadyStaged: 0, window: 'scheduled' });
    assert.equal((await app.inject({ url, headers })).json().workerEnabled, true);
    assert.equal(h.stageCalls(), 1);
    assert.equal(h.sent.length, 0);
    h.setTime('14:12:01');
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { entries: [entry] } })).statusCode, 410);
  } finally {
    await app.close();
  }
});

test('Meta distingue lista vazia ou transmissão recente de falha de leitura', async (t) => {
  const client = new MetaGraphClient({ graphVersion: 'v22.0', igUserId: account, accessToken: 'local-fixture' });
  let response = Response.json({ data: [] });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const request = new URL(url);
    assert.equal(request.pathname, `/v22.0/${account}/live_media`);
    assert.equal(request.searchParams.get('fields'), 'id,timestamp');
    return response;
  });
  assert.deepEqual(await client.fetchLiveBroadcasts(), []);
  response = Response.json({ data: [{ id: 'broadcast-fixture', timestamp: '2026-12-12T14:00:02+0000' }] });
  assert.deepEqual(await client.fetchLiveBroadcasts(), [date('14:00:02')]);
  response = Response.json({ error: 'rate_limit' }, { status: 429 });
  assert.equal(await client.fetchLiveBroadcasts(), undefined);
});

test('Gatilho LIVE reconhece variações válidas sem disparar em comentários ou perguntas comuns sobre a live', () => {
  for (const ok of [
    'LIVE', 'live', 'Live!', 'LIVE 🧡', '#LIVE', 'Oi, live', 'Eu quero LIVE',
    'Quero a condição da live', 'Manda o link da live por favor', 'LIVE LIVE', 'Palavra LIVE',
  ]) {
    assert.equal(isLive1212OfferTrigger(ok), true, `esperava true para: ${ok}`);
  }
  for (const nope of [
    'Que horas começa a live?', 'A live vai ficar salva?', 'Amei a live!',
    'Adorei a live maravilhosa', 'A live travou', 'Live sem som',
    'Pode me avisar quando começar a live?', 'Não consegui ver a live', 'Oi tudo bem',
  ]) {
    assert.equal(isLive1212OfferTrigger(nope), false, `esperava false para: ${nope}`);
  }
  assert.equal(isLive1212OfferActive(new Date('2026-12-12T12:15:00Z')), true);
  assert.equal(isLive1212OfferActive(new Date('2026-12-13T02:59:59Z')), true);
  assert.equal(isLive1212OfferActive(new Date('2026-12-13T03:00:00Z')), false);
});

function offerHarness() {
  const now = date('14:05:00');
  let clock = now;
  let result: MetaSendResult | undefined;
  let aiCalls = 0;
  const sent: Array<{ channel: 'DM' | 'COMMENT_PRIVATE_REPLY'; target: string; text: string }> = [];
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: account, META_APP_SECRET: 'signed-fixture' });
  const repo = new InMemoryRepository();
  const send = async (channel: 'DM' | 'COMMENT_PRIVATE_REPLY', target: string, text: string) => {
    sent.push({ channel, target, text });
    return result ?? { ok: true, messageId: 'mid_offer_' + sent.length };
  };
  const meta: MetaClient = {
    sendDirectMessage: (id, text) => send('DM', id, text),
    sendPrivateReplyToComment: (id, text) => send('COMMENT_PRIVATE_REPLY', id, text),
    async sendPublicCommentReply() { throw new Error('unexpected public send'); },
  };
  const engine = new FunnelEngine({ config, repo, meta, clock: () => clock,
    ai: { async decide() { aiCalls++; throw new Error('unexpected AI'); } } });
  const dm = (id: string, mid: string, at = now, story = false) => payloadEvent({
    id: account, messaging: [{
      sender: { id }, recipient: { id: account }, timestamp: at.getTime(),
      message: { mid, text: 'LIVE!', ...(story ? { reply_to: { story: { id: 'story_fixture' } } } : {}) },
    }],
  });
  const comment = (id: string, commentId: string, field = 'live_comments', at = now, text = 'LIVE 🧡') => payloadEvent({
    id: account, time: Math.floor(at.getTime() / 1000),
    changes: [{ field, value: { id: commentId, text, from: { id, username: 'fixture' }, media: { id: 'media_fixture' } } }],
  });
  function payloadEvent(event: unknown): NormalizedEvent {
    return { ...parseMetaWebhookPayload({ entry: [event] })[0], signedMetaWebhook: true };
  }
  const start = (id: string, patch: Partial<Awaited<ReturnType<typeof repo.upsertConversation>>> = {}) => repo.upsertConversation({
    igUserId: id, stage: 'OFFER_SENT', activeCampaign: 'RITUAL28', isBuyer: false, isExistingCreator: false,
    optOut: false, reentryCampaigns: [], metadata: {}, createdAt: now, updatedAt: now, ...patch,
  });
  return { now, config, repo, engine, start, sent, dm, comment, aiCalls: () => aiCalls,
    setResult: (value: typeof result) => { result = value; }, setClock: (value: Date) => { clock = value; } };
}

test('LIVE envia a mesma oferta aprovada pelo Direct, respostas de Story, post/Reel e chat da live', async () => {
  const h = offerHarness();
  const expected = 'A condição da live tá liberada! 🧡\n\n' +
    'São 4 caixas de HydroGlow (28 sachês) por R$ 220, em 2x de R$ 110 sem juros, com frete grátis.\n\n' +
    'Se quiser, dá pra adicionar o Copo Follow com adesivos por R$ 39,90 no checkout.\n\n' +
    'Aproveita hoje, 12/12, até 23h59 de Brasília 👇\nhttps://follownutrition.com.br/live1212/';
  await h.start('existing_dm', { isExistingCreator: true, isBuyer: true, stage: 'BOUGHT', holdReason: 'buyer_confirmed' });
  const chat = h.comment('chat_viewer', 'comment_chat');
  assert.equal(chat.isLiveComment, true);
  assert.equal(chat.eventKey, 'live_comment:comment_chat');
  assert.equal(+chat.occurredAt, +h.now);
  assert.equal(classifyEventPriority(chat), 'P1_HOT_DM');
  const reel = h.comment('post_viewer', 'comment_post', 'comments');
  assert.equal(classifyEventPriority(reel), 'P3_COMMENTS');
  for (const event of [h.dm('existing_dm', 'live_dmx'), h.dm('story_viewer', 'live_storyx', h.now, true), reel, chat]) {
    assert.equal((await h.engine.processEvent(event, h.now)).action, 'SENT_LIVE1212_OFFER');
  }
  assert.equal(LIVE1212_OFFER_COPY, expected);
  assert.deepEqual(h.sent, [
    { channel: 'DM', target: 'existing_dm', text: expected },
    { channel: 'DM', target: 'story_viewer', text: expected },
    { channel: 'COMMENT_PRIVATE_REPLY', target: 'comment_post', text: expected },
    { channel: 'COMMENT_PRIVATE_REPLY', target: 'comment_chat', text: expected },
  ]);
  const bought = await h.repo.getConversation('existing_dm');
  assert.equal(bought?.stage, 'BOUGHT');
  assert.equal(bought?.activeCampaign, 'RITUAL28');
  assert.equal(bought?.isExistingCreator, true);
  assert.equal(h.aiCalls(), 0);
});

test('LIVE deduplica por pessoa e preserva pausa local, opt-out, SAC compartilhado e prazo final', async () => {
  const h = offerHarness();
  await h.engine.processEvent(h.comment('viewer', 'comment_viewer'), h.now);
  assert.equal((await h.engine.processEvent(h.dm('viewer', 'again_direct', date('14:22:01')), date('14:22:02'))).reason,
    'duplicate_intent:SENT');
  await h.start('paused', { humanPausedUntil: date('14:20:00') });
  assert.equal((await h.engine.processEvent(h.dm('paused', 'paused_mid'), h.now)).reason, 'live1212_conversation_protected');
  await h.start('optout', { optOut: true, stage: 'STOPPED' });
  assert.equal((await h.engine.processEvent(h.comment('optout', 'opted_chat'), h.now)).reason, 'opt_out_preserved');

  h.repo.resolveCreatorRadar = async (id) => ({ linked: id === 'support', isExistingCreator: false,
    blockReason: id === 'support' ? 'omnichannel_open_case' : undefined });
  assert.equal((await h.engine.processEvent(h.dm('support', 'support_mid'), h.now)).reason, 'omnichannel_open_case');

  assert.equal((await h.engine.processEvent(h.comment('no_keyword', 'other_chat', 'live_comments', h.now, 'Amei a live!'), h.now)).reason,
    'live_comment_no_trigger_keyword');
  assert.equal((await h.engine.processEvent({ ...h.dm('unsigned', 'foo_unsigned'), signedMetaWebhook: false }, h.now)).reason,
    'live1212_source_unproven');
  assert.equal((await h.engine.processEvent(h.dm('expired', 'late_mid', new Date('2026-12-13T03:00:00Z')), new Date('2026-12-13T03:00:00Z'))).reason,
    'live1212_offer_closed');
  const lastSecond = new Date('2026-12-13T02:59:59.999Z');
  h.setClock(new Date('2026-12-13T03:00:00Z'));
  assert.equal((await h.engine.processEvent(h.dm('expired_at_send', 'mid_expiring', lastSecond), lastSecond)).reason,
    'live1212_offer_closed');
  assert.equal(h.sent.length, 1);
  assert.equal(h.aiCalls(), 0);
});

test('Live usa o comentário como destinatário. Um novo pedido pelo Direct funciona após uma recusa definitiva', async () => {
  const h = offerHarness();
  h.setResult({ ok: false, errorCode: '100', errorMessage: 'private response unavailable' });
  assert.equal((await h.engine.processEvent(h.comment('viewer', 'expired_live_comment'), h.now)).reason, 'meta_error:100');
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].channel, 'COMMENT_PRIVATE_REPLY');
  h.setResult(undefined);
  assert.equal((await h.engine.processEvent(h.dm('viewer', 'new_request'), h.now)).action, 'SENT_LIVE1212_OFFER');
  assert.equal(h.sent.length, 2);
  assert.equal(h.sent[1].channel, 'DM');
  const receipts = await h.repo.getRecentIntents(5);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].channel, 'DM');
  assert.equal(receipts[0].status, 'SENT');
});

test('Efeito incerto no chat da live impede repetição por comentário ou Direct', async () => {
  const h = offerHarness();
  h.setResult({ ok: false, uncertain: true, errorCode: 'TIMEOUT' });
  assert.equal((await h.engine.processEvent(h.comment('viewer', 'live_inflight'), h.now)).reason, 'uncertain_send');
  assert.equal((await h.engine.processEvent(h.dm('viewer', 'direct_inflight'), h.now)).reason, 'live1212_conversation_protected');
  assert.equal(h.sent.length, 1);
});

test('Webhook assinado aceita live_comments, deduplica a variante comments/LIVE e mantém a conta correta', async (t) => {
  const h = offerHarness();
  const actions: (string | undefined)[] = [];
  const queue: QueueDispatcher = {
    async enqueueEvent(event) {
      const result = await h.engine.processEvent(event, h.now);
      actions.push(result.action);
      return { queue: classifyEventPriority(event), jobId: event.eventKey };
    },
    async getQueueCounts() { return {} as Awaited<ReturnType<QueueDispatcher['getQueueCounts']>>; },
    async close() {},
  };
  const app = buildServer({ config: h.config, repo: h.repo, queue });
  t.after(() => app.close());
  const submit = (entry: unknown, valid = true) => {
    const payload = JSON.stringify({ entry: [entry] });
    const signature = valid ? createHashForFixture(payload) : 'sha256=invalid';
    return app.inject({ method: 'POST', url: '/webhook/meta', payload,
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature } });
  };
  const base = { id: account, time: Math.floor(h.now.getTime() / 1000) };
  const value = { id: 'native_chat_1', from: { id: user, username: 'test_fixture' }, text: 'LIVE!',
    media: { id: 'media_fixture', media_product_type: 'LIVE' } };
  const live = { ...base, changes: [{ field: 'live_comments', value }] };
  assert.equal((await submit(live, false)).statusCode, 401);
  assert.equal((await submit(live)).json().enqueued, 1);
  assert.equal((await submit({ ...base, changes: [{ field: 'comments', value }] })).json().duplicates, 1);
  assert.equal((await submit({ id: account, changes: [{ field: 'live_comments', value }] })).json().enqueued, 0);
  assert.equal((await submit({ ...base, changes: [{ field: 'live_comments', value: { ...value, id: 'unrelated', text: 'RITUAL' } }] })).json().enqueued, 0);
  const dm = { sender: { id: 'other_user' }, timestamp: h.now.getTime(), message: { mid: 'live_dm_ingress', text: 'LIVE' } };
  assert.equal((await submit({ ...base, messaging: [{ ...dm, recipient: { id: 'wrong_account' } }] })).json().enqueued, 0);
  assert.equal((await submit({ ...base, messaging: [{ ...dm, recipient: { id: account } }] })).json().enqueued, 1);
  assert.deepEqual(actions, ['SENT_LIVE1212_OFFER', 'SENT_LIVE1212_OFFER']);
});

function createHashForFixture(payload: string) {
  return 'sha256=' + createHmac('sha256', 'signed-fixture').update(payload).digest('hex');
}
