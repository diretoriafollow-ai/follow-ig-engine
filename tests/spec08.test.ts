import assert from 'node:assert/strict';
import test from 'node:test';
import { LABEL_REPLIES,validateOutboundSafety } from '../src/services/product-label.ts';
import { countLearningPatterns } from '../src/services/learning-digest.ts';
import { isSoftDeferral,withinFollowupHours } from '../src/services/strategic-followups.ts';
import { NATAL_BONUS_END } from '../src/config/knowledge-base.ts';

test('barreira de produto e de condição comercial',()=>{
  for(const text of ['tem taurina','não contém cafeína','13g de colágeno','0% corante','cura','tratamento',
    'O HydroGlow — tem água','R$ 269,90. Você ganha um copo de brinde e entra no Team Follow.']) {
    assert.equal(validateOutboundSafety(text),false,text);
  }
  for(const text of Object.values(LABEL_REPLIES)) assert.equal(validateOutboundSafety(text),true);
  assert.equal(validateOutboundSafety('O ritual público custa R$ 269,90 e não inclui o copo com adesivos de brinde.'),true);
});

test('adiamento tem prova explícita e horário direto no fuso BRT',()=>{
  assert.equal(isSoftDeferral('Vou ver depois'),true);
  assert.equal(isSoftDeferral('Vou esperar'),true);
  assert.equal(isSoftDeferral('Vou ver com calma 💕'),true);
  assert.equal(isSoftDeferral('Mais tarde eu vejo'),true);
  assert.equal(isSoftDeferral('Prefiro que não me chame'),false);
  assert.equal(isSoftDeferral('Vou olhar sexta'),false);
  assert.equal(isSoftDeferral('Vou ver depois, não me chama'),false);
  assert.equal(withinFollowupHours(new Date('2026-12-15T06:00:00Z'),new Date('2026-12-14T14:00:00Z')),false);
  assert.equal(withinFollowupHours(new Date('2026-12-15T10:45:00Z'),new Date('2026-12-14T11:23:00Z')),false);
  assert.equal(withinFollowupHours(new Date('2026-12-15T10:45:00Z'),new Date('2026-12-14T11:07:00Z')),true);
  assert.equal(NATAL_BONUS_END.toISOString(),'2026-12-15T03:00:00.000Z');
});

test('digest agrega categorias fixas sem reproduzir texto ou identificadores',()=>{
  const sample=countLearningPatterns(['oi @leitor, meu CPF 123-456-789 e telefone 11999999999',
    '@outra_pessoa pode mandar o link','mensagem que não casa']);
  const output=JSON.stringify(sample);
  assert.doesNotMatch(output,/@|11999999999|123-456-789|mensagem que/);
  assert.deepEqual(sample,[{pattern:'outros',count:2},{pattern:'permissao_para_enviar',count:1}]);
});

const dbUrl=process.env.IG_TEST_DATABASE_URL;
test('PostgreSQL isolado guarda dois toques e entrega somente agregados',{skip:!dbUrl},async()=>{
  const {PostgresRepository}=await import('../src/db/postgres-repository.ts');
  const repo=new PostgresRepository(dbUrl!);
  try {
    await repo.migrate();
    await repo.migrate();
    const at=new Date('2026-12-14T14:00:00Z');
    await repo.upsertConversation({igUserId:'synthetic-secret-id',stage:'WAIT_INTEREST',activeCampaign:'RITUAL28',
      lastInboundAt:at,isBuyer:false,isExistingCreator:false,optOut:false,reentryCampaigns:[],metadata:{},createdAt:at,updatedAt:at});
    for(const slot of [1,2] as const) await repo.scheduleFollowup({igUserId:'synthetic-secret-id',stage:'INVITE',
      status:'PENDING',scheduledFor:new Date(at.getTime()+1000*slot),anchorMid:'private-opaque-mid',inboundAt:at,campaignCode:'RITUAL28',slot});
    const due=await repo.getDueFollowups(new Date(at.getTime()+2500));
    assert.deepEqual(due.map(item=>item.slot),[1,2]);
    await repo.markFollowupStatus('synthetic-secret-id','INVITE','SENT',undefined,1,'private-opaque-mid');
    assert.deepEqual((await repo.getDueFollowups(new Date(at.getTime()+2500))).map(item=>item.slot),[2]);
    assert.doesNotMatch(JSON.stringify(await repo.learningDigest(new Date(at.getTime()-1000),at)),/synthetic-secret-id|private-opaque-mid/);
    const inboundAt=new Date(Date.now()-60_000);
    await repo.recordRawEventIfNew({eventKey:'dm_inbound:missed-direct-mid',metaMid:'missed-direct-mid',
      eventType:'dm_inbound',igAccountId:'official-fixture',igUserId:'synthetic-secret-id',
      textBody:'Pode sim!',isEcho:false,occurredAt:inboundAt,rawPayload:{}});
    await repo.markRawEventStatus('dm_inbound:missed-direct-mid','PROCESSED',{outcomeStatus:'HELD',
      outcomeReason:'ai_handoff:DUVIDA_GERAL',reviewOutcome:'SENT_AI_REPLY',reviewMetaAccepted:true});
    assert.deepEqual(await repo.listP0RecoveryCandidates('official-fixture',new Date(),10),
      [{igUserId:'synthetic-secret-id',latestMid:'missed-direct-mid',reason:'ai_handoff:duvida_geral'}]);
    assert.equal((await repo.getReviewedOutcomes(['dm_inbound:missed-direct-mid']))[0].metaAccepted,true);
    const summary=await repo.getDiagnosticsSummary();
    assert.deepEqual(summary.heldByReason,{'ai_handoff:duvida_geral':1});
    assert.doesNotMatch(JSON.stringify(summary),/synthetic-secret-id|missed-direct-mid/);
    await repo.reserveSendIntent({igUserId:'synthetic-secret-id',idempotencyKey:'p0-pending',channel:'DM',
      stepName:'AI_REPLY',campaignCode:'RITUAL28',decisionSource:'RULE',status:'RESERVED',renderedText:'fixture'});
    assert.ok(await repo.hasP0RecoveryConflict('synthetic-secret-id',inboundAt));
    assert.equal(await repo.hasP0RecoveryConflict('synthetic-secret-id',inboundAt,'p0-pending'),false);
    assert.deepEqual(await repo.listP0RecoveryCandidates('official-fixture',new Date(),10),[]);
    const reviewKey='reviewed-direct:0000000000000000000000000000';
    await repo.recordRawEventIfNew({eventKey:reviewKey,eventType:'dm_inbound',igAccountId:'official-fixture',
      igUserId:'synthetic-secret-id',textBody:'',isEcho:false,occurredAt:new Date(),
      rawPayload:{directReview:{action:'resume',scope:'spec08_p0',latestMid:'missed-direct-mid'}}});
    await repo.markRawEventStatus(reviewKey,'IGNORED',{outcomeStatus:'IGNORED',
      outcomeReason:'p0_intent_unproven',reviewOutcome:'p0_intent_unproven',reviewMetaAccepted:false});
    assert.equal(await repo.canRetryP0DirectReview(reviewKey,'synthetic-secret-id','missed-direct-mid'),true);
    assert.equal(await repo.canRetryP0DirectReview(reviewKey,'other-user','missed-direct-mid'),false);
    assert.equal(await repo.canRetryP0DirectReview(reviewKey,'synthetic-secret-id','other-mid'),false);
    await repo.markRawEventStatus(reviewKey,'PROCESSED',{outcomeStatus:'PROCESSED',reviewOutcome:'SENT_AI_REPLY',reviewMetaAccepted:true});
    assert.equal(await repo.canRetryP0DirectReview(reviewKey,'synthetic-secret-id','missed-direct-mid'),false);
  } finally {await repo.close();}
});
