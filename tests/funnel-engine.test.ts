import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { OFFICIAL_COPIES } from '../src/config/knowledge-base.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import {
  type MetaClient,
  type MetaSendResult,
  type NativeDirectMessage,
  parseMetaWebhookPayload,
  verifyMetaWebhookSignature,
} from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

class MockMetaClient implements MetaClient {
  sent: Array<{ channel: string; target: string; text: string; messageId: string }> = [];
  nextResult?: MetaSendResult;
  directHistory?: NativeDirectMessage[];

  async fetchDirectHistory() {
    return this.directHistory;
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
  const config = loadConfig({ ENGINE_MODE: 'LIVE', AI_PROVIDER: 'gemini' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMetaClient();
  const ai = new MockAiBrain();
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const now = new Date('2026-12-02T15:00:00Z');
  return { config, repo, meta, ai, engine, now };
}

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
  assert.match(meta.sent[2].text, /229,90/);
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
  assert.match(meta.sent[1].text, /229,90/);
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
  assert.match(meta.sent[1].text, /229,90/);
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
    await reminder('test_reminder_' + i, OFFICIAL_COPIES.followupOffer, 5);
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
  assert.match(meta.sent[1].text, /229,90/);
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

test('Creator já ativa recebe só suporte mesmo se a IA sugerir oferta ou link', async () => {
  const { engine, meta, ai, repo, now } = createLiveHarness();
  const lead = 'creator_fixture';
  await engine.processEvent(makeEvent({ igUserId: lead, textBody: 'RITUAL' }), now);
  const conv = (await repo.getConversation(lead))!;
  conv.isExistingCreator = true;
  await repo.upsertConversation(conv);
  const t = new Date(now.getTime() + 5_000);
  ai.nextDecision.action = 'SEND_LINK';
  const question = makeEvent({ igUserId: lead, textBody: 'Como vejo meu cupom do Ritual?', occurredAt: t });
  await engine.processEvent(question, t);
  await engine.processEvent(question, t);
  assert.equal(meta.sent.length, 2);
  assert.match(meta.sent[1].text, /Recebemos sua mensagem/);
  assert.doesNotMatch(meta.sent[1].text, /\/ritual28\/|R\$|condição de compra/);
});

test('Mascarar uma marcação de Story como compartilhamento não dispara convite', async () => {
  const { engine, meta, now } = createLiveHarness();
  const [event] = parseMetaWebhookPayload({ entry: [{ id: 'follow', messaging: [{
    sender: { id: 'creator' }, recipient: { id: 'follow' }, timestamp: now.getTime(),
    message: { mid: 'story_share', text: 'RITUAL', attachments: [{ type: 'share', payload: { url: 'https://www.instagram.com/stories/example/123/' } }] },
  }] }] });
  assert.equal(event.eventType, 'story_mention');
  const result = await engine.processEvent(event, now);
  assert.equal(result.reason, 'story_mention_for_manual_review');
  assert.equal(meta.sent.length, 0);
});

test('Só convida a explicar uma dúvida quando a mensagem a anuncia sem explicá-la', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  const sync = (igUserId: string, textBody: string, eventType: NormalizedEvent['eventType'] = 'dm_inbound') =>
    engine.processEvent(makeEvent({ igUserId, textBody, eventType }), now);
  ai.nextDecision.replyText = 'Oi! Pode me contar a sua dúvida por aqui? 🧡';

  assert.equal((await sync('referral', 'Indiquei uma amiga pra vocês')).reason, 'generic_doubt_prompt_removed');
  assert.equal((await sync('posted', 'Postei um story de vocês')).reason, 'generic_doubt_prompt_removed');
  assert.equal((await sync('creator_posted', 'Já postei um story de vocês')).action, 'SENT_CREATOR_SUPPORT');
  assert.doesNotMatch(meta.sent[0].text, /dúvida/);
  assert.equal((await sync('mention', 'Tenho uma dúvida', 'story_mention')).reason, 'story_mention_for_manual_review');
  assert.equal((await sync('reel', 'Tenho uma dúvida', 'reel_share')).action, 'SENT_INVITE');
  assert.doesNotMatch(meta.sent[1].text, /Pode me contar/);

  assert.equal((await sync('wants_details', 'Oii, fiquei com uma dúvida 🤔')).action, 'SENT_ASK_DOUBT_DETAILS');
  assert.equal((await sync('wants_details', 'Ainda tenho uma pergunta')).reason, 'waiting_for_doubt_details');
  assert.equal((await sync('objection', 'Tenho uma objeção')).action, 'SENT_ASK_DOUBT_DETAILS');
  assert.equal((await sync('confused', 'Não entendi direito')).action, 'SENT_ASK_DOUBT_DETAILS');
  assert.equal((await sync('multiple', 'Tenho uma dúvida. O frete é grátis?')).reason, 'generic_doubt_prompt_removed');
  assert.equal(meta.sent.length, 5);
});

test('Retira a pergunta genérica sem apagar o agradecimento ou a resposta à dúvida explícita', async () => {
  const { engine, meta, ai, now } = createLiveHarness();
  ai.nextDecision.replyText = 'Obrigada pela indicação! Pode me contar sua dúvida por aqui 🧡';
  await engine.processEvent(makeEvent({ igUserId: 'referral_reply', textBody: 'Indiquei a marca para uma amiga' }), now);
  assert.equal(meta.sent[0]?.text, 'Obrigada pela indicação!');

  ai.nextDecision.replyText = 'O sabor é morango com lichia. Me conta qual é a sua dúvida por aqui?';
  await engine.processEvent(makeEvent({ igUserId: 'product_question', textBody: 'Qual é o sabor?' }), now);
  assert.equal(meta.sent[1]?.text, 'O sabor é morango com lichia.');

  ai.nextDecision.replyText = 'Claro! Pode me dizer sua dúvida? Estou aqui para te ajudar.';
  await engine.processEvent(makeEvent({ igUserId: 'creator_question', textBody: 'Posso mudar meu cupom?' }), now);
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

test('Pausa humana de 40min (dm_echo humano) bloqueia automação e retoma após 40min', async () => {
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
  assert.equal(rEcho.action, 'HUMAN_PAUSE_40M');

  // 15 minutos depois, lead responde -> ainda em pausa humana!
  const t15 = new Date(now.getTime() + 15 * 60_000);
  const rDuring = await engine.processEvent(
    makeEvent({ igUserId: 'lead_human', textBody: 'RITUAL', occurredAt: t15 }),
    t15,
  );
  assert.equal(rDuring.status, 'HELD');
  assert.equal(rDuring.reason, 'human_pause_active');
  assert.equal(meta.sent.length, 0);

  // 45 minutos após a última mensagem (de qualquer lado) -> retoma!
  const t61 = new Date(t15.getTime() + 45 * 60_000);
  const rAfter = await engine.processEvent(
    makeEvent({ igUserId: 'lead_human', textBody: 'RITUAL', occurredAt: t61 }),
    t61,
  );
  assert.equal(rAfter.status, 'PROCESSED');
  assert.equal(meta.sent.length, 1);
});

test('Guardrails absolutos: gestante -> HUMAN, 1 caixa -> HUMAN, oferta expirada/divergente -> HELD', async () => {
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
  assert.equal(rOneBox.status, 'HELD');
  assert.equal(rOneBox.reason, 'explicit_one_box_manual');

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
  assert.equal(meta.sent.length, 1); // só o convite saiu; oferta retida!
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
  assert.match(meta.sent[2].text, /não inclui o copo/);

  // Cliente fora do Ritual faz dúvida livre -> aciona IA contextual
  const rAi = await engine.processEvent(
    makeEvent({ igUserId: 'lead_org', textBody: 'Como que toma esse sachê no dia a dia?' }),
    now,
  );
  assert.equal(rAi.status, 'PROCESSED');
  assert.equal(ai.calls, 1);
  assert.match(meta.sent[3].text, /misturar 1 sachê/);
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
