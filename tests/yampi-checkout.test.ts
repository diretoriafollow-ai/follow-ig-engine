import assert from 'node:assert/strict';
import test from 'node:test';
import {YampiReadOnlyClient} from '../src/services/yampi-client.ts';

const cfg={alias:'test',token:'test',secretKey:'test'};
const id='123456789';
function mockPaid(page:number,total=348,size=50) {
  const data=Array.from({length:Math.min(size,total-size*(page-1))},(_,i)=>({id:size*(page-1)+i+1,utm_term:'ig_campaign'}));
  return {data,meta:{pagination:{total,per_page:size,current_page:page,total_pages:Math.max(1,Math.ceil(total/size))}}};
}
test('paginação completa inclusive quando o provedor reduz o tamanho da página',async t=>{
  let n=0;
  t.mock.method(globalThis,'fetch',async (input:string)=>{
    const url=new URL(input);
    assert.equal(url.searchParams.get('limit'),'100');
    assert.equal(url.searchParams.get('status_id'),'paid');
    return Response.json(mockPaid(++n));
  });
  const y=new YampiReadOnlyClient(cfg);
  assert.equal(await y.checkRecentPaidByInstagram(id,['348']),true);
  assert.equal(n,7);
  n=0;
  assert.equal(await y.checkRecentPaidByInstagram(id,['500']),false);
  assert.equal(n,7);
  n=0;
  assert.equal(await y.checkRecentPaidByInstagram(id),undefined);
});
test('vínculo preciso por pedido ou termo, sem falso negativo em respostas incompletas',async t=>{
  let mode='term';
  t.mock.method(globalThis,'fetch',async (input:string)=>{
    const p=Number(new URL(input).searchParams.get('page'));
    const j=mockPaid(p,348,100);
    if (mode==='term' && p===4) j.data[47].utm_term='ig_'+id;
    if (p===2) {
      if(mode==='short') j.data.pop();
      if(mode==='duplicate') j.data[0].id=1;
      if(mode==='moved') j.meta.pagination.total++;
      if(mode==='wrong') j.meta.pagination.current_page=1;
      if(mode==='rate') return new Response('',{status:429});
      if(mode==='missing') return Response.json({data:[]});
    }
    return Response.json(j);
  });
  const y=new YampiReadOnlyClient(cfg);
  assert.equal(await y.checkRecentPaidByInstagram(id,[]),true);
  for(mode of ['short','duplicate','moved','wrong','rate','missing']) {
    assert.equal(await y.checkRecentPaidByInstagram(id,[]),undefined,mode);
  }
  mode='valid';
  assert.equal(await y.checkRecentPaidByInstagram(id,[]),false);
});
