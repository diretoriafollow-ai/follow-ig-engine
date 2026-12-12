import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES, renderOfferMessage } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { buildServer } from '../src/server.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { acceptsLive1212, Live1212Runner, type Live1212Recipient, type Live1212Store } from '../src/services/live1212.ts';
import { MetaGraphClient, type MetaClient, type MetaSendResult, type NativeDirectMessage } from '../src/services/meta-client.ts';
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
