import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository, type CreatorRadarState } from '../src/db/repository.ts';
import type { AiBrain } from '../src/services/ai-brain.ts';
import { FollowupRunner } from '../src/services/followup-runner.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import type { CreatorShippingIssue } from '../src/services/creator-shipping-issue.ts';
import type { MetaClient } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

const now = new Date('2026-12-11T12:00:00Z');
const config = loadConfig({ ENGINE_MODE: 'LIVE', IG_USER_ID: '1000' });
const event: NormalizedEvent = {
  eventKey: 'dm:synthetic', eventType: 'dm_inbound', igAccountId: '1000', igUserId: '2000',
  metaMid: 'synthetic', signedMetaWebhook: true, textBody: 'Você pode me explicar o produto?',
  occurredAt: now, isEcho: false, rawPayload: {},
};

class RadarRepository extends InMemoryRepository {
  handles: Array<string | undefined> = [];
  preferences: Array<{ optOut: boolean; pause?: Date }> = [];
  state: CreatorRadarState = { linked: false, isExistingCreator: false };
  unavailable = false;
  matchHandle?: string;
  shipping: Array<{key:string; issue:CreatorShippingIssue}> = [];
  shippingUnavailable = false;

  override async recordCreatorShippingIssue(_igUserId: string,key: string,issue: CreatorShippingIssue) {
    if (this.shippingUnavailable) throw new Error('simulated bridge outage');
    this.shipping.push({key,issue});
    return 'IG-SAC-fixture';
  }

  override async resolveCreatorRadar(_igUserId: string, handle: string | undefined) {
    if (this.unavailable) throw new Error('simulated repository outage');
    this.handles.push(handle);
    if (handle && handle === this.matchHandle) return { linked: true, isExistingCreator: true };
    return this.state;
  }

  override async syncRadarPreferences(_igUserId: string, optOut: boolean, pause?: Date) {
    this.preferences.push({ optOut, pause });
  }
}

function harness() {
  const repo = new RadarRepository(true);
  let aiCalls = 0;
  let sends = 0;
  let profileReads = 0;
  const send = async () => { sends++; return { ok: true, messageId: 'synthetic-send' }; };
  const meta: MetaClient = {
    fetchUserUsername: async () => { profileReads++; return '@Creator.Teste'; },
    sendDirectMessage: send, sendPrivateReplyToComment: send, sendPublicCommentReply: send,
  };
  const ai: AiBrain = { decide: async () => { aiCalls++; throw new Error('Unexpected AI call'); } };
  return { repo, meta, engine: new FunnelEngine({ config, repo, meta, ai }),
    calls: () => ({ aiCalls, sends, profileReads }) };
}

test('Radar usa username da Meta em DM sem handle e persiste creator ativa em silêncio', async () => {
  const { repo, engine, calls } = harness();
  repo.matchHandle = 'creator.teste';
  const result = await engine.processEvent(event, now);
  assert.equal(result.reason, 'existing_creator_manual_only');
  assert.equal((await repo.getConversation(event.igUserId))?.isExistingCreator, true);
  assert.deepEqual(repo.handles, [undefined, 'creator.teste']);
  assert.deepEqual(calls(), { aiCalls: 0, sends: 0, profileReads: 1 });
});

test('contestação de creator autenticada abre a ponte antes do silêncio, inclusive sob pausa humana',async()=>{
  const {repo,engine,calls} = harness();
  repo.state = {linked:true,isExistingCreator:true,blockReason:'omnichannel_human_pause'};
  const dm = {...event,textBody:'Oi! Meu pedido ainda não chegou.'};
  assert.equal((await engine.processEvent(dm,now)).action,'CREATOR_SHIPMENT_HANDOFF');
  assert.deepEqual(repo.shipping.map(({issue})=>issue),['shipment_delay']);
  await engine.processEvent(dm,now);
  assert.equal(repo.shipping[0].key,repo.shipping[1].key);
  for (const ignored of [{signedMetaWebhook:false},{reviewedRecovery:true},{igAccountId:'wrong'},
    {eventType:'comment' as const},{textBody:'Obrigada pelo rastreio, chegou certinho!'}]) {
    await engine.processEvent({...dm,...ignored},now);
  }
  repo.state.blockReason = 'creator_identity_conflict';
  await engine.processEvent(dm,now);
  repo.state.blockReason = 'omnichannel_opt_out';
  await engine.processEvent(dm,now);
  assert.equal(repo.shipping.length,2);
  assert.equal(calls().sends,0);
  assert.equal(calls().aiCalls,0);
});

test('falha ao gravar a contestação é retentável e preserva silêncio do Direct',async()=>{
  const {repo,engine,calls} = harness();
  repo.state = {linked:true,isExistingCreator:true};
  repo.shippingUnavailable = true;
  const result = await engine.processEvent({...event,textBody:'O kit veio sem o copo.'},now);
  assert.equal(result.reason,'creator_shipment_handoff_unavailable');
  assert.equal(result.retryable,true);
  assert.equal(calls().sends,0);
});

test('a primeira DM de uma rajada ainda abre o caso se a última só agradecer',async()=>{
  const {repo,engine,calls} = harness();
  repo.state = {linked:true,isExistingCreator:true};
  const complaint = {...event,textBody:'A caixa chegou amassada.'};
  assert.equal((await engine.recordCoalescedInbound(complaint,now))?.action,'CREATOR_SHIPMENT_HANDOFF');
  await engine.processEvent({...event,eventKey:'dm:new',metaMid:'new',textBody:'Obrigada!'},now);
  assert.deepEqual(repo.shipping.map(({issue})=>issue),['shipment_damage']);
  assert.equal(calls().sends,0);
});

test('bloqueios compartilhados e identidade ambígua interrompem Direct e comentários antes da IA', async () => {
  const reasons = ['omnichannel_opt_out', 'omnichannel_human_pause', 'omnichannel_individual_hold',
    'omnichannel_open_case', 'creator_identity_conflict'] as const;
  for (const reason of reasons) {
    const { repo, engine, calls } = harness();
    repo.state = { linked: true, isExistingCreator: false, blockReason: reason };
    const result = await engine.processEvent({ ...event, eventType: 'comment', username: '@Teste',
      commentId: 'synthetic-comment', textBody: 'RITUAL' }, now);
    assert.equal(result.reason, reason);
    assert.deepEqual(calls(), { aiCalls: 0, sends: 0, profileReads: 0 });
  }
});

test('falha do Radar retém envio. Perfil ausente ou inacessível preserva o atendimento', async () => {
  const { repo, meta, engine, calls } = harness();
  repo.unavailable = true;
  assert.equal((await engine.processEvent(event, now)).reason, 'creator_radar_unavailable');
  repo.unavailable = false;
  meta.fetchUserUsername = async () => undefined;
  const faq = {...event,textBody:'Quantos dias para chegar?'};
  assert.equal((await engine.processEvent(faq, now)).action, 'SENT_FAQ_SHIPPING');
  meta.fetchUserUsername = async () => { throw new Error('Meta profile unavailable'); };
  const later = new Date(now.getTime()+1000);
  assert.equal((await engine.processEvent({...faq,metaMid:'second-faq',occurredAt:later},later)).action,'SENT_FAQ_SHIPPING');
  assert.deepEqual(calls(), { aiCalls: 0, sends: 2, profileReads: 0 });
});

test('pausa humana e opt-out do Direct chegam ao contato canônico, e caso aberto cancela follow-up', async () => {
  const { repo, meta, engine, calls } = harness();
  repo.state = { linked: true, isExistingCreator: false };
  await engine.processEvent({ ...event, eventType: 'dm_echo', isEcho: true, textBody: 'Atendimento humano' }, now);
  assert.ok(repo.preferences.some((p) => p.pause && p.pause > now));
  await engine.processEvent({ ...event, metaMid: 'stop', textBody: 'Não quero receber mensagens' }, now);
  assert.ok(repo.preferences.some((p) => p.optOut));

  const igUserId = '3000';
  await repo.upsertConversation({ igUserId, stage: 'LINK_SENT', activeCampaign: 'B2C_LOJA',
    lastInboundAt: now, isBuyer: false, isExistingCreator: false, optOut: false, reentryCampaigns: [],
    metadata: {}, createdAt: now, updatedAt: now });
  await repo.scheduleFollowup({ igUserId, stage: 'CHECKOUT', scheduledFor: now, status: 'PENDING' });
  repo.state.blockReason = 'omnichannel_open_case';
  const result = await new FollowupRunner({ config, repo, meta }).runOnce(now);
  assert.deepEqual(result, { checked: 1, sent: 0, cancelled: 1 });
  assert.equal(calls().sends, 0);
});
