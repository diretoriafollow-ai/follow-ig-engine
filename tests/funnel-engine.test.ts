import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { classifyEventPriority } from '../src/queues/priority-router.ts';
import { p0ReviewKey, queueCommercialRecovery } from '../src/services/p0-direct-recovery.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import {
  MetaGraphClient,
  type MetaClient,
  type MetaSendResult,
  type NativeDirectMessage,
  type ReviewedRitualComment,
  type RitualReelProof,
  extractInstagramShareReferencesFromText,
  parseMetaWebhookPayload,
  verifyMetaWebhookSignature,
} from '../src/services/meta-client.ts';
import { buildServer } from '../src/server.ts';
import type { InstagramShareReference, NormalizedEvent } from '../src/types.ts';

const officialMediaId = '180000000000001';
class MockMetaClient implements MetaClient {
  sent: Array<{ channel: string; target: string; text: string; messageId: string }> = [];
  nextResult?: MetaSendResult;
  directHistory: NativeDirectMessage[] | undefined = [];
  directShares: InstagramShareReference[] = [];
  verifiedStoreComment?: ReviewedRitualComment;
  reelProof?: RitualReelProof;

  async fetchReviewedRitualComment() {
    return this.verifiedStoreComment;
  }

  async fetchDirectHistory() {
    return this.directHistory;
  }

  async fetchDirectShareReferences() {
    return this.directShares;
  }

  async verifyRitualReel(refs: InstagramShareReference[]) {
    if (this.reelProof) return this.reelProof;
    return refs.some((r) => r.permalink ? r.permalink === 'FollowOne' : r.mediaId === officialMediaId)
      ? 'verified' as const : 'media_not_owned_or_not_reel' as const;
  }

  private record(channel: string, target: string, text: string): MetaSendResult {
    if (this.nextResult) {
      const r = this.nextResult;
      this.nextResult = undefined;
      return r;
    }
    const messageId = `mid_${this.sent.length + 1}`;
    this.sent.push({ channel, target, text, messageId });
    return { ok: true, messageId };
  }

  async sendDirectMessage(recipientId: string, text: string) {
    return this.record('DM', recipientId, text);
  }
  async sendPrivateReplyToComment(commentId: string, text: string) {
    return this.record('COMMENT_PRIVATE_REPLY', commentId, text);
  }
  async sendPublicCommentReply(commentId: string, text: string) {
    return this.record('COMMENT_PUBLIC_REPLY', commentId, text);
  }
}

class MockAiBrain implements AiBrain {
  calls = 0;
  nextDecision: Awaited<ReturnType<AiBrain['decide']>> = {
    action: 'REPLY_ONLY',
    replyText:
      'O HydroGlow é super prático: basta misturar 1 sachê na água gelada! Você quer conhecer para uso pessoal ou tem interesse no Ritual 28 Dias do #teamFollow? 🧡',
    reason: 'mock_faq',
    intentTag: 'product_usage',
    estimatedCostBrl: 0.002,
    provider: 'gemini',
  };

  async decide() {
    this.calls += 1;
    return this.nextDecision;
  }
}

function makeEvent(partial: Partial<NormalizedEvent> & { igUserId: string }): NormalizedEvent {
  const now = new Date('2026-12-02T15:00:00Z');
  return {
    eventKey: partial.eventKey || `ev:${Math.random()}`,
    eventType: partial.eventType || 'dm_inbound',
    igAccountId: 'ig_follow_official',
    igUserId: partial.igUserId,
    metaMid: partial.metaMid || `m_${Math.random()}`,
    replyToMid: partial.replyToMid,
    signedMetaWebhook: partial.signedMetaWebhook,
    instagramShares: partial.instagramShares,
    directReview: partial.directReview,
    commentId: partial.commentId,
    mediaId: partial.mediaId,
    textBody: partial.textBody ?? '',
    isEcho: partial.isEcho ?? false,
    occurredAt: partial.occurredAt || now,
    rawPayload: {},
  };
}

function createLiveHarness() {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', AI_PROVIDER: 'gemini', IG_USER_ID: 'ig_follow_official' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMetaClient();
  const ai = new MockAiBrain();
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-02T15:00:00Z');
  return { config, repo, meta, ai, engine, now };
}

function reelPayload(igUserId: string, mid: string, occurredAt: Date,
  attachments: unknown[] = [{ type: 'ig_post', payload: { ig_post_media_id: officialMediaId } }]) {
  const accountId = 'ig_follow_official';
  return { entry: [{ id: accountId, messaging: [{
    sender: { id: igUserId }, recipient: { id: accountId }, timestamp: occurredAt.getTime(),
    message: { mid, attachments },
  }] }] };
}

function reelEvent(igUserId: string, mid: string, occurredAt: Date, attachments?: unknown[]): NormalizedEvent {
  const [event] = parseMetaWebhookPayload(reelPayload(igUserId, mid, occurredAt, attachments));
  return { ...event, signedMetaWebhook: true };
}

test('Webhook assinado de Reel abre o Direct e deduplica o mesmo MID na ingestão', async (t) => {
  const { config, engine, repo, meta, now } = createLiveHarness();
  const secret = 'fixture-secret';
  const app = buildServer({
    config: { ...config, metaAppSecret: secret }, repo,
    queue: {
      async enqueueEvent(event) {
        await engine.processEvent(event, now);
        return event.eventKey;
      },
      async getQueueCounts() { return {}; },
    },
  });
  t.after(() => app.close());
  const body = JSON.stringify(reelPayload('signed_lead', 'signed_mid', now));
  const inject = (signature: string) => app.inject({
    method: 'POST', url: '/webhook/meta', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    payload: body,
  });
  assert.equal((await inject('sha256=invalid')).statusCode, 401);
  const signature = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal((await inject(signature)).json().enqueued, 1);
  assert.equal((await inject(signature)).json().duplicates, 1);
  assert.deepEqual(meta.sent.map((m) => m.text), [OFFICIAL_COPIES.inviteStandard]);
});

test('A prova aceita o acervo oficial sem palavra-chave e mantém negativas explícitas', async (t) => {
  const officialCaption = 'Quer saber como entrar? Comente a palavra “RITUAL” aqui 👇';
  const rows = [
    { id: officialMediaId, permalink: 'https://www.instagram.com/reel/FollowOne/', media_product_type: 'REELS', caption: officialCaption },
    { id: '180000000000002', media_product_type: 'FEED', caption: officialCaption },
    { id: '180000000000003', media_product_type: 'REELS', caption: 'O Ritual do mês está lindo. Compartilhe com uma amiga.' },
    { id: '180000000000004', media_product_type: 'REELS', caption: 'Não comente RITUAL. Comente sua rotina abaixo.' },
    { id: '180000000000005', media_product_type: 'REELS', caption: 'Não envie no Direct.' },
    { id: '180000000000006', media_product_type: 'REELS', caption: 'Não se esqueça de mandar esse vídeo no Direct.' },
  ];
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (new URL(url).pathname !== '/v22.0/me/media') return new Response(null, { status: 404 });
    return Response.json({ data: rows });
  });
  const meta = new MetaGraphClient({ igUserId: 'ig_follow_official', graphVersion: 'v22.0', accessToken: 'fixture' });
  assert.equal(await meta.verifyRitualReel([{ mediaId: officialMediaId }]), 'verified');
  assert.equal(await meta.verifyRitualReel([{ permalink: 'FollowOne' }]), 'verified');
  for (const mediaId of ['180000000000002', '180000000000003', '180000000000006']) {
    assert.equal(await meta.verifyRitualReel([{ mediaId }]), 'verified');
  }
  for (const mediaId of ['180000000000004', '180000000000005']) {
    assert.equal(await meta.verifyRitualReel([{ mediaId }]), 'ritual_cta_missing');
  }
  assert.equal(await meta.verifyRitualReel([{ permalink: 'foreign' }]), 'media_not_owned_or_not_reel');
  assert.equal(fetchMock.mock.callCount(), 1);
  const [igReel] = parseMetaWebhookPayload(reelPayload('lead', 'mid', new Date(), [
    { type: 'ig_reel', payload: { video_id: officialMediaId, url: 'https://www.instagram.com/reel/FollowOne/?igsh=fixture' } },
  ]));
  assert.deepEqual(igReel.instagramShares, [{ mediaId: officialMediaId, permalink: 'FollowOne' }]);
});

test('Extrai URL pura e IDs de Reel oficiais sem converter Story, texto misto ou hosts parecidos', () => {
  for (const path of ['/reel/FollowOne/', '/reels/FollowOne', '/p/FollowOne', '/follownutrition.br/reel/FollowOne/']) {
    assert.deepEqual(extractInstagramShareReferencesFromText('https://www.instagram.com' + path + '?igsh=fixture'),
      [{ mediaId: undefined, permalink: 'FollowOne' }]);
  }
  for (const text of [
    'olha https://www.instagram.com/reel/FollowOne/', 'https://www.instagram.com/stories/reel/FollowOne/',
    'https://instagram.com.example.test/reel/FollowOne', 'https://lookaside.fbsbx.com/ig_messaging_cdn/123',
    'https://evil@instagram.com/reel/FollowOne',
  ]) assert.deepEqual(extractInstagramShareReferencesFromText(text), []);
  const [event] = parseMetaWebhookPayload(reelPayload('lead', 'opaque_mid', new Date(), [
    { type: 'ig_reel', payload: { reel_video_id: officialMediaId, video_id: '180000000000666', url: 'https://lookaside.fbsbx.com/video' } },
    { type: 'reel', payload: { id: officialMediaId, link: 'https://instagram.com/reels/FollowOne' } },
  ]));
  assert.equal(event.eventType, 'reel_share');
  assert.deepEqual(event.instagramShares, [
    { mediaId: officialMediaId, permalink: undefined },
    { mediaId: officialMediaId, permalink: 'FollowOne' },
  ]);
  const [mention] = parseMetaWebhookPayload(reelPayload('lead', 'story_mid', new Date(), [
    { type: 'share', payload: { id: officialMediaId, link: 'https://www.instagram.com/stories/follow/123/' } },
  ]));
  assert.equal(mention.eventType, 'story_mention');
  assert.equal(mention.instagramShares, undefined);
  const textOnly = reelPayload('lead', 'text_mid', new Date(), []);
  Object.assign(textOnly.entry[0].messaging[0].message, { text: 'https://www.instagram.com/p/FollowOne/' });
  assert.equal(parseMetaWebhookPayload(textOnly)[0].eventType, 'reel_share');
  textOnly.entry[0].messaging[0].recipient.id = 'wrong_recipient';
  assert.deepEqual(parseMetaWebhookPayload(textOnly), []);
});

test('Reel retoma pré-lançamento e convite sem resposta e deduplica compartilhamentos consecutivos', async () => {
  const { engine, repo, meta, ai, now } = createLiveHarness();
  for (const [igUserId, stage] of [['old_launch', 'NEW'], ['waiting', 'WAIT_INTEREST']] as const) {
    const old = new Date(now.getTime() - 3 * 86_400_000);
    await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read', occurredAt: old }), old);
    const conv = (await repo.getConversation(igUserId))!;
    conv.stage = stage;
    conv.lastOutboundAt = old;
    await repo.upsertConversation(conv);
    await repo.appendLedgerMessage({
      igUserId, direction: 'OUTBOUND_HUMAN', metaMid: `old_${igUserId}`, bodyText: 'Abrimos em breve 🧡', occurredAt: old,
    });
    const event = reelEvent(igUserId, `first_${igUserId}`, now);
    assert.equal((await engine.processEvent(event, now)).action, 'SENT_REEL_INVITE');
    assert.equal((await engine.processEvent(event, now)).reason, 'reel_already_waiting_reply');
    const later = new Date(now.getTime() + 5000);
    assert.equal((await engine.processEvent(reelEvent(igUserId, `next_${igUserId}`, later), later)).reason, 'reel_already_waiting_reply');
    assert.deepEqual(meta.sent.filter((m) => m.target === igUserId).map((m) => m.text), [OFFICIAL_COPIES.inviteStandard]);
    const daysLater = new Date(now.getTime() + 2 * 86_400_000);
    const newShare = reelEvent(igUserId, `days_later_${igUserId}`, daysLater);
    assert.equal((await engine.processEvent(newShare, daysLater)).action, 'SENT_REEL_INVITE');
    assert.equal((await engine.processEvent(newShare, daysLater)).reason, 'reel_already_waiting_reply');
    assert.equal(meta.sent.filter((m) => m.target === igUserId).length, 2);
  }
  assert.equal(ai.calls, 0);
});

test('Reel usa a etapa comprovada e ofertas e links antigos não bloqueiam o novo ciclo', async () => {
  const { engine, repo, meta, now } = createLiveHarness();
  const igUserId = 'previous_offer_checkout';
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
  const dm = (textBody: string, seconds: number, replyToMid?: string) =>
    engine.processEvent(makeEvent({ igUserId, textBody, occurredAt: at(seconds), replyToMid }), at(seconds));
  const share = (mid: string, seconds: number) => engine.processEvent(reelEvent(igUserId, mid, at(seconds)), at(seconds));
  await dm('RITUAL', 0);
  assert.equal((await dm('Sim', 1)).action, 'SENT_OFFER');
  assert.equal((await share('offer_context', 2)).action, 'SENT_REEL_OFFER_PROMPT');
  assert.equal(meta.sent.at(-1)?.text, 'Quer que eu te envie o link pra iniciar?');
  assert.equal((await dm('Pode enviar', 3)).action, 'SENT_LINK');
  const recentLink = await share('checkout_context', 4);
  assert.equal(recentLink.action, 'SENT_REEL_CHECKOUT_PROMPT');
  assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
  assert.equal((await dm('Ainda não recebi o link', 5, recentLink.metaMessageId)).action, 'SENT_LINK_RESEND');
  const reentry = await share('fresh_cycle', 86_400);
  assert.equal(reentry.action, 'SENT_REEL_INVITE');
  assert.equal(meta.sent.at(-1)?.text, OFFICIAL_COPIES.inviteStandard);
  assert.equal((await dm('Ainda não recebi o link', 86_401)).reason, 'missing_link_context_unproven');
  const offer = await dm('Sim', 86_402, reentry.metaMessageId);
  assert.equal(offer.action, 'SENT_OFFER');
  assert.equal((await dm('Pode enviar', 86_403, offer.metaMessageId)).action, 'SENT_LINK');
  assert.equal((await repo.getSendReceipt(`${igUserId}:RITUAL28:LINK:reel:fresh_cycle`))?.status, 'SENT');
  assert.equal(meta.sent.filter((m) => m.text.includes('R$233,92')).length, 2);
});

test('Compra por Story, anúncio e Pedidos fica com origem, e a parceria mantém a palavra Ritual', async () => {
  const { engine, repo, meta, now } = createLiveHarness();
  for (const [source, eventType] of [['story_reply', 'story_reply'], ['click_to_direct', 'dm_inbound'], ['direct_requests', 'dm_inbound']] as const) {
    const event = {
      ...makeEvent({ igUserId: source, eventType, textBody: 'COMPRAR', occurredAt: now, signedMetaWebhook: true }),
      inboxFolder: source === 'direct_requests' ? 'requests' as const : undefined,
      adReferral: source === 'click_to_direct',
    };
    assert.equal(classifyEventPriority(event), 'P1_HOT_DM');
    assert.equal((await engine.processEvent(event, now)).action, 'SENT_B2C_OPTIONS');
    assert.equal((await repo.getConversation(source))?.entrySource, source);
  }
  const creator = makeEvent({ igUserId: 'prospect', eventType: 'story_reply', textBody: 'RITUAL', occurredAt: now });
  assert.equal((await engine.processEvent(creator, now)).action, 'SENT_INVITE');
  assert.equal(meta.sent.at(-1)?.text, OFFICIAL_COPIES.inviteStandard);
});

test('Comentário de compra em CTA verificada tem uma resposta privada e Reel de produto leva à loja', async () => {
  const { engine, repo, meta, now } = createLiveHarness();
  Object.assign(repo, { hasRitualCommentConflict: async () => false });
  const comment = makeEvent({ igUserId: 'buyer_comment', signedMetaWebhook: true, eventType: 'comment',
    commentId: 'private_comment', mediaId: officialMediaId, textBody: 'COMPRAR', occurredAt: now });
  const proof = { id: 'private_comment', fromId: 'buyer_comment', text: 'COMPRAR', mediaId: officialMediaId, timestamp: now.toISOString() };
  meta.verifiedStoreComment = { ...proof, storeCta: false };
  assert.equal((await engine.processEvent(comment, now)).reason, 'store_comment_cta_unproven');
  meta.verifiedStoreComment = { ...proof, storeCta: true };
  assert.equal((await engine.processEvent(comment, now)).action, 'SENT_B2C_OPTIONS');
  assert.equal(meta.sent[0]?.channel, 'COMMENT_PRIVATE_REPLY');
  assert.equal((await repo.getConversation('buyer_comment'))?.entrySource, 'comment_store');
  assert.equal((await repo.getDueFollowups(new Date(now.getTime()+24*60*60_000))).length, 0);

  meta.reelProof = 'verified_store';
  assert.equal((await engine.processEvent(reelEvent('store_reel', 'store_reel_mid', now), now)).action, 'SENT_B2C_OPTIONS');
  assert.equal((await repo.getConversation('store_reel'))?.entrySource, 'reel_store');
  assert.equal(meta.sent.length, 2);
});

test('Resgate recorrente usa a chave da revisão individual e enfileira uma vez', async () => {
  const repo = Object.assign(new InMemoryRepository(true), {
    listP0RecoveryCandidates: async (_account: string, _now: Date, limit: number, automated: boolean) => {
      assert.equal(limit, 10);
      assert.equal(automated, true);
      return [{ igUserId: 'eligible', latestMid: 'native', reason: 'commercial_context_unproven' }];
    },
  });
  const queued: NormalizedEvent[] = [];
  const queue = { enqueueEvent: async (event: NormalizedEvent) => { queued.push(event); return event.eventKey; },
    getQueueCounts: async () => ({}) };
  assert.equal(await queueCommercialRecovery(repo, queue, 'own'), 1);
  assert.equal(await queueCommercialRecovery(repo, queue, 'own'), 0);
  assert.equal(queued[0].eventKey, p0ReviewKey('eligible', 'native'));
  assert.equal(queued[0].directReview?.latestMid, 'native');
});

test('Reel não repete um convite recente de outra entrada e pode retomar depois do intervalo', async () => {
  const { engine, meta, now } = createLiveHarness();
  const igUserId = 'reel_after_regular_invite';
  const at = (minutes: number) => new Date(now.getTime()+minutes*60_000);
  const invite = makeEvent({ igUserId, textBody:'RITUAL', occurredAt:now });
  assert.equal((await engine.processEvent(invite, now)).action,'SENT_INVITE');
  assert.equal((await engine.processEvent(reelEvent(igUserId,'reel_at_five',at(5)),at(5))).reason,'reel_already_waiting_reply');
  assert.equal(meta.sent.length,1);
  assert.equal((await engine.processEvent(reelEvent(igUserId,'reel_at_sixteen',at(16)),at(16))).action,'SENT_REEL_INVITE');
  assert.equal(meta.sent.length,2);
});

test('Reel elegível retoma o convite e o aceite do follow-up da oferta chega ao checkout', async () => {
  const { config, engine, repo, meta, now } = createLiveHarness();
  const runner = new FollowupRunner({config,repo,meta});
  const igUserId = 'reel_to_checkout';
  const at = (minutes: number) => new Date(now.getTime()+minutes*60_000);
  assert.equal((await engine.processEvent(reelEvent(igUserId,'intentional_reel',now),now)).action,'SENT_REEL_INVITE');
  assert.equal((await runner.runOnce(at(59))).sent,0);
  assert.equal((await runner.runOnce(at(60))).sent,1);
  const invite = meta.sent.at(-1)!;
  const dm = (textBody: string, minutes: number, replyToMid?: string) =>
    engine.processEvent(makeEvent({igUserId,textBody,replyToMid,occurredAt:at(minutes)}),at(minutes));
  assert.equal((await dm('Pode me passar',61,invite.messageId)).action,'SENT_OFFER');
  assert.equal((await runner.runOnce(at(106))).sent,1);
  const reminder = meta.sent.at(-1)!;
  assert.equal(reminder.text,OFFICIAL_COPIES.offerLinkPrompt);
  assert.equal((await dm('Sim',107,reminder.messageId)).action,'SENT_LINK');
  assert.match(meta.sent.at(-1)!.text,/follownutrition\.com\.br\/ritual28\//);
});

test('Pedido de compra do produto entra na loja, escolhe kit e link quebrado recebe reenvio curto e único', async () => {
  const { config, engine, repo, meta, ai, now } = createLiveHarness();
  const runner = new FollowupRunner({config,repo,meta,refreshBuyer:async()=>false});
  const igUserId = 'b2c_link_recovery';
  const at = (minutes: number) => new Date(now.getTime()+minutes*60_000);
  const dm = (textBody: string, minutes: number, replyToMid?: string) =>
    engine.processEvent(makeEvent({igUserId,textBody,replyToMid,occurredAt:at(minutes)}),at(minutes));
  const first = await dm('Oi, quero comprar o HydroGlow!',0);
  assert.equal(first.action,'SENT_B2C_OPTIONS');
  assert.equal((await repo.getConversation(igUserId))?.activeCampaign,'B2C_LOJA');
  const kitPick = await dm('4 caixas', 1);
  assert.equal(kitPick.action, 'SENT_B2C_STORE_LINK');
  assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/garrafa28\//);
  assert.equal((await runner.runOnce(at(31))).sent,1);
  assert.equal(meta.sent.at(-1)!.text,OFFICIAL_COPIES.followupB2cCheckout);
  assert.equal((await dm('O link não abriu',32)).action,'SENT_B2C_STORE_LINK');
  assert.match(meta.sent.at(-1)!.text,/https:\/\/follownutrition\.com\.br\/garrafa28\//);
  assert.doesNotMatch(meta.sent.at(-1)!.text,/Team Follow/i);
  assert.equal((await dm('Não consigo abrir o link',33)).reason,'duplicate_intent:SENT');
  assert.equal(ai.calls,0);
});

test('Reels posteriores continuam retidos com intenção de envio anterior sem resultado', async () => {
  const { engine, meta, repo, now } = createLiveHarness();
  const igUserId = 'pending_reel';
  await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read' }), now);
  const conv = (await repo.getConversation(igUserId))!;
  const key = `${igUserId}:RITUAL28:REEL_INVITE:previous_share`;
  conv.metadata = { reelPromptMid: 'previous_share', reelPromptKey: key, reelPromptAt: now.toISOString() };
  await repo.upsertConversation(conv);
  await repo.reserveSendIntent({
    idempotencyKey: key, igUserId, campaignCode: 'RITUAL28', stepName: 'REEL_INVITE',
    channel: 'DM', status: 'RESERVED', renderedText: OFFICIAL_COPIES.inviteStandard, decisionSource: 'RULE',
  });
  const nextDay = new Date(now.getTime() + 86_400_000);
  const result = await engine.processEvent(reelEvent(igUserId, 'new_share', nextDay), nextDay);
  assert.equal(result.reason, 'reel_previous_send_unconfirmed');
  assert.equal(meta.sent.length, 0);
});

test('Reel tem pergunta contextual de duas caixas e preserva a condição do checkout', async () => {
  const { engine, meta, now } = createLiveHarness();
  const igUserId = 'small_reel';
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
  const dm = (textBody: string, seconds: number) =>
    engine.processEvent(makeEvent({ igUserId, textBody, occurredAt: at(seconds) }), at(seconds));
  await dm('RITUAL', 0);
  await dm('Sim', 1);
  assert.equal((await dm('Ficou caro', 2)).action, 'SENT_DOWNSELL');
  assert.match(meta.sent.at(-1)!.text, /R\$119,00/);
  assert.doesNotMatch(meta.sent.at(-1)!.text, /Vaga confirmada|https:\/\//);
  assert.equal((await engine.processEvent(reelEvent(igUserId, 'smaller_prompt', at(3)), at(3))).action, 'SENT_REEL_DOWNSELL_PROMPT');
  assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
  assert.equal((await dm('Sim', 4)).action, 'SENT_DOWNSELL_LINK');
  assert.match(meta.sent.at(-1)!.text, /promocode=RITUAL2/);
});

test('Compartilhamento sem prova, fora da janela ou com conversa protegida é silencioso', async () => {
  const { engine, repo, meta, now } = createLiveHarness();
  const expired = new Date(now.getTime() - 24 * 60 * 60_000);
  const events = [
    { ...reelEvent('unsigned', 'unsigned_reel', now), signedMetaWebhook: false },
    reelEvent('expired', 'expired_reel', expired),
    reelEvent('foreign', 'foreign_reel', now, [{ type: 'ig_post', payload: { ig_post_media_id: '180000000000998', title: 'Comenta RITUAL' } }]),
    reelEvent('cdn', 'cdn_reel', now, [{ type: 'share', payload: { url: `https://lookaside.fbsbx.com/ig_messaging_cdn/?asset_id=${officialMediaId}` } }]),
    reelEvent('facebook', 'facebook_reel', now, [{ type: 'reel', payload: { link: 'https://www.facebook.com/reel/123456' } }]),
  ];
  for (const event of events) assert.equal((await engine.processEvent(event, now)).status, 'IGNORED');
  for (const [igUserId, patch] of Object.entries({
    paused: { humanPausedUntil: new Date(now.getTime() + 1000) }, optOut: { optOut: true },
    buyer: { isBuyer: true }, creator: { isExistingCreator: true }, b2c: { activeCampaign: 'B2C_LOJA' },
    uncertain: { holdReason: 'uncertain_send' },
  })) {
    await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read' }), now);
    const conv = (await repo.getConversation(igUserId))!;
    await repo.upsertConversation({ ...conv, ...patch });
    const outcome = await engine.processEvent(reelEvent(igUserId, `reel_${igUserId}`, now), now);
    assert.equal(outcome.status, igUserId === 'creator' ? 'IGNORED' : 'HELD');
  }
  assert.equal(meta.sent.length, 0);
});

test('Revisão individual de Reel exige histórico nativo atual e referência autenticada', async () => {
  const { engine, repo, meta, now } = createLiveHarness();
  for (const [igUserId, signed] of [['saved_reel', true], ['native_reel', false]] as const) {
    const original = { ...reelEvent(igUserId, `share_${igUserId}`, new Date(now.getTime() + 120)), signedMetaWebhook: signed };
    await repo.recordRawEventIfNew(original);
    await engine.processEvent(makeEvent({ igUserId, textBody: '', occurredAt: original.occurredAt }), original.occurredAt);
    const review = makeEvent({ igUserId, directReview: { action: 'resume', latestMid: original.metaMid! } });
    const reviewedAt = new Date(now.getTime() + 5000);
    meta.directHistory = [{ id: 'changed', fromId: igUserId, createdAt: reviewedAt, text: 'Outra mensagem' }];
    assert.equal((await engine.processEvent(review, reviewedAt)).reason, 'review_history_changed_or_unavailable');
    meta.directHistory = [{ id: original.metaMid!, fromId: igUserId, createdAt: now, text: '' }];
    meta.directShares = [];
    if (!signed) {
      assert.equal((await engine.processEvent(review, reviewedAt)).reason, 'review_share_reference_unproven');
      meta.directShares = [{ mediaId: officialMediaId }];
    }
    const outcome = await engine.processEvent(review, reviewedAt);
    assert.equal(outcome.action, 'SENT_REEL_INVITE', outcome.reason);
  }
  assert.equal(meta.sent.length, 2);
});

test('Link puro da Follow e compartilhamento sem referência no webhook entram pelo mesmo fluxo', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  const pure = (igUserId: string, id: string, signedMetaWebhook = true) => makeEvent({
    igUserId, signedMetaWebhook, textBody: 'https://instagram.com/reels/' + id + '/?igsh=fixture',
  });
  assert.equal((await engine.processEvent(pure('third', 'ForeignOne'), now)).reason, 'reel_media_not_owned_or_not_reel');
  assert.equal((await engine.processEvent(pure('unsigned_link', 'FollowOne', false), now)).reason, 'reel_reference_unproven');
  assert.equal((await engine.processEvent(pure('own_link', 'FollowOne'), now)).action, 'SENT_REEL_INVITE');
  assert.equal((await engine.processEvent({
    ...reelEvent('foreign_text', 'foreign_mid', now, [{ type: 'reel', payload: { link: 'https://instagram.com/reel/ForeignOne' } }]),
    textBody: 'RITUAL',
  }, now)).reason, 'reel_media_not_owned_or_not_reel');

  meta.directHistory = undefined;
  assert.equal((await engine.processEvent(pure('history_unavailable', 'FollowOne'), now)).reason, 'reel_history_unavailable');
  meta.directHistory = [];

  const attachment = reelEvent('fallback_lead', 'fallback_mid', now, [{ type: 'ig_reel', payload: { url: 'https://lookaside.fbsbx.com/cdn' } }]);
  assert.equal((await engine.processEvent(attachment, now)).reason, 'reel_reference_unproven');
  meta.directShares = [{ mediaId: officialMediaId }];
  assert.equal((await engine.processEvent(attachment, now)).action, 'SENT_REEL_INVITE');
  assert.equal(meta.sent.length, 2);
  assert.equal(ai.calls, 0);
});

test('Rajada recente do lead preserva o Reel e segura recusa, compra, risco ou resposta da Follow', async () => {
  const { engine, repo, meta, ai, config, now } = createLiveHarness();
  const at = (ms: number) => new Date(now.getTime() + ms);
  const fixtures: Array<[string, string, number, boolean, string]> = [
    ['hello', 'Oi', 3000, false, 'SENT_REEL_INVITE'],
    ['interested', 'Quero participar', 5000, false, 'SENT_REEL_INVITE'],
    ['another_reel', '', 8000, false, 'SENT_REEL_INVITE'],
    ['operator', 'Enviei os detalhes', 2000, true, 'reel_history_newer'],
    ['late', 'Oi', 300_000, false, 'reel_history_newer'],
    ['declined', 'Agora não. Obrigada.', 2000, false, 'reel_history_newer'],
    ['deferred', 'Vou ler com calma depois.', 2000, false, 'reel_history_newer'],
    ['done', 'Já realizei a compra', 2000, false, 'reel_history_newer'],
    ['prior_buyer', 'Já realizei a compra', -29 * 60_000, false, 'reel_conversation_protected'],
    ['optout', 'Podem parar de enviar?', 2000, false, 'reel_history_newer'],
    ['b2b', 'Como faço para vender?', 2000, false, 'reel_history_newer'],
    ['b2c', 'É para uso pessoal', 2000, false, 'reel_history_newer'],
    ['health', 'Estou amamentando', 2000, false, 'reel_history_newer'],
    ['label', 'Precisa fazer pausa no uso contínuo?', 2000, false, 'reel_history_newer'],
  ];
  for (const [igUserId, text, delta, replyByFollow, expected] of fixtures) {
    const reel = reelEvent(igUserId, 'share_' + igUserId, now);
    const newer = { id: 'burst_' + igUserId, fromId: replyByFollow ? config.igUserId : igUserId, text, createdAt: at(delta) };
    meta.directHistory = [
      newer, { id: reel.metaMid!, fromId: igUserId, text: '', createdAt: now },
    ].sort((a, b) => +b.createdAt - +a.createdAt);
    if (delta > 0 && expected === 'SENT_REEL_INVITE') {
      await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read', occurredAt: now }), now);
      const conv = (await repo.getConversation(igUserId))!;
      conv.lastInboundAt = at(delta);
      await repo.upsertConversation(conv);
    }
    const outcome = await engine.processEvent(reel, at(Math.max(delta, 0) + 1000));
    assert.equal(outcome.action ?? outcome.reason, expected, igUserId);
  }
  assert.equal(meta.sent.length, 3);
  assert.equal(ai.calls, 0);
});

test('Recuperação de Reel aceita link puro ou anexo na rajada, respeita margem e nunca cai em texto comum', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  const at = (ms: number) => new Date(now.getTime() + ms);
  const action = (igUserId: string, latestMid: string) =>
    makeEvent({ igUserId, eventType: 'reel_share', directReview: { action: 'resume', latestMid } });
  const ownRefs = [{ mediaId: officialMediaId }];
  meta.directHistory = [
    { id: 'hello_mid', fromId: 'review_burst', text: 'Quero participar', createdAt: at(4000) },
    { id: 'shared_mid', fromId: 'review_burst', text: '', instagramShares: ownRefs, createdAt: now },
  ];
  const result = await engine.processEvent(action('review_burst', 'hello_mid'), at(5000));
  assert.equal(result.action, 'SENT_REEL_INVITE');
  assert.ok(result.metaMessageId);
  assert.equal((await engine.processEvent(action('review_burst', 'hello_mid'), at(6000))).reason, 'review_direction_or_order_unproven');
  for (const [igUserId, age, expected] of [
    ['review_near', 23 * 60 + 20, 'SENT_REEL_INVITE'],
    ['review_expired', 23 * 60 + 30, 'review_window_unproven'],
  ] as const) {
    meta.directHistory = [{ id: 'anchor_mid', fromId: igUserId, text: 'https://www.instagram.com/reel/FollowOne/', createdAt: at(-age * 60_000) }];
    const outcome = await engine.processEvent(action(igUserId, 'anchor_mid'), now);
    assert.equal(outcome.action ?? outcome.reason, expected);
  }
  meta.directHistory = [{ id: 'ordinary_mid', fromId: 'review_plain', text: 'RITUAL', createdAt: now }];
  assert.equal((await engine.processEvent(action('review_plain', 'ordinary_mid'), now)).reason, 'review_share_reference_unproven');
  meta.directHistory = [{ id: 'story_mid', fromId: 'review_story', text: '', instagramShares: ownRefs, isStoryMention: true, createdAt: now }];
  assert.equal((await engine.processEvent(action('review_story', 'story_mid'), now)).reason, 'review_contact_not_eligible');
  assert.equal(meta.sent.length, 2);
  assert.equal(ai.calls, 0);
});

test('Convite canônico aceito após REVIEWED_REPLY preserva o envio único de proposta', async () => {
  const { engine, meta, now } = createLiveHarness();
  for (const [igUserId, text, eligible] of [
    ['review_canonical', OFFICIAL_COPIES.inviteStandard, true],
    ['review_similar', 'Oii, quer conhecer a condição do Ritual?', false],
  ] as const) {
    await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read' }), now);
    meta.directHistory = [{ id: `in_${igUserId}`, fromId: igUserId, createdAt: now, text: 'Tenho interesse' }];
    const review = makeEvent({ igUserId, directReview: { action: 'reply', latestMid: `in_${igUserId}`, text } });
    const reviewedAt = new Date(now.getTime() + 5000);
    const reply = await engine.processEvent(review, reviewedAt);
    assert.equal(reply.action, 'SENT_REVIEWED_REPLY');
    assert.equal((await engine.processEvent(review, reviewedAt)).status, 'HELD');
    const acceptedAt = new Date(now.getTime() + 10_000);
    const accepted = makeEvent({ igUserId, textBody: 'Pode sim', replyToMid: reply.metaMessageId, occurredAt: acceptedAt });
    assert.equal((await engine.processEvent(accepted, acceptedAt)).action === 'SENT_OFFER', eligible);
    await engine.processEvent(accepted, new Date(acceptedAt.getTime() + 1000));
    assert.equal(meta.sent.filter((m) => m.target === igUserId && /R\$233,92/.test(m.text)).length, Number(eligible));
  }
});

test('Follow-up revisado reconhece nota canônica separada e deduplica pelo MID do checkout', async () => {
  const { config, engine, meta, repo, now } = createLiveHarness();
  const igUserId = 'review_checkout_note';
  const linkAt = new Date(now.getTime() + 1000);
  const noteAt = new Date(now.getTime() + 2000);
  const reviewAt = new Date(now.getTime() + 4 * 60 * 60_000);
  const linkMid = 'native_checkout';
  const text = OFFICIAL_COPIES.followupCheckout;
  await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_read' }), now);
  const checkoutUrl = (await repo.getOffer('STANDARD229'))!.checkoutUrl;
  const link = { id: linkMid, fromId: config.igUserId, createdAt: linkAt, text: checkoutUrl };
  const note = { id: 'native_postlink_note', fromId: config.igUserId, createdAt: noteAt, text: OFFICIAL_COPIES.postLinkNote };
  const reply = { id: 'native_accept', fromId: igUserId, createdAt: now, text: 'Pode mandar' };
  const review = makeEvent({ igUserId, directReview: { action: 'followup', latestMid: note.id, text } });
  for (const history of [
    [note, { ...link, text: 'https://example.org/ritual28/' }, reply],
    [{ ...note, text: note.text + ' Tudo bem?' }, link, reply],
  ]) {
    meta.directHistory = history;
    assert.equal((await engine.processEvent(review, reviewAt)).reason, 'review_followup_anchor_unproven');
  }
  meta.directHistory = [note, link, reply];
  assert.equal((await engine.processEvent(review, reviewAt)).action, 'SENT_REVIEWED_FOLLOWUP');
  assert.equal((await repo.getSendReceipt(`${igUserId}:RITUAL28:REVIEWED_FOLLOWUP:${linkMid}`))?.status, 'SENT');

  // A rota que vê o link direto usa a mesma identidade de envio.
  await repo.appendLedgerMessage({
    igUserId, direction: 'OUTBOUND_BOT', metaMid: linkMid, bodyText: checkoutUrl, occurredAt: linkAt,
    stepName: 'LINK', campaignCode: 'RITUAL28',
  });
  const conv = (await repo.getConversation(igUserId))!;
  await repo.upsertConversation({ ...conv, lastOutboundAt: linkAt });
  meta.directHistory = [link, reply];
  const directLinkReview = makeEvent({ igUserId, directReview: { action: 'followup', latestMid: linkMid, text } });
  assert.equal((await engine.processEvent(directLinkReview, reviewAt)).reason, 'duplicate_intent:SENT');
  assert.equal(meta.sent.length, 1);
});

test('Funil completo: Comentário RITUAL -> DM privado -> Aviso público -> SIM -> Oferta -> Link (sem duplicação)', async () => {
  const { engine, meta, repo, now } = createLiveHarness();

  // 1. Comentário RITUAL
  const r1 = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_1',
      eventType: 'comment',
      commentId: 'cmt_100',
      textBody: 'RITUAL',
    }),
    now,
  );
  assert.equal(r1.status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);
  assert.equal(meta.sent[0].channel, 'COMMENT_PRIVATE_REPLY');
  assert.equal(meta.sent[1].channel, 'COMMENT_PUBLIC_REPLY');

  // 2. Lead responde SIM no Direct -> Oferta R$229,90
  const afterInvite = new Date(now.getTime() + 5_000);
  const r2 = await engine.processEvent(
    makeEvent({ igUserId: 'lead_1', textBody: 'Sim, quero!', occurredAt: afterInvite }),
    afterInvite,
  );
  assert.equal(r2.status, 'PROCESSED');
  assert.match(meta.sent[2].text, /233,92/);
  assert.match(meta.sent[2].text, /4 caixas/);

  // 3. Pedido novo após a oferta -> LINK
  const afterOffer = new Date(afterInvite.getTime() + 5_000);
  const r3 = await engine.processEvent(
    makeEvent({ igUserId: 'lead_1', textBody: 'Manda o link por favor', occurredAt: afterOffer }),
    afterOffer,
  );
  assert.equal(r3.status, 'PROCESSED');
  assert.match(meta.sent[3].text, /https:\/\/follownutrition\.com\.br\/ritual28\//);

  // 4. Reenvio do mesmo pedido de link -> bloqueado por idempotência (zero duplicação)
  const r4 = await engine.processEvent(
    makeEvent({ igUserId: 'lead_1', textBody: 'Manda o link' }),
    now,
  );
  assert.equal(r4.status, 'IGNORED');
  assert.equal(meta.sent.length, 4);

  const conv = await repo.getConversation('lead_1');
  assert.equal(conv?.stage, 'LINK_SENT');
});

test('Aceite em linguagem natural e objeção de preço continuam na etapa correspondente', async () => {
  const { engine, meta, now } = createLiveHarness();
  const igUserId = 'fake_conversation';
  await engine.processEvent(makeEvent({ igUserId, textBody: 'RITUAL' }), now);
  const acceptedAt = new Date(now.getTime() + 5_000);
  await engine.processEvent(makeEvent({ igUserId, textBody: 'Oi Camille, tudo bem?\nPode passar sim', occurredAt: acceptedAt }), acceptedAt);
  assert.equal(meta.sent.length, 2);
  assert.match(meta.sent[1].text, /233,92/);
  assert.doesNotMatch(meta.sent[1].text, /https:\/\//);
  const objectionAt = new Date(acceptedAt.getTime() + 5_000);
  await engine.processEvent(makeEvent({ igUserId, textBody: 'Ótimo, realmente achei um valor alto no momento', occurredAt: objectionAt }), objectionAt);
  assert.equal(meta.sent.length, 3);
  assert.match(meta.sent[2].text, /2 caixas/);
  assert.match(meta.sent[2].text, /119/);
});

test('Retomada revisada requer o último MID e preserva a pausa humana', async () => {
  const { engine, repo, meta, config, now } = createLiveHarness();
  const igUserId = 'fake_recovery';
  await engine.processEvent(makeEvent({ igUserId, textBody: 'RITUAL' }), now);
  const acceptedAt = new Date(now.getTime() + 10_120);
  const oldId = 'reviewed_mid';
  await repo.appendLedgerMessage({ igUserId, direction: 'INBOUND', metaMid: oldId, bodyText: 'Pode passar sim', occurredAt: acceptedAt });
  const conv = (await repo.getConversation(igUserId))!;
  conv.lastInboundAt = acceptedAt;
  await repo.upsertConversation(conv);
  const review = makeEvent({ igUserId, directReview: { action: 'resume', latestMid: oldId } });
  const runAt = new Date(acceptedAt.getTime() + 60_000);
  meta.directHistory = [{ id: 'newer_mid', fromId: igUserId, text: 'Outra mensagem', createdAt: runAt }];
  assert.equal((await engine.processEvent(review, runAt)).reason, 'review_history_changed_or_unavailable');
  meta.directHistory = [
    { id: oldId, fromId: igUserId, text: 'Pode passar sim', createdAt: new Date(acceptedAt.getTime() - 120) },
    { id: meta.sent[0].messageId, fromId: config.igUserId, text: meta.sent[0].text, createdAt: now },
  ];
  conv.humanPausedUntil = new Date(runAt.getTime() + 5000);
  await repo.upsertConversation(conv);
  assert.equal((await engine.processEvent(review, runAt)).reason, 'review_conversation_protected');
  conv.humanPausedUntil = undefined;
  await repo.upsertConversation(conv);
  assert.equal((await engine.processEvent(review, runAt)).status, 'PROCESSED');
  assert.equal(meta.sent.length, 2);
  assert.match(meta.sent[1].text, /233,92/);
});

test('Aceites informais e pedido de kit menor só avançam com a etapa comercial provada', async () => {
  const { engine, meta, repo, now } = createLiveHarness();
  const igUserId = 'fake_casual';
  const noContext = await engine.processEvent(makeEvent({ igUserId, textBody: 'Sim, pode!' }), now);
  assert.doesNotMatch(noContext.action ?? '', /SENT_OFFER/);
  let at = new Date(now.getTime() + 1000);
  await engine.processEvent(makeEvent({ igUserId, textBody: 'RITUAL', occurredAt: at }), at);
  at = new Date(at.getTime() + 1000);
  const accepted = await engine.processEvent(makeEvent({ igUserId, textBody: 'Pode sim, vamos ver como é', occurredAt: at }), at);
  assert.equal(accepted.action, 'SENT_OFFER');
  at = new Date(at.getTime() + 1000);
  await repo.appendLedgerMessage({ igUserId, direction: 'OUTBOUND_BOT', metaMid: 'offer_reminder', stepName: 'FOLLOWUP_OFFER',
    campaignCode: 'RITUAL28', bodyText: 'Ficou alguma dúvida sobre a condição?', occurredAt: at });
  at = new Date(at.getTime() + 1000);
  const smaller = await engine.processEvent(makeEvent({ igUserId, textBody: 'Prefiro a de duas caixas', replyToMid: 'offer_reminder', occurredAt: at }), at);
  assert.equal(smaller.action, 'SENT_DOWNSELL');
  assert.match(meta.sent.at(-1)!.text, /119/);
  assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
});

test('Aceites do convite e do link avançam uma vez, com a pergunta imediatamente anterior', async () => {
  const { engine, meta, now } = createLiveHarness();
  const inviteReplies = ['Ok', 'Tenho sim 💕', 'Pode simm', 'Oi Camille! Prazer! Pode sim', 'Diga', 'Oi Camille!\nSim, claro! Pode passar'];
  const linkReplies = ['Certo!pode enviar', 'Ok', 'Sim, eu quero'];
  for (const [index, textBody] of inviteReplies.entries()) {
    const igUserId = 'test_accept_' + index;
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    const invite = await engine.processEvent(makeEvent({ igUserId, textBody: 'RITUAL' }), now);
    const accepted = await engine.processEvent(makeEvent({
      igUserId, textBody, occurredAt: at(1), replyToMid: invite.metaMessageId,
    }), at(1));
    assert.equal(accepted.action, 'SENT_OFFER', textBody);
    assert.match(meta.sent.at(-1)!.text, /Quer que eu te envie o link/);
    assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
    const request = makeEvent({
      igUserId, textBody: linkReplies[index % linkReplies.length], occurredAt: at(2),
      replyToMid: accepted.metaMessageId,
    });
    assert.equal((await engine.processEvent(request, at(2))).action, 'SENT_LINK');
    assert.match(meta.sent.at(-1)!.text, /https:\/\/follownutrition\.com\.br\/ritual28\//);
    await engine.processEvent(request, at(3));
    assert.equal(meta.sent.filter((message) => message.target === igUserId).length, 3);
  }
});

test('Opção menor depende do lembrete compatível e mantém oferta, confirmação e link em três passos', async () => {
  const { engine, meta, repo, now } = createLiveHarness();
  for (const [i, textBody] of ['Me fala qual opcao seria', 'Pode apresentar a menor proposta também, por favorzinho'].entries()) {
    const igUserId = 'test_small_' + i;
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    const dm = (textBody: string, seconds: number, replyToMid?: string) =>
      engine.processEvent(makeEvent({ igUserId, textBody, occurredAt: at(seconds), replyToMid }), at(seconds));
    const reminder = (metaMid: string, bodyText: string, seconds: number) => repo.appendLedgerMessage({
      igUserId, direction: 'OUTBOUND_BOT', metaMid, stepName: 'FOLLOWUP_OFFER', campaignCode: 'RITUAL28',
      bodyText, occurredAt: at(seconds),
    });
    await dm('RITUAL', 0);
    await dm('Ok', 1);
    await reminder('test_ambiguous_' + i, 'Ficou alguma dúvida sobre a condição?', 2);
    assert.equal((await dm(textBody, 3, 'test_ambiguous_' + i)).reason, 'smaller_option_reminder_unproven');
    assert.equal((await dm('Ok', 4)).reason, 'silent_acknowledgment');
    const reminderText = i === 0 ? OFFICIAL_COPIES.followupOffer :
      'Oii! Conseguiu dar uma olhada na condição do Ritual? 🧡 Se o valor das 4 caixas ficou puxado agora, me avisa que tenho uma opção menor pra você começar no #teamFollow!';
    assert.doesNotMatch(OFFICIAL_COPIES.followupOffer, /começar no #teamFollow/);
    await reminder('test_reminder_' + i, reminderText, 5);
    const offer = await dm(textBody, 6, 'test_reminder_' + i);
    assert.equal(offer.action, 'SENT_DOWNSELL');
    assert.match(meta.sent.at(-1)!.text, /119,00/);
    assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
    const confirmation = await dm('Ok', 7, offer.metaMessageId);
    assert.equal(confirmation.action, 'SENT_DOWNSELL_LINK_INVITE');
    assert.doesNotMatch(meta.sent.at(-1)!.text, /https:\/\//);
    assert.equal((await dm('Certo!pode enviar', 8, confirmation.metaMessageId)).action, 'SENT_DOWNSELL_LINK');
    assert.match(meta.sent.at(-1)!.text, /SW9QMOVU5N:2\?promocode=RITUAL2/);
    assert.equal((await dm('Não recebi o link das duas caixas', 9)).action, 'SENT_DOWNSELL_LINK_RESEND');
    assert.match(meta.sent.at(-1)!.text, /SW9QMOVU5N:2\?promocode=RITUAL2/);
    assert.equal((await dm('Não recebi o link', 10)).reason, 'duplicate_intent:SENT');
  }
});

test('Lembrete contextual de checkout não prova entrega e o pedido explícito usa envio normal ou reenvio único', async () => {
  const { engine, meta, repo, now } = createLiveHarness();
  const literal = 'Que legal! Vi que você está retomando a produção de conteúdo agora. Como te mandei o link do Ritual completo com os benefícios do #teamFollow, deu tudo certo na hora de finalizar o seu pedido por lá?';
  const request = 'Desculpa mas Nao recebi o link';
  for (const prior of ['none', 'offer', 'sent', 'uncertain', 'failed'] as const) {
    const igUserId = 'test_recovery_' + prior;
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    const dm = (textBody: string, minutes: number, replyToMid?: string) =>
      engine.processEvent(makeEvent({ igUserId, textBody, occurredAt: at(minutes), replyToMid }), at(minutes));
    if (prior !== 'none') {
      await dm('RITUAL', 0);
      await dm('Ok', 1);
    }
    if (prior === 'sent') await dm('Ok', 2);
    if (prior === 'uncertain' || prior === 'failed') {
      await repo.reserveSendIntent({
        idempotencyKey: igUserId + ':RITUAL28:LINK:RITUAL28', igUserId, channel: 'DM',
        stepName: 'LINK', campaignCode: 'RITUAL28', status: prior === 'uncertain' ? 'UNCERTAIN' : 'FAILED',
        renderedText: '', decisionSource: 'RULE',
      });
    }
    const mid = 'test_checkout_reminder_' + prior;
    if (prior === 'offer') {
      await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_echo', metaMid: mid,
        isEcho: true, textBody: literal, occurredAt: at(3) }), at(3));
      assert.equal((await dm(request, 4, mid)).reason, 'human_pause_active');
    } else {
      await repo.appendLedgerMessage({
        igUserId, direction: 'OUTBOUND_BOT', metaMid: mid, stepName: 'AI_CHECKOUT',
        campaignCode: 'RITUAL28', bodyText: literal, occurredAt: at(3),
      });
    }
    const result = await dm(request, 45, mid);
    if (prior === 'none' || prior === 'uncertain') {
      assert.equal(result.status, 'HELD');
      assert.equal(result.reason, prior === 'none' ? 'missing_link_context_unproven' : 'previous_link_send_uncertain');
      assert.equal(meta.sent.filter(m => m.target === igUserId && m.text.includes('https://')).length, 0);
    } else {
      assert.equal(result.action, prior === 'sent' ? 'SENT_LINK_RESEND' : 'SENT_LINK');
      if (prior !== 'sent') assert.equal((await dm(request, 46)).action, 'SENT_LINK_RESEND');
      assert.equal((await dm(request, 47)).reason, 'duplicate_intent:SENT');
      const links = meta.sent.filter(m => m.target === igUserId && m.text.includes('https://'));
      assert.equal(links.length, 2);
      assert(links.every(m => m.text.includes('https://follownutrition.com.br/ritual28/')));
    }
  }
});

test('Contexto manual válido cumpre a pausa e pedidos concorrentes, citações incompatíveis e produto faltante não liberam checkout', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  ai.nextDecision = { ...ai.nextDecision, action: 'NO_REPLY' };
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  for (const [i, reply] of ['Ok', 'Não, pode deixar', 'Pode enviar mais tarde',
    'Pode enviar, mas quando chega?', 'Não recebi meu produto', 'Não recebi o link da minha comissão',
    'Não recebi o link das 2 caixas'].entries()) {
    const igUserId = 'test_manual_prompt_' + i;
    const prompt = 'test_manual_offer_' + i;
    const dm = (textBody: string, minutes: number, replyToMid?: string) =>
      engine.processEvent(makeEvent({ igUserId, textBody, occurredAt: at(minutes), replyToMid }), at(minutes));
    await engine.processEvent(makeEvent({ igUserId, eventType: 'dm_echo', isEcho: true, metaMid: prompt,
      textBody: 'O Ritual completo vem com 4 caixas por R$ 229,90. Quer que eu te envie o link?',
      occurredAt: now }), now);
    assert.equal((await dm('Ok', 1)).reason, 'human_pause_active');
    assert.equal((await dm('Ok', 42, 'test_other_mid')).reason, 'silent_acknowledgment');
    const result = await dm(reply, 43, prompt);
    if (i === 0) assert.equal(result.action, 'SENT_LINK');
    else assert.doesNotMatch(result.action ?? '', /SENT_(?:LINK|DOWNSELL)/);
  }
  assert.equal(meta.sent.filter(m => m.text.includes('https://')).length, 1);
});

test('Proteção anti-Natal: se Direct privado ficar incerto, NÃO envia resposta pública e retém conversa', async () => {
  const { engine, meta, repo, now } = createLiveHarness();
  meta.nextResult = { ok: false, uncertain: true, errorCode: 'NETWORK_OR_TIMEOUT' };

  const res = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_natal_err',
      eventType: 'comment',
      commentId: 'cmt_natal_1',
      textBody: 'NATAL',
    }),
    now,
  );

  assert.equal(res.status, 'HELD');
  assert.equal(res.reason, 'uncertain_send');
  assert.equal(meta.sent.length, 0); // nenhum aviso público enviado sem DM real!
  const conv = await repo.getConversation('lead_natal_err');
  assert.equal(conv?.holdReason, 'uncertain_send');
});

test('Aceites antigos e respostas a outras perguntas não liberam uma etapa comercial', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  const at = (seconds: number) => new Date(now.getTime() + seconds * 1_000);
  const send = (textBody: string, seconds: number, replyToMid?: string, atProcessing = at(seconds)) =>
    engine.processEvent(makeEvent({
      igUserId: 'sequence', textBody, occurredAt: at(seconds), replyToMid,
    }), atProcessing);

  await send('RITUAL', 10);
  const inviteMid = meta.sent[0].messageId;
  ai.nextDecision.action = 'SEND_OFFER';
  await send('Já quero ✅ ❤️', 8, undefined, at(15));
  assert.equal(meta.sent.length, 1);

  await send('Já quero ✅ ❤️', 16, inviteMid);
  assert.match(meta.sent[1].text, /233,92/);
  ai.nextDecision.action = 'SEND_LINK';
  await send('O copo vem separado?', 30);
  await send('Sim', 31, inviteMid);
  assert.equal(meta.sent.length, 2);

  // A lead recebeu uma explicação entre a oferta e um "sim" genérico.
  ai.nextDecision.action = 'REPLY_ONLY';
  ai.nextDecision.replyText = 'A reposição depende dos conteúdos combinados 🧡';
  await send('Como funciona a reposição?', 32);
  ai.nextDecision.action = 'SEND_LINK';
  await send('Sim', 33);
  assert.equal(meta.sent.length, 3);
  await send('Manda o link por favor', 34);
  assert.match(meta.sent[3].text, /\/ritual28\//);
});

test('P0 retoma aceites e objeções com oferta comprovada, inclusive após FAQ ou etapa dessincronizada',async()=>{
  const {engine,meta,repo,now}=createLiveHarness();
  const at=(step:number)=>new Date(now.getTime()+step*1000);
  for (const [i,accept] of ['Sim por favor','Pode sim','Oii! Pode sim!','Quero sim','Ok','Sim'].entries()) {
    const igUserId='p0-accept-'+i;
    const dm=(textBody:string,t:number,replyToMid?:string)=>engine.processEvent(makeEvent({
      igUserId,textBody,replyToMid,occurredAt:at(t),
    }),at(t));
    await dm('RITUAL',0);
    const stage=await repo.getConversation(igUserId);
    const mid='p0-followup-'+i;
    await repo.appendLedgerMessage({igUserId,direction:'OUTBOUND_BOT',campaignCode:stage!.activeCampaign,
      stepName:i%2?'FOLLOWUP_INVITE':'REEL_INVITE',metaMid:mid,bodyText:OFFICIAL_COPIES.inviteStandard,occurredAt:at(1)});
    assert.equal((await dm(accept,2,mid)).action,'SENT_OFFER',accept);
    const faq=await dm('Quantos dias para chegar?',3);
    assert.equal(faq.action,'SENT_FAQ_SHIPPING');
    assert.match(meta.sent.at(-1)!.text,/11h.*mesmo dia útil.*CEP/s);
    if (i<2) {
      const conv=(await repo.getConversation(igUserId))!;
      conv.stage='NEW';
      await repo.upsertConversation(conv);
      assert.equal((await dm(i===0?'Ficou puxado':'Atualmente esse valor...',4)).action,'SENT_DOWNSELL');
      assert.match(meta.sent.at(-1)!.text,/119,00/);
    } else {
      assert.equal((await dm(accept,4,faq.metaMessageId)).action,'SENT_LINK');
    }
  }
});

test('P0 responde texto comercial seguro, acolhe adiamento e mantém recusa, saúde e suporte protegidos',async()=>{
  const {engine,meta,repo,ai,now}=createLiveHarness();
  const at=(n:number)=>new Date(now.getTime()+n*1000);
  for (const [i,question] of ['Como funciona?','Me explique como funciona isso','O reels fala uma coisa...',
    'É certo receber mês que vem?','Vocês conseguem esse desconto?','Segue meu portfólio UGC'].entries()){
    const igUserId='p0-question-'+i;
    await engine.processEvent(makeEvent({igUserId,textBody:'RITUAL',occurredAt:at(0)}),at(0));
    ai.nextDecision={...ai.nextDecision,action:'REPLY_ONLY',
      replyText:'A escolha do kit depende do que você quer conhecer. Cada caixa possui sete sachês e o prazo leva em conta seu CEP.'};
    const input=makeEvent({igUserId,textBody:question,occurredAt:at(1)});
    assert.equal((await engine.processEvent(input,at(1))).action,'SENT_AI_REPLY',question);
    assert.equal((await engine.processEvent(input,at(2))).reason,'duplicate_intent:SENT');
  }
  for(const [i,tag] of ['DUVIDA_GERAL','human_paused','OBJECTION_PRICE_DOWNSELL_REFUSED'].entries()){
    ai.nextDecision={...ai.nextDecision,action:'HANDOFF_HUMAN',intentTag:tag,replyText:undefined};
    const igUserId='p0-general-'+i;
    assert.equal((await engine.processEvent(makeEvent({igUserId,textBody:'Me explica como funciona?',occurredAt:at(0)}),at(0))).action,'SENT_AI_REPLY');
    assert.notEqual((await repo.getConversation(igUserId))?.stage,'HUMAN_PAUSED');
  }
  const igUserId='p0-deferred';
  await engine.processEvent(makeEvent({igUserId,textBody:'RITUAL',occurredAt:at(0)}),at(0));
  const defer=makeEvent({igUserId,textBody:'Vou ver depois',occurredAt:at(1)});
  assert.equal((await engine.processEvent(defer,at(1))).action,'SENT_DEFERRED_ACK');
  assert.match(meta.sent.at(-1)!.text,/olha com calma/);
  const due=await repo.getDueFollowups(new Date(at(1).getTime()+16*60*60_000));
  assert.ok(due.some(row=>row.stage==='DEFERRED_SOFT' && row.anchorMid===defer.metaMid));
  for(const [i,textBody] of ['Não tenho interesse','Não, obrigada','Posso tomar se sou gestante?',
    'Quantos dias para chegar meu pedido?'].entries()){
    const sent=meta.sent.length;
    const outcome=await engine.processEvent(makeEvent({igUserId:'p0-protected-'+i,textBody}),now);
    assert.equal(outcome.status,'HELD');
    assert.equal(meta.sent.length,sent);
  }
});

test('P0 em Pedidos usa o MID nativo quando webhook de Reel não fornece mídia',async()=>{
  const {engine,meta,now}=createLiveHarness();
  const lead='p0-request';
  const payload=reelPayload(lead,'p0-unsupported-mid',now,[]);
  Object.assign(payload.entry[0].messaging[0].message,{is_unsupported:true});
  const [event]=parseMetaWebhookPayload(payload);
  assert.equal(event.eventType,'reel_share');
  assert.equal(event.instagramShares,undefined);
  assert.equal((await engine.processEvent({...event,signedMetaWebhook:true},now)).reason,'reel_reference_unproven');
  meta.directShares=[{mediaId:officialMediaId}];
  meta.directHistory=[{id:event.metaMid!,fromId:lead,text:'',createdAt:now}];
  assert.equal((await engine.processEvent({...event,signedMetaWebhook:true},now)).action,'SENT_REEL_INVITE');
  await engine.processEvent({...event,signedMetaWebhook:true},now);
  assert.equal(meta.sent.length,1);
});

test('P0 recupera pausa comercial falsa uma vez com confirmação nativa e preserva pausas reais',async()=>{
  const {config,repo,meta,ai,now}=createLiveHarness();
  const current=new Date(now.getTime()+30*60_000);
  const engine=new FunnelEngine({config,repo,meta,ai,clock:()=>current});
  const igUserId='p0-fixture-recovery';
  await engine.processEvent(makeEvent({igUserId,textBody:'RITUAL',occurredAt:now}),now);
  for (const intent of repo.intents.values()) intent.createdAt=now;
  const conv=(await repo.getConversation(igUserId))!;
  conv.stage='HUMAN_PAUSED';
  conv.holdReason='ai_handoff:PRAZO_ENTREGA';
  conv.metadata.stageBeforeHold='WAIT_INTEREST';
  const lastInbound=new Date(current.getTime()-60_000);
  const latestMid='p0-last-inbound';
  meta.directHistory=[
    {fromId:igUserId,id:latestMid,createdAt:lastInbound,text:'Quantos dias para chegar?'},
    {fromId:config.igUserId,id:meta.sent[0].messageId,createdAt:now,text:meta.sent[0].text},
  ];
  const review=makeEvent({igUserId,occurredAt:current,directReview:{action:'resume',scope:'spec08_p0',latestMid}});
  conv.humanPausedUntil=new Date(current.getTime()+1000);
  await repo.upsertConversation(conv);
  assert.equal((await engine.processEvent(review,current)).reason,'review_conversation_protected');
  conv.humanPausedUntil=undefined;
  await repo.upsertConversation(conv);
  await repo.reserveSendIntent({igUserId,idempotencyKey:'unconfirmed-earlier',status:'RESERVED',
    campaignCode:'RITUAL28',channel:'DM',stepName:'AI_REPLY',renderedText:'test',decisionSource:'RULE'});
  assert.equal((await engine.processEvent(review,current)).reason,'p0_recovery_protected');
  await repo.completeSendIntent('unconfirmed-earlier','FAILED');
  assert.equal((await engine.processEvent(review,current)).action,'SENT_FAQ_SHIPPING');
  assert.equal((await repo.getConversation(igUserId))?.stage,'WAIT_INTEREST');
  await engine.processEvent(review,current);
  assert.equal(meta.sent.length,2);
});

test('Resgate aceita frase aberta e confirmação ambígua sem liberar checkout sem prova',async()=>{
  const {config,repo,meta,ai,now}=createLiveHarness();
  const current = new Date(now.getTime()+120_000);
  const engine = new FunnelEngine({config,repo,meta,ai,clock:()=>current});
  for(const [index,body] of ['Gostei do que vocês mostraram no vídeo e queria entender melhor','Sim sim'].entries()) {
    const lead='recovery-context-'+index;
    const mid='recovery-inbound-'+index;
    meta.directHistory=[{fromId:lead,id:mid,createdAt:now,text:body}];
    ai.nextDecision={...ai.nextDecision,action:index?'SEND_LINK':'REPLY_ONLY',
      replyText:index?'https://follownutrition.com.br/ritual28/':'Posso te explicar como é a parceria e como a divulgação funciona 🧡'};
    const event=makeEvent({igUserId:lead,directReview:{action:'resume',scope:'spec08_p0',latestMid:mid},occurredAt:current});
    assert.equal((await engine.processEvent(event,current)).action,'SENT_AI_REPLY');
    assert.doesNotMatch(meta.sent.at(-1)!.text,/https:\/\/|R\$/);
    assert.equal((await repo.getConversation(lead))?.stage,'NEW');
  }
});

test('Resgate associa lembrete isolado à pergunta nativa e usa fatos oficiais do rótulo',async()=>{
  const {config,repo,meta,ai,now}=createLiveHarness();
  const current = new Date(now.getTime()+12*60_000);
  const engine = new FunnelEngine({config,repo,meta,ai,clock:()=>current});
  const lead='recovery-product-fixture';
  const mid='recovery-product-last';
  meta.directHistory=[
    {fromId:lead,id:mid,createdAt:current,text:'???'},
    {fromId:lead,id:'recovery-product-question',createdAt:now,text:'Queria entender melhor o suplemento'},
  ];
  ai.nextDecision={...ai.nextDecision,action:'REPLY_ONLY',
    replyText:'O HydroGlow tem colágeno hidrolisado, eletrólitos, vitamina C e biotina.'};
  const event=makeEvent({igUserId:lead,directReview:{action:'resume',scope:'spec08_p0',latestMid:mid},occurredAt:current});
  assert.equal((await engine.processEvent(event,current)).action,'SENT_FAQ_LABEL_OVERVIEW');
  assert.match(meta.sent.at(-1)!.text,/colágeno hidrolisado.*eletrólitos.*vitamina C e biotina/);
  await engine.processEvent(event,current);
  assert.equal(meta.sent.length,1);
});

test('Creator já ativa não recebe interferência do agente nem da IA (atendimento 100% manual)', async () => {
  const { engine, meta, ai, repo, now } = createLiveHarness();
  const lead = 'creator_fixture';
  await engine.processEvent(makeEvent({ igUserId: lead, textBody: 'RITUAL' }), now);
  const conv = (await repo.getConversation(lead))!;
  conv.isExistingCreator = true;
  await repo.upsertConversation(conv);
  const t = new Date(now.getTime() + 5_000);
  ai.nextDecision.action = 'SEND_LINK';
  const question = makeEvent({ igUserId: lead, textBody: 'Como vejo meu cupom do Ritual?', occurredAt: t });
  const r1 = await engine.processEvent(question, t);
  assert.equal(r1.status, 'IGNORED');
  assert.equal(r1.reason, 'existing_creator_manual_only');
  const r2 = await engine.processEvent(makeEvent({ igUserId: lead, textBody: 'postei corrigido', occurredAt: new Date(t.getTime() + 5_000) }), new Date(t.getTime() + 5_000));
  assert.equal(r2.status, 'IGNORED');
  assert.equal(r2.reason, 'existing_creator_manual_only');
  const rAudio = await engine.processEvent(makeEvent({ igUserId: lead, textBody: '', isAudioOnly: true, occurredAt: new Date(t.getTime() + 10_000) }), new Date(t.getTime() + 10_000));
  assert.equal(rAudio.status, 'IGNORED');
  assert.equal(rAudio.reason, 'existing_creator_manual_only');
  assert.equal(meta.sent.length, 1);
  assert.equal(ai.calls, 0);
});

test('Menção de Story (da creator ou repost da Follow) marca creator ativa e silencia automação nas próximas DMs', async () => {
  const { engine, meta, ai, repo, now } = createLiveHarness();
  const [mentionEvent] = parseMetaWebhookPayload({ entry: [{ id: 'follow', messaging: [{
    sender: { id: 'creator_story' }, recipient: { id: 'follow' }, timestamp: now.getTime(),
    message: { mid: 'story_share', text: 'RITUAL', attachments: [{ type: 'share', payload: { url: 'https://www.instagram.com/stories/example/123/' } }] },
  }] }] });
  assert.equal(mentionEvent.eventType, 'story_mention');
  const result = await engine.processEvent(mentionEvent, now);
  assert.equal(result.reason, 'story_mention_for_manual_review');
  assert.equal((await repo.getConversation('creator_story'))?.isExistingCreator, true);

  // Mensagens subsequentes dessa creator ficam 100% manuais (zero IA, zero bot)
  const dmAfter = await engine.processEvent(makeEvent({
    igUserId: 'creator_story',
    textBody: 'Qual whatsapp envio o vídeo?',
    occurredAt: new Date(now.getTime() + 60_000),
  }), new Date(now.getTime() + 60_000));
  assert.equal(dmAfter.status, 'IGNORED');
  assert.equal(dmAfter.reason, 'existing_creator_manual_only');

  // Eco quando a própria Follow menciona a creator no Story também marca como creator ativa
  const [echoMention] = parseMetaWebhookPayload({ entry: [{ id: 'follow', messaging: [{
    sender: { id: 'follow' }, recipient: { id: 'creator_reposted' }, timestamp: now.getTime(),
    message: { mid: 'echo_story_1', is_echo: true, attachments: [{ type: 'story_mention', payload: { url: 'https://www.instagram.com/stories/follow/999/' } }] },
  }] }] });
  assert.equal(echoMention.eventType, 'dm_echo');
  assert.equal(echoMention.isStoryMention, true);
  await engine.processEvent(echoMention, now);
  assert.equal((await repo.getConversation('creator_reposted'))?.isExistingCreator, true);

  const dmAfterEcho = await engine.processEvent(makeEvent({
    igUserId: 'creator_reposted',
    textBody: 'Feito :)',
    occurredAt: new Date(now.getTime() + 60 * 60_000),
  }), new Date(now.getTime() + 60 * 60_000));
  assert.equal(dmAfterEcho.status, 'IGNORED');
  assert.equal(dmAfterEcho.reason, 'existing_creator_manual_only');
  assert.equal(meta.sent.length, 0);
  assert.equal(ai.calls, 0);
});

test('Nunca dispara "Pode me contar sua dúvida por aqui" automaticamente e ignora "Feito :)" e mensagens de creator', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  const sync = (igUserId: string, textBody: string, eventType: NormalizedEvent['eventType'] = 'dm_inbound') =>
    engine.processEvent(makeEvent({ igUserId, textBody, eventType }), now);
  ai.nextDecision.replyText = 'Oi! Pode me contar a sua dúvida por aqui? 🧡';

  assert.equal((await sync('referral', 'Indiquei uma amiga pra vocês')).reason, 'generic_doubt_prompt_removed');
  assert.equal((await sync('posted', 'Postei um story de vocês')).reason, 'existing_creator_manual_only');
  assert.equal((await sync('creator_posted', 'Já postei um story de vocês')).reason, 'existing_creator_manual_only');
  assert.equal((await sync('creator_video', 'Vc me pediram o envio do video pelo whastapp, eu queria saber pra qual numero')).reason, 'existing_creator_manual_only');
  assert.equal((await sync('ack_feito', 'Feito :)')).reason, 'silent_acknowledgment');
  assert.equal((await sync('mention', 'Tenho uma dúvida', 'story_mention')).reason, 'story_mention_for_manual_review');
  assert.equal((await engine.processEvent({
    ...reelEvent('reel', 'reel_doubt', now), textBody: 'Tenho uma dúvida',
  }, now)).action, 'SENT_REEL_INVITE');
  assert.doesNotMatch(meta.sent[0].text, /Pode me contar/);

  // Mesmo quando um lead novo diz "Tenho uma dúvida", nunca envia a frase robótica genérica
  assert.equal((await sync('wants_details', 'Oii, fiquei com uma dúvida 🤔')).reason, 'generic_doubt_prompt_removed');
  assert.equal((await sync('objection', 'Tenho uma objeção')).reason, 'generic_doubt_prompt_removed');
  assert.equal((await sync('multiple', 'Tenho uma dúvida. O frete é grátis?')).reason, 'generic_doubt_prompt_removed');
  assert.equal(meta.sent.length, 1);
});

test('Retira a pergunta genérica sem apagar o agradecimento ou a resposta à dúvida explícita', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  ai.nextDecision.replyText = 'Obrigada pela indicação! Pode me contar sua dúvida por aqui 🧡';
  await engine.processEvent(makeEvent({ igUserId: 'referral_reply', textBody: 'Indiquei a marca para uma amiga' }), now);
  assert.equal(meta.sent[0]?.text, 'Obrigada pela indicação!');

  ai.nextDecision.replyText = 'O sabor é morango com lichia. Me conta qual é a sua dúvida por aqui?';
  await engine.processEvent(makeEvent({ igUserId: 'product_question', textBody: 'Qual é o sabor?' }), now);
  assert.equal(meta.sent[1]?.text, 'O sabor do HydroGlow é Morango com Lichia.');

  // Creator ativa perguntando sobre o próprio cupom fica 100% em silêncio (manual)
  ai.nextDecision.replyText = 'Claro! Pode me dizer sua dúvida? Estou aqui para te ajudar.';
  const creatorRes = await engine.processEvent(makeEvent({ igUserId: 'creator_question', textBody: 'Posso mudar meu cupom?' }), now);
  assert.equal(creatorRes.status, 'IGNORED');
  assert.equal(creatorRes.reason, 'existing_creator_manual_only');
  assert.equal(meta.sent.length, 2);
});

test('Reentrada NATAL funciona 1x para quem fez Ritual comum, mas respeita opt-out e comprador Yampi', async () => {
  const { engine, meta, repo, now } = createLiveHarness();

  // Lead A fez RITUAL antes
  await engine.processEvent(
    makeEvent({ igUserId: 'lead_a', eventType: 'comment', commentId: 'c1', textBody: 'RITUAL' }),
    now,
  );
  assert.equal(meta.sent.length, 2);

  // Lead A comenta NATAL -> reentrada permitida 1x
  const rNatal = await engine.processEvent(
    makeEvent({ igUserId: 'lead_a', eventType: 'comment', commentId: 'c2', textBody: 'NATAL' }),
    now,
  );
  assert.equal(rNatal.status, 'PROCESSED');
  assert.match(meta.sent[2].text, /Seleção de Natal/);

  // Lead B é comprador confirmado na Yampi -> bloqueado mesmo comentando NATAL
  await repo.upsertBuyer({
    yampiOrderId: 'ord_999',
    igUserId: 'lead_buyer',
    identityHash: 'hash_buyer',
    paidAt: now,
    boxesCount: 4,
  });
  const rBuyer = await engine.processEvent(
    makeEvent({ igUserId: 'lead_buyer', eventType: 'comment', commentId: 'c3', textBody: 'NATAL' }),
    now,
  );
  assert.equal(rBuyer.status, 'HELD');
  assert.equal(rBuyer.reason, 'buyer_confirmed');
});

test('Pausa humana de 20min (dm_echo humano) bloqueia automação e retoma após 20min', async () => {
  const { engine, meta, now } = createLiveHarness();

  // Camille/Miguel responde manualmente no app (echo com mid desconhecido do bot)
  const rEcho = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_human',
      eventType: 'dm_echo',
      isEcho: true,
      metaMid: 'mid_human_manual_1',
      textBody: 'Oi querida, te respondo já!',
      occurredAt: now,
    }),
    now,
  );
  assert.equal(rEcho.action, 'HUMAN_PAUSE_20M');

  // 15 minutos depois, lead responde -> ainda em pausa humana!
  const t15 = new Date(now.getTime() + 15 * 60_000);
  const rDuring = await engine.processEvent(
    makeEvent({ igUserId: 'lead_human', textBody: 'RITUAL', occurredAt: t15 }),
    t15,
  );
  assert.equal(rDuring.status, 'HELD');
  assert.equal(rDuring.reason, 'human_pause_active');
  assert.equal(meta.sent.length, 0);

  // 22 minutos após a última mensagem (de qualquer lado) -> retoma!
  const t37 = new Date(t15.getTime() + 22 * 60_000);
  const rAfter = await engine.processEvent(
    makeEvent({ igUserId: 'lead_human', textBody: 'RITUAL', occurredAt: t37 }),
    t37,
  );
  assert.equal(rAfter.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
});

test('Guardrails: gestante em revisão, 1 caixa na loja pública e oferta divergente bloqueada', async () => {
  const { engine, meta, repo, now } = createLiveHarness();

  const rHealth = await engine.processEvent(
    makeEvent({ igUserId: 'lead_gest', textBody: 'Sou gestante, posso tomar HydroGlow?' }),
    now,
  );
  assert.equal(rHealth.status, 'HELD');
  assert.equal(rHealth.reason, 'health_sensitive');

  const rOneBox = await engine.processEvent(
    makeEvent({ igUserId: 'lead_1box', textBody: 'Quero comprar só 1 caixa avulsa' }),
    now,
  );
  assert.equal(rOneBox.action, 'SENT_B2C_STORE_LINK');
  assert.match(meta.sent.at(-1)!.text, /R\$79,90.*R\$9,90/);

  // Barreira comercial: se Yampi acusar divergência na oferta, segura sem enviar
  const std = (await repo.getOffer('STANDARD229'))!;
  std.lastYampiOk = false;
  await repo.upsertOffer(std);

  await engine.processEvent(
    makeEvent({ igUserId: 'lead_bar', textBody: 'RITUAL' }),
    now,
  );
  const afterInvite = new Date(now.getTime() + 5_000);
  const rBlocked = await engine.processEvent(
    makeEvent({ igUserId: 'lead_bar', textBody: 'Sim', occurredAt: afterInvite }),
    afterInvite,
  );
  assert.equal(rBlocked.status, 'HELD');
  assert.equal(rBlocked.reason, 'offer_yampi_divergent:STANDARD229');
  assert.equal(meta.sent.filter(m=>m.target==='lead_bar').length, 1); // só o convite saiu; oferta retida!
});

test('Objeção de preço -> Downsell 2 caixas R$119 sem copo + IA para cliente fora do Ritual', async () => {
  const { engine, meta, ai, now } = createLiveHarness();

  await engine.processEvent(makeEvent({ igUserId: 'lead_ds', textBody: 'RITUAL' }), now);
  const afterInvite = new Date(now.getTime() + 5_000);
  await engine.processEvent(makeEvent({ igUserId: 'lead_ds', textBody: 'Sim', occurredAt: afterInvite }), afterInvite);
  const afterOffer = new Date(afterInvite.getTime() + 5_000);
  const rDs = await engine.processEvent(
    makeEvent({ igUserId: 'lead_ds', textBody: 'Nossa, pesou no meu orçamento agora', occurredAt: afterOffer }),
    afterOffer,
  );
  assert.equal(rDs.status, 'PROCESSED');
  assert.match(meta.sent[2].text, /119,00/);
  assert.match(meta.sent[2].text, /não inclui os brindes, mas podem ser adquiridos à parte/i);

  // Cliente fora do Ritual pergunta sobre preparo -> resposta fixa de rótulo.
  const rAi = await engine.processEvent(
    makeEvent({ igUserId: 'lead_org', textBody: 'Como que toma esse sachê no dia a dia?' }),
    now,
  );
  assert.equal(rAi.status, 'PROCESSED');
  assert.equal(ai.calls, 0);
  assert.match(meta.sent[3].text, /diluir 1 sachê \(17 g\) em 250 a 300 mL/);
});

test('Webhook Meta: validação HMAC-SHA256 e parser de comentários + DMs + ecos', () => {
  const secret = 'segredo_teste_meta';
  const payload = {
    object: 'instagram',
    entry: [
      {
        id: 'ig_follow_123',
        messaging: [
          {
            sender: { id: 'u_1' },
            recipient: { id: 'ig_follow_123' },
            timestamp: 1733150000000,
            message: { mid: 'mid_abc', text: 'Quero o link' },
          },
        ],
        changes: [
          {
            field: 'comments',
            value: {
              id: 'cmt_xyz',
              text: 'NATAL',
              from: { id: 'u_2', username: 'creator_teste' },
              media: { id: 'media_99' },
            },
          },
        ],
      },
    ],
  };

  const raw = Buffer.from(JSON.stringify(payload));
  const validSig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');

  assert.equal(verifyMetaWebhookSignature(raw, validSig, secret), true);
  assert.equal(verifyMetaWebhookSignature(raw, validSig.toUpperCase(), `outro_secret, ${secret} `), true);
  assert.equal(verifyMetaWebhookSignature(raw, 'sha256=invalida', secret), false);

  const parsed = parseMetaWebhookPayload(payload);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].eventType, 'dm_inbound');
  assert.equal(parsed[1].eventType, 'comment');
  assert.equal(parsed[1].commentId, 'cmt_xyz');
});

test('Rodada de urgência fim de ano: ecos de oferta/link não ativam pausa humana e continuam imediatamente', async () => {
  const { engine, meta, repo, now } = createLiveHarness();

  // 1. Lead que já recebeu a oferta e recebe follow-up de urgência com preço + pergunta de link
  await engine.processEvent(makeEvent({ igUserId: 'lead_ye_offer', textBody: 'RITUAL' }), now);
  const tEchoOffer = new Date(now.getTime() + 60_000);
  const rEchoOffer = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_ye_offer',
      eventType: 'dm_echo',
      isEcho: true,
      metaMid: 'mid_ye_offer_1',
      textBody:
        'Oi, Ana! Passando rapidinho porque a condição especial de dezembro do Ritual 28 dias (4 caixas + Garrafa Follow 600 ml e Adesivos de brinde por R$233,92 ou R$226,90 no Pix) encerra amanhã, 31/12 🧡 Quer que eu te envie o link pra garantir?',
      occurredAt: tEchoOffer,
    }),
    tEchoOffer,
  );
  assert.equal(rEchoOffer.status, 'PROCESSED');
  assert.equal(rEchoOffer.action, 'RECORD_GARRAFA_HOOK_ECHO');
  const convOffer = await repo.getConversation('lead_ye_offer');
  assert.equal(convOffer?.humanPausedUntil, undefined);
  assert.equal(convOffer?.stage, 'OFFER_SENT');

  // Lead responde 2 minutos depois -> deve receber o link imediatamente, sem pausa humana!
  const tReplyOffer = new Date(tEchoOffer.getTime() + 120_000);
  const rReplyOffer = await engine.processEvent(
    makeEvent({ igUserId: 'lead_ye_offer', textBody: 'Quero sim, pode mandar!', occurredAt: tReplyOffer }),
    tReplyOffer,
  );
  assert.equal(rReplyOffer.status, 'PROCESSED');
  const sentToOffer = meta.sent.filter((m) => m.target === 'lead_ye_offer');
  assert.ok(sentToOffer.some((m) => m.text.includes('follownutrition.com.br/ritual28/')));

  // 2. Lead que já recebeu link e recebe follow-up de urgência com /ritual28/ -> não pausa e responde dúvida imediatamente
  await engine.processEvent(makeEvent({ igUserId: 'lead_ye_link', textBody: 'RITUAL' }), now);
  const tEchoLink = new Date(now.getTime() + 60_000);
  const rEchoLink = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_ye_link',
      eventType: 'dm_echo',
      isEcho: true,
      metaMid: 'mid_ye_link_1',
      textBody:
        'Oi, Bia! Passando rapidinho porque amanhã (31/12) encerra nossa condição especial de dezembro do Ritual 28 dias com Garrafa Follow 600 ml de brinde 🧡 Deixei seu link aqui de novo: https://follownutrition.com.br/ritual28/ — Ficou alguma dúvida?',
      occurredAt: tEchoLink,
    }),
    tEchoLink,
  );
  assert.equal(rEchoLink.action, 'RECORD_GARRAFA_HOOK_ECHO');
  const convLink = await repo.getConversation('lead_ye_link');
  assert.equal(convLink?.humanPausedUntil, undefined);
  assert.equal(convLink?.stage, 'LINK_SENT');

  // 3. Eco humano comum (ex.: SAC) continua ativando pausa humana normalmente
  const tHuman = new Date(now.getTime() + 180_000);
  const rHuman = await engine.processEvent(
    makeEvent({
      igUserId: 'lead_ye_link',
      eventType: 'dm_echo',
      isEcho: true,
      metaMid: 'mid_human_sac',
      textBody: 'Me encaminha seu nome completo e e-mail de compra por favor?',
      occurredAt: tHuman,
    }),
    tHuman,
  );
  assert.equal(rHuman.action, 'HUMAN_PAUSE_20M');
});
