import { OFFICIAL_COPIES, sanitizeFirstName } from '../config/knowledge-base.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { ConversationRecord, ScheduledFollowup } from '../types.ts';

const minute = 60_000;
export const followupWindowMs = (23*60+45)*minute;
export const RITUAL_CHECKOUT_URL = 'https://follownutrition.com.br/ritual28/';

// Cadência acelerada dentro da janela de 24h da Meta (até 3 toques por etapa, 2 em adiamento leve)
const delays:Record<ScheduledFollowup['stage'],readonly number[]> = {
  INVITE:[60,300,960],
  OFFER:[45,240,840],
  CHECKOUT:[30,180,720],
  DEFERRED_SOFT:[240,840],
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
  const schedule = read ? [15] : delays[stage];
  return Promise.all(schedule.map((delay,index) => repo.scheduleFollowup({
    igUserId:conv.igUserId,stage,slot:(index+1) as 1 | 2 | 3,anchorMid,inboundAt,campaignCode,
    scheduledFor:new Date(at.getTime()+delay*minute),status:'PENDING',
  })));
}

export function followupCopy(item:ScheduledFollowup,conv:ConversationRecord,paymentQuestion=false) {
  const name=sanitizeFirstName(typeof conv.metadata.firstName==='string' ? conv.metadata.firstName : undefined);
  const hello=name ? `Oi, ${name}! ` : '';
  const helloWarm=name ? `Oii, ${name}! ` : 'Oii! ';
  const slot=item.slot ?? 1;
  const isB2c=item.campaignCode==='B2C_LOJA';
  const isDownsell=conv.stage==='DOWNSELL_OFFERED' || conv.stage==='DOWNSELL_LINK_SENT';
  const b2cKit=typeof conv.metadata.b2cKit==='string' ? conv.metadata.b2cKit : undefined;

  switch(item.stage){
    case 'INVITE':
      if (isB2c) {
        if (slot===1) return `${hello}Qual quantidade faz mais sentido pra você hoje: 4 caixas ou 8 caixas? Me diz que já te envio o link certinho 🧡`;
        if (slot===2) return 'Tanto nas 4 caixas (R$241,71 no Pix) quanto nas 8 caixas (R$489,92), a Garrafa Follow + Adesivos vão de brinde com frete grátis ✨ Qual deles você prefere?';
        return `${hello}Passando rapidinho antes de encerrar por aqui: quer o link direto das 4 caixas com Garrafa de brinde ou prefere outra quantidade? 🧡`;
      }
      if (slot===1) return `${hello}Posso te contar como funciona o Ritual de 28 dias e o que vem no kit? 🧡`;
      if (slot===2) return 'No primeiro Ritual do #teamFollow vêm 4 caixas de HydroGlow, a nova Garrafa Follow e Adesivos Follow de brinde, com frete grátis. Quer que eu te passe a condição especial de entrada?';
      return `${hello}Ainda consigo liberar sua condição especial de criadora no #teamFollow com a Garrafa Follow de brinde ✨ Quer dar uma olhada nos valores?`;

    case 'OFFER':
      if (isDownsell) {
        if (slot===1) return `${hello}Quer que eu te envie o link da opção de 2 caixas por R$119? 🧡`;
        if (slot===2) return 'Deixo a opção de 2 caixas por aqui pra você olhar com calma. Se ficou em dúvida sobre o kit ou sobre a forma de pagar (2x sem juros ou 3% off no Pix), me conta que eu te ajudo 🧡';
        return `${hello}Se ainda fizer sentido começar com as 2 caixas e frete grátis, me chama aqui que eu te envio o link certinho ✨`;
      }
      if (slot===1) return `${hello}${OFFICIAL_COPIES.offerLinkPrompt}`;
      if (slot===2) {
        return paymentQuestion
          ? `Se o que ficou em aberto foi o pagamento, dá pra dividir em 2x sem juros ou pagar no Pix com 3% de desconto (R$226). Se quiser seguir, o link já está com a condição aplicada:\n\n${RITUAL_CHECKOUT_URL}`
          : `Deixo o Ritual por aqui pra você olhar com calma. Se ficou em dúvida sobre o kit ou sobre a forma de pagar, me conta que eu te ajudo.\n\n${RITUAL_CHECKOUT_URL}`;
      }
      return `${hello}Conseguiu dar uma olhada no Ritual? Se o valor das 4 caixas pesou agora, me avisa que tenho uma opção menor de 2 caixas pra você começar 🧡`;

    case 'CHECKOUT':
      if (isB2c) {
        if (slot===1) return OFFICIAL_COPIES.followupB2cCheckout;
        if (slot===2) return 'Passando só pra saber se você conseguiu seguir pelo link. Se quiser trocar a quantidade de caixas ou travou em alguma etapa, me conta que eu te ajudo 🧡';
        return b2cKit==='1' || b2cKit==='2'
          ? `${hello}Deixei seu link aqui em cima. Se ficou alguma dúvida sobre o kit ou o pagamento, me chama por aqui 🧡`
          : `${hello}Deixei seu link aqui em cima já com a Garrafa Follow + Adesivos de brinde. Se ficou alguma dúvida pra finalizar, me conta que eu te ajudo 🧡`;
      }
      if (slot===1) {
        return isDownsell
          ? `${helloWarm}Deu certo de fechar as 2 caixas? Ficou alguma dúvida? O link abriu certinho pra você? Lembrando que tem frete grátis e dá pra fazer em 2x sem juros ou 3% off no Pix 🧡`
          : `${helloWarm}Deu certo de fechar? Ficou alguma dúvida? O link abriu certinho pra você? Se o frete ou o pagamento ficaram confusos, posso te ajudar por aqui 🧡`;
      }
      if (slot===2) return 'Passando só pra saber se você conseguiu seguir pelo link. Se travou em alguma etapa, me conta onde que eu te ajudo.';
      return isDownsell
        ? `${hello}Lembrando que nas 2 caixas você tem frete grátis e pode fazer em até 2x sem juros ou 3% off no Pix 🧡 Se precisar de ajuda pra concluir, estou por aqui!`
        : `${hello}Lembrando que pelo link você garante até 2x sem juros ou R$226 no Pix com frete grátis e Garrafa Follow de brinde (lote limitado) 🧡 Se precisar de ajuda pra concluir, estou por aqui!`;

    case 'DEFERRED_SOFT':
      if (isB2c) {
        return slot===1
          ? `${hello}Você tinha preferido olhar com calma. Qual quantidade de caixas faz mais sentido pra você? 🧡`
          : `${hello}Passando rapidinho só pra ver se você quer que eu te envie o link certinho do seu HydroGlow ✨`;
      }
      return slot===1
        ? `${hello}Você tinha preferido olhar com calma. Quer que eu tire alguma dúvida sobre o Ritual antes de você decidir?`
        : `${hello}Se ainda fizer sentido entrar no #teamFollow com a condição de criadora e a Garrafa Follow de brinde, me chama aqui que eu te envio tudo certinho ✨`;
  }
}
