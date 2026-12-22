import { OFFICIAL_COPIES, sanitizeFirstName } from '../config/knowledge-base.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { ConversationRecord, ScheduledFollowup } from '../types.ts';

const minute = 60_000;
export const followupWindowMs = (23*60+45)*minute;
const delays:Record<ScheduledFollowup['stage'],readonly number[]> = {
  INVITE:[180,1080],OFFER:[120,1080],CHECKOUT:[45,960],DEFERRED_SOFT:[960],
};
const brt = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function withinFollowupHours(now:Date,inbound:Date) {
  const hhmm=brt.format(now);
  if (hhmm>='08:00' && hhmm<'22:30') return true;
  const cutoff = new Date(inbound.getTime()+followupWindowMs);
  return hhmm>='07:30' && hhmm<'08:00' && cutoff>now && cutoff.getTime()-now.getTime()<=30*minute && brt.format(cutoff)<'08:00';
}

export function isSoftDeferral(text:string) {
  const plain = text.normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  return /^(?:vou (?:ver|olhar|pensar|esperar)(?: com calma| depois| mais tarde)?|vou deixar (?:para|pra) depois|(?:eu )?(?:vejo|olho) depois|(?:depois|mais tarde) (?:eu )?(?:olho|vejo))[.!\s\p{Extended_Pictographic}\u200D]*$/u.test(plain);
}

export function scheduleStrategic(repo:EngineRepository,conv:ConversationRecord,stage:ScheduledFollowup['stage'],
  anchorMid:string|undefined,at:Date,campaignCode=conv.activeCampaign,read=false) {
  if (!anchorMid || !conv.lastInboundAt) return Promise.resolve([]);
  const inboundAt = conv.lastInboundAt;
  const schedule = read ? [20] : stage === 'CHECKOUT' && campaignCode === 'B2C_LOJA' ? [45] : delays[stage];
  return Promise.all(schedule.map((delay,index) => repo.scheduleFollowup({
    igUserId:conv.igUserId,stage,slot:index===0?1:2,anchorMid,inboundAt,campaignCode,
    scheduledFor:new Date(at.getTime()+delay*minute),status:'PENDING',
  })));
}

export function followupCopy(item:ScheduledFollowup,conv:ConversationRecord,paymentQuestion=false) {
  const name=sanitizeFirstName(typeof conv.metadata.firstName==='string' ? conv.metadata.firstName : undefined);
  const hello=name ? `Oi, ${name}! ` : '';
  const second=item.slot===2;
  switch(item.stage){
    case 'INVITE': return second ? (item.campaignCode==='B2C_LOJA'
      ? 'Se quiser conhecer o HydroGlow, posso te mostrar os tamanhos de kit e te ajudar a escolher por onde começar.'
      : 'No primeiro Ritual do #teamFollow vêm 4 caixas de HydroGlow, a nova Garrafa Follow 600 ml e Adesivos Follow de brinde, com frete grátis. Quer que eu te passe a condição especial de entrada?')
      : hello+'Posso te contar como funciona o Ritual de 28 dias e o que vem no kit? 🧡';
    case 'OFFER': return second ? (paymentQuestion
      ? 'Se o que ficou em aberto foi o pagamento, dá pra dividir em 2x sem juros ou pagar no Pix com 3% de desconto. Quer que eu te confirme o valor da sua opção?'
      : 'Deixo o Ritual por aqui pra você olhar com calma. Se ficou em dúvida sobre o kit ou sobre a forma de pagar, me conta que eu te ajudo.')
      : hello+OFFICIAL_COPIES.offerLinkPrompt;
    case 'CHECKOUT':
      if (item.campaignCode === 'B2C_LOJA') return OFFICIAL_COPIES.followupB2cCheckout;
      return second
        ? 'Passando só pra saber se você conseguiu seguir pelo link. Se travou em alguma etapa, me conta onde que eu te ajudo.'
        : hello+'O link abriu certinho pra você? Se o frete ou o pagamento ficaram confusos, posso te ajudar por aqui.';
    case 'DEFERRED_SOFT': return item.campaignCode === 'B2C_LOJA'
      ? hello+'Você tinha preferido olhar com calma. Ficou alguma dúvida sobre o kit da loja?'
      : hello+'Você tinha preferido olhar com calma. Quer que eu tire alguma dúvida sobre o Ritual antes de você decidir?';
  }
}
