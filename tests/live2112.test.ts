import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import { debounceInbound, type QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { FunnelEngine } from '../src/services/funnel-engine.ts';
import { Live21Runner } from '../src/services/live2112-runner.ts';
import { LIVE21_ALERT, LIVE21_END, LIVE21_POSTS, giftQuestion, liveRequest, liveNegative,
  nativeReminderWindow } from '../src/services/live2112.ts';
import type { NativeDirectMessage, MetaClient, ReviewedRitualComment } from '../src/services/meta-client.ts';
import type { NormalizedEvent } from '../src/types.ts';

const sunday=new Date('2026-12-20T14:00:00Z');
const id='lead';
const account='follow';
const comment:ReviewedRitualComment={id:'222222',fromId:id,mediaId:LIVE21_POSTS[1],text:'LIVE 🧡',timestamp:'2026-12-19T18:10:00Z'};
function dm(textBody:string,occurredAt=sunday):NormalizedEvent {
  return {eventKey:textBody+occurredAt.toISOString(),eventType:'dm_inbound',igAccountId:account,
    igUserId:id,metaMid:'lead-'+textBody+occurredAt.toISOString(),textBody,occurredAt,signedMetaWebhook:true,isEcho:false,rawPayload:{}};
}
function fixture() {
  let now=sunday;
  let native:ReviewedRitualComment|undefined=comment;
  const repo=new InMemoryRepository(true);
  const sent:{text:string,channel:string}[]=[];
  const history:NativeDirectMessage[]=[];
  const send=(channel:string,text:string)=>{sent.push({channel,text});return {ok:true,messageId:'r'+sent.length};};
  const meta:MetaClient={
    fetchReviewedRitualComment:async()=>native,
    fetchDirectHistory:async()=>history,
    fetchMediaComments:async(media)=>media===comment.mediaId?[comment]:[],
    sendPrivateReplyToComment:async(_,text)=>send('private',text),
    sendPublicCommentReply:async(_,text)=>send('public',text),
    sendDirectMessage:async(_,text)=>send('direct',text),
  };
  const engine=new FunnelEngine({config:loadConfig({ENGINE_MODE:'LIVE',IG_USER_ID:account}),meta,repo,
    ai:{decide:async()=>{throw Error('unexpected AI')}},clock:()=>now});
  const events:NormalizedEvent[]=[];
  const queue={enqueueEvent:async(e:NormalizedEvent)=>{events.push(e);return {queue:'P3_COMMENTS',jobId:'1'};},
    withConversationLock:async<T>(_:string,fn:()=>Promise<T>)=>fn()} as QueueDispatcher;
  const entry={igUserId:id,inviteMid:'r1',invitedAt:sunday,commentId:comment.id};
  const runner=new Live21Runner({repo,account,meta,queue,pending:async()=>[entry],send:e=>engine.sendLive21Reminder(e)});
  return {repo,engine,runner,events,entry,sent,history,meta,setNow:(date:Date)=>{now=date;},
    setNative:(v?:ReviewedRitualComment)=>{native=v;}};
}
test('aceite rápido não herda o marcador de debounce de Oii',()=>{
  assert.ok(debounceInbound(dm('Oii'),'P1_HOT_DM',2000));
  for (const text of ['Sim','Pode sim','LIVE','Me avisa da live','Quero o link','Ok']) {
    assert.equal(debounceInbound(dm(text),'P1_HOT_DM',2000),false,text);
  }
});
test('intenção inequívoca, dúvida e retirada do pedido são distintas',()=>{
  for(const text of ['LiVe 🧡','live!!!','EU QUERO LIVE','me lembra da live','quero o lembrete da live']) assert.ok(liveRequest(text),text);
  for(const text of ['perdi a live','não quero live','vai ter gravação da live?','ao vivo','live com problemas']) assert.ok(!liveRequest(text));
  for(const text of ['não','não quero','não me avise','pare','cancelar','sair da lista']) assert.ok(liveNegative(text),text);
  assert.ok(!giftQuestion('Meu pedido veio sem o copo'));
  assert.ok(!giftQuestion('Não quero brinde'));
});
test('resgate dos dois posts relê na Meta, não duplica pelo webhook e não cria um Ritual',async()=>{
  const h=fixture();
  await h.runner.scan(sunday);await h.runner.scan(sunday);
  assert.equal(h.events.length,1);
  const ev=h.events[0];
  assert.equal((await h.engine.processEvent(ev,sunday)).action,'SENT_LIVE2112_INVITE');
  await h.engine.processEvent({...ev,eventKey:'comment:'+ev.commentId,signedMetaWebhook:true},sunday);
  assert.equal(h.sent.length,1);
  assert.equal(h.sent[0].channel,'private');
  assert.match(h.sent[0].text,/21\/12.*20h de Brasília/);
  assert.match(h.sent[0].text,/20h/);
  assert.doesNotMatch(h.sent[0].text,/220|229|20h30|12\/12|vidro|garrafa/i);
  assert.equal((await h.repo.getConversation(id))?.stage,'NEW');
  assert.equal((await h.repo.getDueFollowups(new Date(LIVE21_END),20)).length,0);
});
test('comentário oculto, editado, de outra mídia ou sem prova fica retido',async()=>{
  for(const variant of [undefined,{...comment,text:'não quero'},{...comment,mediaId:'x'},{...comment,fromId:'outro'}]){
    const h=fixture();await h.runner.scan(sunday);h.setNative(variant);
    assert.equal((await h.engine.processEvent(h.events[0],sunday)).status,'HELD');
    assert.equal(h.sent.length,0);
  }
  const h=fixture();
  assert.equal((await h.engine.processEvent({...dm('LIVE'),signedMetaWebhook:false},sunday)).status,'HELD');
});
test('janela do Direct não nasce do comentário. Lembrete exige recibo e uma DM dentro das 24 h',async()=>{
  const h=fixture();
  await h.runner.scan(sunday);await h.engine.processEvent(h.events[0],sunday);
  const at=new Date(LIVE21_ALERT);h.setNow(at);
  assert.equal((await h.engine.sendLive21Reminder({...h.entry,inviteMid:'wrong'})).reason,'missing_receipt');
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'closed');
  h.history.unshift({id:'i',fromId:id,text:'LIVE',createdAt:new Date(LIVE21_ALERT-86_400_000)});
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'closed');
  h.history[0].createdAt=new Date(LIVE21_ALERT-300_000);
  await h.runner.tick(new Date(LIVE21_ALERT-1));
  assert.equal(h.sent.length,1);
  await h.runner.tick(at);
  assert.equal(h.sent.length,2);
  assert.equal(h.sent[1].channel,'direct');
  assert.match(h.sent[1].text,/20h de Brasília.*\nhttps:\/\/www.instagram.com\/follownutrition.br\//);
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'already_attempted');
  h.setNow(new Date(LIVE21_END));
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'outside_window');
});
test('recusa, compra, pausa e histórico alterado bloqueiam o lembrete',async()=>{
  const h=fixture();
  await h.engine.processEvent(dm('LIVE'),sunday);
  const at=new Date(LIVE21_ALERT);h.setNow(at);
  const latest={id:'new',fromId:id,text:'não precisa me lembrar',createdAt:new Date(+at-10_000)};
  assert.equal(nativeReminderWindow(h.entry,[latest],account,at),'declined');
  h.history.push({...latest,text:'já comprei'});
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'sensitive');
  h.history[0].text='Sim';
  const conv=(await h.repo.getConversation(id))!;
  await h.repo.upsertConversation({...conv,humanPausedUntil:new Date(+at+1000)});
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'protected');
  await h.repo.upsertConversation(conv);
  h.meta.fetchDirectHistory=async(_,limit)=>limit===1?[{...latest,id:'changed'}]:h.history;
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'history_changed');
  assert.equal(h.sent.length,1);
});
test('copo com intenção comercial tem oferta de reserva em 20/12, sem revelar o novo brinde',async()=>{
  const h=fixture();
  await h.engine.processEvent(dm('Ainda vem o copo de brinde?'),sunday);
  assert.match(h.sent[0].text,/vidro.*Adesivos.*Ritual de 28 dias.*reservar/);
  assert.match(h.sent[0].text,/21\/12/);
  assert.doesNotMatch(h.sent[0].text,/garrafa|copo grátis|já reservei|220/i);
  const later=new Date('2026-12-21T03:00:00Z');h.setNow(later);
  await h.engine.processEvent(dm('E o brinde?',later),later);
  assert.doesNotMatch(h.sent[1].text,/reservar|21\/12/);
  const s=fixture();
  await s.engine.processEvent(dm('Tem brinde nas duas caixas?'),sunday);
  assert.doesNotMatch(s.sent[0].text,/reservar/);
  assert.match(s.sent[0].text,/não inclui brinde/);
});
test('caso de suporte nunca vira convite e FAQ traz um único gancho',async()=>{
  const h=fixture();
  await h.engine.processEvent(dm('Meu pedido veio sem o copo'),sunday);
  assert.equal(h.sent.length,0);
  const s=fixture();
  await s.engine.processEvent(dm('Qual o prazo de entrega?'),sunday);
  assert.match(s.sent[0].text,/CEP.*\n\n.*21\/12/);
  const after=new Date(+sunday+120_000);
  await s.engine.processEvent(dm('Posso parcelar?',after),after);
  assert.doesNotMatch(s.sent[1].text,/21\/12/);
});
test('LIVE não avança uma venda e o aceite após a pergunta do brinde usa o checkout da oferta correta',async()=>{
  const h=fixture();
  const run=async(text:string,i:number)=>{
    const at=new Date(+sunday+i*10_000);h.setNow(at);
    return h.engine.processEvent(dm(text,at),at);
  };
  assert.equal((await run('ritual',0)).action,'SENT_INVITE');
  assert.equal((await run('Sim',1)).action,'SENT_OFFER');
  assert.equal((await run('Ainda tem copo?',2)).action,'SENT_FAQ_GIFT_2112');
  assert.equal((await run('Sim',3)).action,'SENT_LINK');
  assert.equal((await run('LIVE',4)).action,'SENT_LIVE2112_INVITE');
  assert.equal((await h.repo.getConversation(id))?.stage,'LINK_SENT');
});

test('o pedido de uma creator permite só o aviso da live, preservando o atendimento manual e o SAC',async()=>{
  const h=fixture();
  await h.repo.upsertConversation({igUserId:id,isExistingCreator:true,isBuyer:false,optOut:false,stage:'NEW',
    activeCampaign:'RITUAL28',reentryCampaigns:[],metadata:{},createdAt:sunday,updatedAt:sunday});
  await h.runner.scan(sunday);
  assert.equal((await h.engine.processEvent(h.events[0],sunday)).action,'SENT_LIVE2112_INVITE');
  assert.equal(h.sent.length,1);
  assert.equal(h.sent[0].channel,'private');
  assert.doesNotMatch(h.sent[0].text,/comprar|cupom|R\$|oferta/);
  assert.equal((await h.engine.processEvent(dm('Ritual'),sunday)).reason,'existing_creator_manual_only');
  const s=fixture();
  await s.repo.upsertConversation({...h.repo.conversations.get(id)!,holdReason:'complaint',stage:'HUMAN_PAUSED'});
  await s.runner.scan(sunday);
  assert.equal((await s.engine.processEvent(s.events[0],sunday)).status,'HELD');
  assert.equal(s.sent.length,0);
});
test('leitura de Liveeeee mantém moderação e restringe o aceite à resposta privada dos dois posts',async t=>{
  const {MetaGraphClient}=await import('../src/services/meta-client.ts');
  const meta=new MetaGraphClient({accessToken:'test',igUserId:account,graphVersion:'test'});
  const row={id:'1111111',text:'Liveeeee 🧡',timestamp:sunday.toISOString(),hidden:true,from:{id:'2222222',username:'test'},
    media:{id:LIVE21_POSTS[0],username:'follownutrition.br',media_product_type:'FEED',caption:'Comenta LIVE'}};
  t.mock.method(globalThis,'fetch',async()=>Response.json(row));
  assert.equal(await meta.fetchReviewedRitualComment(row.id),undefined);
  assert.equal((await meta.fetchReviewedRitualComment(row.id,'live21-private'))?.text,row.text);
  row.media.id='11111111';
  assert.equal(await meta.fetchReviewedRitualComment(row.id,'live21-private'),undefined);
  row.media.id=LIVE21_POSTS[1];
  row.text='não quero live';
  assert.equal(await meta.fetchReviewedRitualComment(row.id,'live21-private'),undefined);
});

test('revisa objeção de copo sem cadastrar lembrete e não aborda quem já comprou ou teve resposta',async()=>{
  assert.equal(giftQuestion('Ainda bem que garanti o meu! Ansiosa pra saber qual vai ser o próximo brinde'),false);
  const row={...comment,text:'Eu queria o copo 🥲'};
  for (const turn of ['ok','changed','bought','after','held']){
    const h=fixture();
    h.setNative(turn==='changed'?{...row,text:'mudou'}:row);
    h.meta.fetchMediaComments=async(media)=>media===row.mediaId?[row]:[];
    if (turn==='bought'||turn==='after') h.history.push({fromId:turn==='bought'?id:account,
      text:turn==='bought'?'Já comprei':'Retorno',id:'m',createdAt:new Date(Date.parse(row.timestamp)+(turn==='after'?10000:-10000))});
    if (turn==='held') await h.repo.upsertConversation({igUserId:id,isExistingCreator:false,isBuyer:false,
      optOut:false,stage:'HUMAN_PAUSED',holdReason:'ai_handoff:ai_error',
      activeCampaign:'RITUAL28',reentryCampaigns:[],metadata:{},createdAt:sunday,updatedAt:sunday});
    await h.runner.scan(sunday);
    assert.equal(h.events.length,1);
    const result=await h.engine.processEvent(h.events[0],sunday);
    if (turn==='ok'){
      assert.equal(result.action,'SENT_FAQ_GIFT_2112',result.reason);
      assert.match(h.sent[0].text,/copo de vidro.*reservar.*\n\n.*21\/12/i);
      assert.equal(h.sent[0].channel,'private');
      assert.equal(await h.repo.getSendReceipt(id+':LIVE2112:LIVE2112_INVITE:once'),undefined);
      await h.runner.scan(sunday);
      assert.equal(h.events.length,1);
    } else assert.equal(h.sent.length,0,turn);
  }
});

test('comentário LIVE em qualquer post recente do feed (mesmo fora dos 2 IDs antigos e sem CTA na legenda) envia convite e é varrido pelo scanner', async () => {
  const h = fixture();
  const monday = new Date('2026-12-21T13:30:00Z');
  h.setNow(monday);
  const newPostId = '18999999999999999';
  const newComment: ReviewedRitualComment = {
    id: '999888',
    fromId: id,
    mediaId: newPostId,
    text: 'LIVE',
    timestamp: '2026-12-21T13:20:00Z',
    liveCta: false,
  };
  h.setNative(newComment);
  h.meta.fetchRecentOwnMedia = async () => [{ id: newPostId, caption: 'Hoje tem novidade às 20h!', timestamp: '2026-12-21T12:00:00Z' }];
  h.meta.fetchMediaComments = async (media) => media === newPostId ? [newComment] : [];

  await h.runner.scan(monday);
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].mediaId, newPostId);
  const out = await h.engine.processEvent(h.events[0], monday);
  assert.equal(out.action, 'SENT_LIVE2112_INVITE');
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].channel, 'private');
  assert.match(h.sent[0].text, /20h/);
});

test('horário de Brasília, preserva canal privado se a janela da conversa fechou',async()=>{
  assert.equal(new Date(LIVE21_ALERT).toISOString(),'2026-12-21T23:00:00.000Z');
  assert.equal(new Date(LIVE21_END).toISOString(),'2026-12-21T23:10:00.000Z');
  const h=fixture();h.setNative({...comment,publicVisible:true});
  await h.runner.scan(sunday);await h.engine.processEvent(h.events[0],sunday);
  const early=new Date('2026-12-21T22:50:00Z');h.setNow(early);await h.runner.tick(early);
  assert.equal(h.sent.length,1);
  const at=new Date(LIVE21_ALERT); h.setNow(at);await h.runner.tick(at);
  assert.equal(h.sent.length,1);
  assert.equal((await h.engine.sendLive21Reminder(h.entry)).reason,'closed');
  assert.equal(h.sent.length,1);
});
test('não exibe comentário oculto, alterado ou de outra conta nem contorna uma recusa',async()=>{
  for (const change of [{publicVisible:false},{text:'onde?'},{fromId:'other'},{id:'another'}]) {
    const h=fixture();await h.runner.scan(sunday);await h.engine.processEvent(h.events[0],sunday);
    h.setNow(new Date(LIVE21_ALERT));h.setNative({...comment,publicVisible:true,...change});
    await h.engine.sendLive21Reminder(h.entry);assert.equal(h.sent.length,1);
  }
  const h=fixture();await h.runner.scan(sunday);await h.engine.processEvent(h.events[0],sunday);
  h.setNative({...comment,publicVisible:true});h.setNow(new Date(LIVE21_ALERT));
  h.history.push({id:'cancel',fromId:id,text:'Não quero',createdAt:new Date(+sunday+10_000)});
  await h.engine.sendLive21Reminder(h.entry);assert.equal(h.sent.length,1);
});
test('pedido novo durante a abertura recebe somente uma resposta',async()=>{
  const h=fixture();const at=new Date(LIVE21_ALERT);h.setNow(at);
  await h.engine.processEvent(dm('LIVE',at),at);await h.engine.processEvent(dm('live',at),at);
  assert.equal(h.sent.length,1);assert.equal(h.sent[0].channel,'direct');
});

test('guarda a primeira resposta privada para a hora certa, inclusive após reiniciar',async()=>{
  const at=new Date(LIVE21_ALERT),before=new Date(+at-120000);
  const h=fixture();h.setNow(before);
  const c={...comment,timestamp:new Date(+before-120000).toISOString()};
  h.setNative(c);h.meta.fetchMediaComments=async(id)=>id===c.mediaId?[c]:[];
  await h.runner.scan(before);
  assert.equal((await h.engine.processEvent(h.events[0],before)).action,'LIVE2112_DEFERRED_PRIVATE');
  const entry={igUserId:id,commentId:c.id,deferred:true,inviteMid:'',invitedAt:new Date(c.timestamp)};
  const saved=await h.repo.getConversation(id);
  assert.deepEqual(saved?.metadata.live21Deferred,{commentId:c.id,at:c.timestamp,mediaId:c.mediaId});
  assert.equal((await h.engine.sendLive21Reminder(entry)).reason,'outside_window');
  assert.equal(h.sent.length,0);
  h.setNow(at);
  h.setNative({...c,text:'não quero'});assert.equal((await h.engine.sendLive21Reminder(entry)).reason,'comment_unverified');
  h.setNative(c);assert.equal((await h.engine.sendLive21Reminder(entry)).action,'SENT_LIVE2112_REMINDER');
  assert.equal(h.sent[0].channel,'private');
  assert.equal((await h.engine.sendLive21Reminder(entry)).reason,'already_attempted');
  assert.equal(h.sent.length,1);
});
