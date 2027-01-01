import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import { AutonomousFollowupHunter } from '../src/services/followup-hunter.ts';
import { followupCopy } from '../src/services/strategic-followups.ts';
import { validateOutboundSafety } from '../src/services/product-label.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import type { MetaClient, MetaSendResult } from '../src/services/meta-client.ts';
import type { ConversationRecord, NormalizedEvent, ScheduledFollowup } from '../src/types.ts';

class MockMeta implements MetaClient {
  sent: Array<{ target: string; text: string; mid: string }> = [];
  private seq = 1;

  async sendDirectMessage(recipientId: string, text: string): Promise<MetaSendResult> {
    const mid = `mid_bot_${this.seq++}`;
    this.sent.push({ target: recipientId, text, mid });
    return { ok: true, messageId: mid };
  }
  async sendPrivateReplyToComment(commentId: string, text: string): Promise<MetaSendResult> {
    const mid = `mid_cmt_${this.seq++}`;
    this.sent.push({ target: commentId, text, mid });
    return { ok: true, messageId: mid };
  }
  async sendPublicCommentReply(_commentId: string, _text: string): Promise<MetaSendResult> {
    return { ok: true, messageId: `mid_pub_${this.seq++}` };
  }
  async fetchUserUsername(): Promise<string | undefined> {
    return 'lead_teste_2027';
  }
}

const silentAi: AiBrain = {
  async decide() {
    return {
      intent: 'OTHER',
      action: 'NO_REPLY',
      confidence: 0.9,
      reason: 'mock',
      provider: 'gemini',
      estimatedCostBrl: 0,
    };
  },
};

function ev(overrides: Partial<NormalizedEvent>): NormalizedEvent {
  return {
    eventKey: `ev_${Math.random().toString(36).slice(2, 10)}`,
    eventType: 'dm_inbound',
    igAccountId: 'ig_follow_123',
    igUserId: 'lead_1',
    metaMid: `mid_in_${Math.random().toString(36).slice(2, 10)}`,
    textBody: 'RITUAL',
    isEcho: false,
    occurredAt: new Date('2027-01-01T16:30:00Z'),
    rawPayload: {},
    ...overrides,
  };
}

test('Downsell 2027: ativo em 01/01/2027 e todas as variações após FOLLOWUP_OFFER slot 3 enviam 2 caixas R$119 (nunca 4 caixas)', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: silentAi });
  const runner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => false });
  const t0 = new Date('2027-01-01T11:00:00Z'); // 08:00 BRT (+850m = 22:10 BRT, dentro da janela 08h00-22h30)

  const phrases = [
    'Sim',
    'Quero conhecer a segunda opção',
    'Qual seria essa segunda opção?',
    'Me fala sobre essa opção de 2 caixas',
    'Tenho interesse na outra opção',
    'Pode mandar',
  ];

  for (let i = 0; i < phrases.length; i++) {
    const uid = `lead_ds_2027_${i}`;
    await engine.processEvent(ev({ igUserId: uid, textBody: 'RITUAL', occurredAt: t0 }), t0);
    const t1 = new Date(t0.getTime() + 60_000);
    await engine.processEvent(ev({ igUserId: uid, textBody: 'Sim', occurredAt: t1 }), t1);

    // Avança os 3 slots de FOLLOWUP_OFFER até o slot 3 que menciona "opção menor de 2 caixas"
    await runner.runOnce(new Date(t1.getTime() + 50 * 60_000));
    await runner.runOnce(new Date(t1.getTime() + 250 * 60_000));
    await runner.runOnce(new Date(t1.getTime() + 850 * 60_000));

    const lastSentBefore = meta.sent.filter((m) => m.target === uid).at(-1)!;
    assert.match(lastSentBefore.text, /opção menor de 2 caixas/i);

    const tReply = new Date(t1.getTime() + 860 * 60_000);
    const res = await engine.processEvent(
      ev({ igUserId: uid, textBody: phrases[i], occurredAt: tReply }),
      tReply,
    );
    assert.equal(res.status, 'PROCESSED', `Frase "${phrases[i]}" deveria enviar downsell`);
    const lastSentAfter = meta.sent.filter((m) => m.target === uid).at(-1)!;
    assert.match(lastSentAfter.text, /119,00/, `Frase "${phrases[i]}" deveria receber oferta R$119,00`);
    assert.doesNotMatch(lastSentAfter.text, /link do Ritual de 4 caixas/i);
    const conv = await repo.getConversation(uid);
    assert.equal(conv?.stage, 'DOWNSELL_OFFERED');
  }

  // Aceitando o downsell -> recebe link RITUAL2
  const uid0 = 'lead_ds_2027_0';
  const tLink = new Date(t0.getTime() + 870 * 60_000);
  const resLink = await engine.processEvent(
    ev({ igUserId: uid0, textBody: 'Quero o link', occurredAt: tLink }),
    tLink,
  );
  assert.equal(resLink.status, 'PROCESSED');
  const sentLink = meta.sent.filter((m) => m.target === uid0).at(-1)!;
  assert.match(sentLink.text, /promocode=RITUAL2|Assim que concluir/);
});

test('AutonomousFollowupHunter: caça leads parados >= 30m em LINK_SENT/OFFER_SENT/WAIT_INTEREST, reativa CHECKOUT retido e envia "Deu certo de fechar?"', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: silentAi });
  const hunter = new AutonomousFollowupHunter({ config, repo, intervalMinutes: 5 });
  const runner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => false });
  const t0 = new Date('2027-01-01T14:00:00Z'); // 11:00 BRT

  // 1. Lead LINK_SENT cujo CHECKOUT ficou HELD por buyer_identity_unverified (cenário real de produção!)
  await engine.processEvent(ev({ igUserId: 'lead_lk_held', textBody: 'RITUAL', occurredAt: t0 }), t0);
  await engine.processEvent(ev({ igUserId: 'lead_lk_held', textBody: 'Sim', occurredAt: new Date(t0.getTime() + 10_000) }), new Date(t0.getTime() + 10_000));
  await engine.processEvent(ev({ igUserId: 'lead_lk_held', textBody: 'Quero o link', occurredAt: new Date(t0.getTime() + 20_000) }), new Date(t0.getTime() + 20_000));

  // Simula o bug antigo que travava em HELD buyer_identity_unverified
  const oldRunner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => 'unlinked' });
  await oldRunner.runOnce(new Date(t0.getTime() + 35 * 60_000));
  assert.equal(meta.sent.filter((m) => m.target === 'lead_lk_held' && /Deu certo de fechar/.test(m.text)).length, 0);

  // 2. Lead OFFER_SENT sem follow-up agendado (órfão após pausa/eco)
  await engine.processEvent(ev({ igUserId: 'lead_off_orphan', textBody: 'RITUAL', occurredAt: t0 }), t0);
  await engine.processEvent(ev({ igUserId: 'lead_off_orphan', textBody: 'Sim', occurredAt: new Date(t0.getTime() + 10_000) }), new Date(t0.getTime() + 10_000));
  await repo.cancelPendingFollowups('lead_off_orphan', 'simulated_restart');

  // 3. Lead WAIT_INTEREST sem follow-up agendado (órfão)
  await engine.processEvent(ev({ igUserId: 'lead_inv_orphan', textBody: 'RITUAL', occurredAt: t0 }), t0);
  await repo.cancelPendingFollowups('lead_inv_orphan', 'simulated_restart');

  // 4. Lead opt-out NÃO deve ser tocado pelo hunter
  await engine.processEvent(ev({ igUserId: 'lead_optout', textBody: 'RITUAL', occurredAt: t0 }), t0);
  await engine.processEvent(ev({ igUserId: 'lead_optout', textBody: 'Não tenho interesse', occurredAt: new Date(t0.getTime() + 10_000) }), new Date(t0.getTime() + 10_000));

  // Roda o AutonomousFollowupHunter 50 min depois (11:50 BRT)
  const tHunt = new Date(t0.getTime() + 50 * 60_000);
  const hunted = await hunter.runOnce(tHunt, false);
  assert.equal(hunted.unheldCheckout, 1, 'Deveria reativar CHECKOUT retido por buyer_identity_unverified');
  assert.equal(hunted.offerEligible, 1, 'Deveria caçar OFFER_SENT órfão');
  assert.equal(hunted.inviteEligible, 1, 'Deveria caçar WAIT_INTEREST órfão');
  assert.equal(hunted.scheduled, 2);

  // Roda o FollowupRunner logo após o stagger (1 min depois)
  const runRes = await runner.runOnce(new Date(tHunt.getTime() + 60_000));
  assert.equal(runRes.sent, 3, 'Todos os 3 leads caçados/reativados devem receber follow-up!');
  const lkMsg = meta.sent.filter((m) => m.target === 'lead_lk_held').at(-1)!;
  assert.match(lkMsg.text, /Deu certo de fechar\? Ficou alguma dúvida\?/);
  assert.equal(meta.sent.filter((m) => m.target === 'lead_optout').length, 1, 'Opt-out protegido');
});

test('Copies curtas de follow-up (Creator e B2C): passam na segurança, sem travessão, sem textão e sem despejar oferta antes da resposta', () => {
  const baseConv = (overrides: Partial<ConversationRecord>): ConversationRecord => ({
    igUserId: 'lead_copy',
    stage: 'WAIT_INTEREST',
    activeCampaign: 'RITUAL28',
    isBuyer: false,
    isExistingCreator: false,
    optOut: false,
    reentryCampaigns: [],
    metadata: { firstName: 'Camila' },
    createdAt: new Date('2027-01-01T12:00:00Z'),
    updatedAt: new Date('2027-01-01T12:00:00Z'),
    ...overrides,
  });
  const baseItem = (overrides: Partial<ScheduledFollowup>): ScheduledFollowup => ({
    igUserId: 'lead_copy',
    stage: 'INVITE',
    slot: 1,
    anchorMid: 'mid_1',
    campaignCode: 'RITUAL28',
    scheduledFor: new Date('2027-01-01T13:00:00Z'),
    status: 'PENDING',
    ...overrides,
  });

  const matrix: Array<{ item: ScheduledFollowup; conv: ConversationRecord; allowUrl?: boolean; maxLen?: number }> = [
    ...[1, 2, 3].map((slot) => ({ item: baseItem({ stage: 'INVITE', slot: slot as 1 | 2 | 3 }), conv: baseConv({ stage: 'WAIT_INTEREST' }) })),
    ...[1, 2, 3].map((slot) => ({ item: baseItem({ stage: 'OFFER', slot: slot as 1 | 2 | 3 }), conv: baseConv({ stage: 'OFFER_SENT' }) })),
    ...[1, 2, 3].map((slot) => ({ item: baseItem({ stage: 'OFFER', slot: slot as 1 | 2 | 3 }), conv: baseConv({ stage: 'DOWNSELL_OFFERED' }) })),
    ...[1, 2, 3].map((slot) => ({ item: baseItem({ stage: 'CHECKOUT', slot: slot as 1 | 2 | 3 }), conv: baseConv({ stage: 'LINK_SENT' }) })),
    ...[1, 2, 3].map((slot) => ({ item: baseItem({ stage: 'CHECKOUT', slot: slot as 1 | 2 | 3 }), conv: baseConv({ stage: 'DOWNSELL_LINK_SENT' }) })),
    ...[1, 2].map((slot) => ({ item: baseItem({ stage: 'DEFERRED_SOFT', slot: slot as 1 | 2 }), conv: baseConv({ stage: 'OFFER_SENT' }) })),
    ...[1, 2, 3].map((slot) => ({
      item: baseItem({ stage: 'INVITE', slot: slot as 1 | 2 | 3, campaignCode: 'B2C_LOJA' }),
      conv: baseConv({ stage: 'WAIT_INTEREST', activeCampaign: 'B2C_LOJA' }),
      allowUrl: slot === 3,
      maxLen: slot === 3 ? 280 : 210,
    })),
    ...[1, 2, 3].map((slot) => ({
      item: baseItem({ stage: 'CHECKOUT', slot: slot as 1 | 2 | 3, campaignCode: 'B2C_LOJA' }),
      conv: baseConv({ stage: 'LINK_SENT', activeCampaign: 'B2C_LOJA' }),
    })),
    ...[1, 2].map((slot) => ({
      item: baseItem({ stage: 'DEFERRED_SOFT', slot: slot as 1 | 2, campaignCode: 'B2C_LOJA' }),
      conv: baseConv({ stage: 'WAIT_INTEREST', activeCampaign: 'B2C_LOJA' }),
    })),
  ];

  for (const row of matrix) {
    const text = followupCopy(row.item, row.conv, false);
    assert.ok(validateOutboundSafety(text, row.allowUrl), `Copy falhou em validateOutboundSafety: ${text}`);
    assert.doesNotMatch(text, /[—–]/, `Travessão proibido na copy: ${text}`);
    assert.ok(text.length <= (row.maxLen ?? 210), `Copy longa demais (${text.length} chars): ${text}`);
    if (!row.allowUrl) {
      assert.doesNotMatch(text, /https?:\/\//, `Não deve despejar link antes da resposta: ${text}`);
    }
  }
});

test('Não-creator orgânico (B2C_LOJA): detecta automaticamente, envia follow-up curto de site, entrega link oficial na resposta e acompanha checkout', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const productAi: AiBrain = {
    async decide() {
      return {
        intentTag: 'faq_loja_fisica',
        action: 'REPLY_ONLY',
        replyText: 'Hoje vendemos o HydroGlow somente pelo nosso site oficial, com envio direto pra todo o Brasil 🧡',
        reason: 'store_channel_faq',
        provider: 'gemini',
        estimatedCostBrl: 0.001,
      };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai: productAi });
  const hunter = new AutonomousFollowupHunter({ config, repo, intervalMinutes: 5 });
  const runner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => false });
  const t0 = new Date('2027-01-01T14:00:00Z'); // 11:00 BRT

  // 1. Lead não-creator pergunta sobre o produto ("Me explica sobre o HydroGlow")
  const uid1 = 'lead_b2c_org_1';
  const r1 = await engine.processEvent(ev({ igUserId: uid1, textBody: 'Me explica sobre o HydroGlow', occurredAt: t0 }), t0);
  assert.equal(r1.action, 'SENT_FAQ_EXPLORE');
  const conv1 = await repo.getConversation(uid1);
  assert.equal(conv1?.activeCampaign, 'B2C_LOJA');
  assert.equal(conv1?.stage, 'WAIT_INTEREST');

  // 2. Lead não-creator pergunta o sabor ("Qual o sabor do HydroGlow?" -> FAQ_LABEL_FLAVOR)
  const uid2 = 'lead_b2c_org_2';
  const r2 = await engine.processEvent(ev({ igUserId: uid2, textBody: 'Qual o sabor do HydroGlow?', occurredAt: t0 }), t0);
  assert.equal(r2.action, 'SENT_FAQ_LABEL_FLAVOR');
  const conv2 = await repo.getConversation(uid2);
  assert.equal(conv2?.activeCampaign, 'B2C_LOJA');
  assert.equal(conv2?.stage, 'WAIT_INTEREST');

  // 3. Lead não-creator faz pergunta livre respondida pela IA ("Vocês vendem HydroGlow em farmácia?")
  const uid3 = 'lead_b2c_org_3';
  const r3 = await engine.processEvent(ev({ igUserId: uid3, textBody: 'Vocês vendem HydroGlow em farmácia?', occurredAt: t0 }), t0);
  assert.equal(r3.action, 'SENT_AI_REPLY');
  const conv3 = await repo.getConversation(uid3);
  assert.equal(conv3?.activeCampaign, 'B2C_LOJA');
  assert.equal(conv3?.stage, 'WAIT_INTEREST');

  // Simula perda de agenda no uid2 e uid3 para provar que o Hunter também caça B2C orgânico!
  await repo.cancelPendingFollowups(uid2, 'simulated_restart');
  await repo.cancelPendingFollowups(uid3, 'simulated_restart');
  const tHunt = new Date(t0.getTime() + 50 * 60_000);
  const hunted = await hunter.runOnce(tHunt, false);
  assert.equal(hunted.inviteEligible, 2, 'Hunter deve caçar leads B2C_LOJA orgânicos parados');

  // 45-51 min depois, todos recebem follow-up curto de site (sem mencionar #teamFollow)
  const fu1 = await runner.runOnce(new Date(tHunt.getTime() + 60_000));
  assert.equal(fu1.sent, 3);
  for (const uid of [uid1, uid2, uid3]) {
    const msg = meta.sent.filter((m) => m.target === uid).at(-1)!;
    assert.match(msg.text, /testar o HydroGlow.*link do nosso site/i);
    assert.doesNotMatch(msg.text, /#teamFollow|creator/i);
  }

  // Lead 1 responde "Sim, quero!" -> recebe imediatamente link oficial do site e entra em LINK_SENT
  const tReply = new Date(tHunt.getTime() + 5 * 60_000);
  const rLink = await engine.processEvent(ev({ igUserId: uid1, textBody: 'Sim, quero!', occurredAt: tReply }), tReply);
  assert.equal(rLink.action, 'SENT_B2C_STORE_LINK');
  const linkMsg = meta.sent.filter((m) => m.target === uid1).at(-1)!;
  assert.match(linkMsg.text, /https:\/\/follownutrition\.com\.br\/\?utm_source=instagram/);
  assert.doesNotMatch(linkMsg.text, /#teamFollow|CREATOR28/);
  assert.equal((await repo.getConversation(uid1))?.stage, 'LINK_SENT');

  // 31 min depois -> recebe follow-up curto de checkout B2C
  const fuCheckout = await runner.runOnce(new Date(tReply.getTime() + 31 * 60_000));
  assert.equal(fuCheckout.sent, 1);
  const ckMsg = meta.sent.filter((m) => m.target === uid1).at(-1)!;
  assert.equal(ckMsg.text, 'Oii! Deu certo de escolher seu kit no site? Ficou alguma dúvida? 🧡');
});

test('Downsell: responder "Sim" ao novo FOLLOWUP_OFFER curto de 2 caixas envia link RITUAL2 imediatamente', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: silentAi });
  const runner = new FollowupRunner({ config, repo, meta, refreshBuyer: async () => false });
  const t0 = new Date('2027-01-01T14:00:00Z'); // 11:00 BRT
  const uid = 'lead_ds_short_fu';

  await engine.processEvent(ev({ igUserId: uid, textBody: 'RITUAL', occurredAt: t0 }), t0);
  await engine.processEvent(ev({ igUserId: uid, textBody: 'Sim', occurredAt: new Date(t0.getTime() + 60_000) }), new Date(t0.getTime() + 60_000));
  await engine.processEvent(ev({ igUserId: uid, textBody: 'Tem opção menor?', occurredAt: new Date(t0.getTime() + 120_000) }), new Date(t0.getTime() + 120_000));
  assert.equal((await repo.getConversation(uid))?.stage, 'DOWNSELL_OFFERED');

  // 42 min depois recebe FOLLOWUP_OFFER curto de 2 caixas
  const tFu = new Date(t0.getTime() + 44 * 60_000);
  assert.equal((await runner.runOnce(tFu)).sent, 1);
  const dsFu = meta.sent.filter((m) => m.target === uid).at(-1)!;
  assert.match(dsFu.text, /O que achou da opção de 2 caixas\? Quer que eu te mande o link pra garantir\?/);

  // Responde "Sim" -> envia link RITUAL2 na hora!
  const tYes = new Date(tFu.getTime() + 60_000);
  const resYes = await engine.processEvent(ev({ igUserId: uid, textBody: 'Sim', occurredAt: tYes }), tYes);
  assert.equal(resYes.action, 'SENT_DOWNSELL_LINK');
  assert.match(meta.sent.filter((m) => m.target === uid).at(-1)!.text, /promocode=RITUAL2|Assim que concluir/);
});

test('Entrada com 2 caixas dá acesso normal ao #teamFollow: responde dúvida determinística, bloqueia copy errada na barreira e avança pro link', async () => {
  // 1. Barreira de segurança bloqueia a frase errada do print (arquiteturalmente impossível repetir)
  assert.equal(
    validateOutboundSafety(
      'Na opção de 2 caixas você foca em testar e criar seus primeiros conteúdos com o produto. A parceria oficial completa com portal, cupom de 10% e comissão é liberada a partir do Ritual de 4 caixas. Faz sentido para você?',
    ),
    false,
  );

  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  const engine = new FunnelEngine({ config, repo, meta, ai: silentAi });
  const t0 = new Date('2027-01-01T15:00:00Z');

  // 2. Em DOWNSELL_OFFERED, a oferta de 2 caixas já esclarece acesso normal ao #teamFollow + reposição proporcional
  const uid1 = 'lead_2cx_parceria_1';
  await engine.processEvent(ev({ igUserId: uid1, textBody: 'RITUAL', occurredAt: t0 }), t0);
  await engine.processEvent(ev({ igUserId: uid1, textBody: 'Sim', occurredAt: new Date(t0.getTime() + 30_000) }), new Date(t0.getTime() + 30_000));
  await engine.processEvent(ev({ igUserId: uid1, textBody: 'Tem opção menor?', occurredAt: new Date(t0.getTime() + 60_000) }), new Date(t0.getTime() + 60_000));
  const dsOffer = meta.sent.filter((m) => m.target === uid1).at(-1)!.text;
  assert.match(dsOffer, /Cupom de 10%, portal, roteiro e grupo #teamFollow/);
  assert.match(dsOffer, /parceira oficial do #teamFollow/);
  assert.match(dsOffer, /primeira reposição gratuita você recebe a mesma quantidade de caixas/);

  // Pergunta exata do print ("Mas também entrou como parceira oficial?")
  const tQ = new Date(t0.getTime() + 90_000);
  const resQ = await engine.processEvent(
    ev({ igUserId: uid1, textBody: 'Mas também entrou como parceira oficial?', occurredAt: tQ }),
    tQ,
  );
  assert.equal(resQ.action, 'SENT_FAQ_DOWNSELL_PARTNERSHIP');
  const faqReply = meta.sent.filter((m) => m.target === uid1).at(-1)!.text;
  assert.match(faqReply, /mesmo acesso normal à parceria oficial do #teamFollow/i);
  assert.match(faqReply, /Garrafa Follow \+ Adesivos de brinde/i);
  assert.match(faqReply, /mesma quantidade de caixas com que decidiu entrar de início/i);
  assert.match(faqReply, /Quer que eu te mande o link das 2 caixas/i);

  // Responder "Sim" logo após o FAQ envia o link RITUAL2 imediatamente
  const tSim = new Date(t0.getTime() + 120_000);
  const resSim = await engine.processEvent(ev({ igUserId: uid1, textBody: 'Sim', occurredAt: tSim }), tSim);
  assert.equal(resSim.action, 'SENT_DOWNSELL_LINK');

  // 3. Mesmo após já ter recebido o link (DOWNSELL_LINK_SENT), a dúvida recebe a mesma resposta correta sem perguntar de novo pelo link
  const tQ2 = new Date(t0.getTime() + 150_000);
  const resQ2 = await engine.processEvent(
    ev({ igUserId: uid1, textBody: 'E com 2 caixas vem quantas na reposição?', occurredAt: tQ2 }),
    tQ2,
  );
  assert.equal(resQ2.action, 'SENT_FAQ_DOWNSELL_PARTNERSHIP');
  const faqReply2 = meta.sent.filter((m) => m.target === uid1).at(-1)!.text;
  assert.match(faqReply2, /mesma quantidade de caixas com que decidiu entrar de início/i);
  assert.doesNotMatch(faqReply2, /Quer que eu te mande o link das 2 caixas/i);
});

test('Pergunta composta de pré-venda (caso real Izabeli): nunca sequestra com FAQ seco, responde todas as dúvidas + oferta e avança pro link', async () => {
  const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: 'ig_follow_123' });
  const repo = new InMemoryRepository(true);
  const meta = new MockMeta();
  let aiCalls = 0;
  const trackingAi: AiBrain = {
    async decide() {
      aiCalls++;
      return {
        intentTag: 'faq_composta',
        action: 'REPLY_ONLY',
        replyText: 'O sabor é Morango com Lichia e pedidos aprovados até 11h BRT saem no mesmo dia útil 🧡',
        reason: 'multi_non_price',
        provider: 'gemini',
        estimatedCostBrl: 0.001,
      };
    },
  };
  const engine = new FunnelEngine({ config, repo, meta, ai: trackingAi });
  const t0 = new Date('2027-01-01T16:00:00Z');

  // 1. Reprodução exata da mensagem da Izabeli após gancho de janeiro
  const uid = 'lead_izabeli_multi';
  const msgIzabeli =
    'Oii, Camille! 🧡 Tenho interesse sim! Antes de garantir, você me passa os detalhes? Qual o valor do primeiro Ritual nessa condição de criadora, formas de pagamento e o que exatamente vem nas 4 caixas? E como funciona a reposição depois dos 28 dias? Obrigada!';
  const res = await engine.processEvent(ev({ igUserId: uid, textBody: msgIzabeli, occurredAt: t0 }), t0);
  assert.equal(res.action, 'SENT_OFFER');
  const reply = meta.sent.filter((m) => m.target === uid).at(-1)!.text;
  assert.match(reply, /R\$233,92/);
  assert.match(reply, /2x sem juros/i);
  assert.match(reply, /Pix/i);
  assert.match(reply, /28 sachês.*Morango com Lichia.*colágeno hidrolisado/i);
  assert.match(reply, /Garrafa Follow 600 ml \+ Adesivos de brinde/i);
  assert.match(reply, /Reposição após 28 dias/i);
  assert.match(reply, /Quer que eu te envie o link pra garantir/i);
  assert.equal((await repo.getConversation(uid))?.stage, 'OFFER_SENT');

  // Aceite imediato após a resposta completa envia o link /ritual28/
  const t1 = new Date(t0.getTime() + 60_000);
  const resLink = await engine.processEvent(ev({ igUserId: uid, textBody: 'Sim, pode mandar!', occurredAt: t1 }), t1);
  assert.equal(resLink.action, 'SENT_LINK');
  assert.match(meta.sent.filter((m) => m.target === uid).at(-1)!.text, /follownutrition\.com\.br\/ritual28\//);

  // 2. Pergunta com TODOS os 6 temas juntos continua abaixo do limite de 1000 chars da Meta API
  const uidAll = 'lead_multi_all_6';
  const msgAll =
    'Tenho interesse! Qual o valor, formas de pagamento, o que vem nas 4 caixas, como funciona a reposição depois dos 28 dias, qual a comissão e qual o prazo de entrega/frete?';
  const resAll = await engine.processEvent(ev({ igUserId: uidAll, textBody: msgAll, occurredAt: t0 }), t0);
  assert.equal(resAll.action, 'SENT_OFFER');
  const replyAll = meta.sent.filter((m) => m.target === uidAll).at(-1)!.text;
  assert.ok(replyAll.length <= 950, `Resposta excedeu 950 chars (${replyAll.length})`);

  // 3. Pergunta composta sem preço (sabor + frete) NÃO é sequestrada por FAQ_LABEL_FLAVOR nem FAQ_SHIPPING -> vai pra IA responder tudo
  const uid2 = 'lead_multi_non_price';
  const res2 = await engine.processEvent(
    ev({ igUserId: uid2, textBody: 'Qual o sabor do HydroGlow e qual o prazo de entrega?', occurredAt: t0 }),
    t0,
  );
  assert.equal(res2.action, 'SENT_AI_REPLY');
  assert.equal(aiCalls, 1);
});
