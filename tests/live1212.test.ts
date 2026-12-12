import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { buildServer } from '../src/server.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { acceptsLive1212, Live1212Runner, type Live1212Recipient, type Live1212Store } from '../src/services/live1212.ts';
import { MetaGraphClient, type MetaClient, type MetaSendResult, type NativeDirectMessage } from '../src/services/meta-client.ts';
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
  let aiCalls = 0;
  let stageCalls = 0;
  let pending = true;
  const observed: string[] = [];
  const sent: string[] = [];
  const config = loadConfig({ ENGINE_MODE: mode, DASHBOARD_API_KEY: 'local-fixture', IG_USER_ID: account });
  const repo = Object.assign(new InMemoryRepository(), {
    live1212SharedPurchase: async () => sharedPurchase,
    live1212RawHistoryConflict: async () => conflictingRaw,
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
    engine, repo, runner, store, config, clock, observed, sent, stageCalls: () => stageCalls, aiCalls: () => aiCalls,
    setTime: (value: string) => { now = date(value); },
    setHistory: (value: typeof history) => { history = value; },
    setBroadcasts: (value: typeof broadcasts) => { broadcasts = value; },
    setOperator: (value: typeof operator) => { operator = value; },
    setResult: (value: typeof result) => { result = value; },
    setConflictingRaw: () => { conflictingRaw = true; },
    setSharedPurchase: () => { sharedPurchase = true; },
    send: () => engine.sendLive1212Reminder(entry, clock, async () => true),
  };
}

test('reconhece apenas confirmações inequívocas do lembrete', () => {
  for (const text of ['Pode sim', 'Pode mandar', 'Claro! Pode mandar', 'Sim, me manda', 'Manda sim', 'Sim, quero', 'Me avisa quando começarem']) {
    assert.equal(acceptsLive1212(text), true, text);
  }
  for (const text of ['Vou tentar', 'Não', 'Agora não', 'Ok', 'Sim, mas quero saber do preço', 'Sim?', 'Obrigado', '🧡']) {
    assert.equal(acceptsLive1212(text), false, text);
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
    [{ ...accept, id: 'mid_posterior', text: 'Obrigada 🧡', createdAt: date('12:01:04') }, accept, invite], undefined]) {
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
