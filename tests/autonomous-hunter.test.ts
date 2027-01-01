import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import { AutonomousFollowupHunter } from '../src/services/followup-hunter.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import type { MetaClient, MetaSendResult } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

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
