import { B2C_STORE_URL, sanitizeFirstName } from '../config/knowledge-base.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { ConversationRecord, ScheduledFollowup } from '../types.ts';

const minute = 60_000;
export const followupWindowMs = (23*60+45)*minute;
export const RITUAL_CHECKOUT_URL = 'https://follownutrition.com.br/ritual28/';

// Cadência acelerada dentro da janela de 24h da Meta (até 3 toques curtos por etapa, 2 em adiamento leve)
const delays:Record<ScheduledFollowup['stage'],readonly number[]> = {
  INVITE:[45,240,840],
  OFFER:[40,240,840],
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

  switch(item.stage){
    case 'INVITE':
      if (isB2c) {
        if (slot===1) return `${hello}Ainda tá pensando em testar o HydroGlow? Se quiser, te mando o link do nosso site pra você escolher seu kit 🧡`;
        if (slot===2) return `${hello}Passando rapidinho, no nosso site você consegue ver todos os kits do HydroGlow e tem frete grátis a partir de 2 caixas ✨ Quer que eu te mande o link?`;
        return `${hello}Se ainda quiser experimentar o HydroGlow na sua rotina, deixei o link do nosso site aqui fácil pra você dar uma olhada com calma 🧡\n\n${B2C_STORE_URL}`;
      }
      if (slot===1) return `${hello}Ainda tem interesse nas vagas do #teamFollow de janeiro? Os brindes ainda estão inclusos nessa turma 🧡`;
      if (slot===2) return `${hello}Passando rapidinho, as vagas de janeiro ainda incluem a Garrafa Follow + Adesivos de brinde e reposição grátis depois ✨ Posso te passar a condição especial de creator?`;
      return `${hello}Antes de fechar as vagas dessa semana, ainda quer ver como funciona o Ritual 28 dias com a Garrafa Follow de brinde? 🧡`;

    case 'OFFER':
      if (isDownsell) {
        if (slot===1) return `${hello}O que achou da opção de 2 caixas? Quer que eu te mande o link pra garantir? 🧡`;
        if (slot===2) return `${hello}Ficou alguma dúvida sobre as 2 caixas ou a forma de pagamento? Me conta aqui que te ajudo 🧡`;
        return `${hello}Se ainda fizer sentido começar com as 2 caixas e frete grátis, só me chamar aqui que te envio o link ✨`;
      }
      if (slot===1) return `${hello}Conseguiu ver certinho a condição de creator? Os brindes ainda estão inclusos nas vagas de janeiro, quer que eu te mande o link? 🧡`;
      if (slot===2) {
        return paymentQuestion
          ? `${hello}Se o que ficou em aberto foi o pagamento, dá pra fazer em 2x sem juros ou com desconto no Pix. Quer que eu te mande o link pra garantir sua vaga com os brindes? 🧡`
          : `${hello}Ficou alguma dúvida sobre o Ritual, a reposição grátis ou a forma de pagamento? Me conta aqui que te ajudo 🧡`;
      }
      return `${hello}Se o valor das 4 caixas pesou agora, me avisa que tenho uma opção menor de 2 caixas pra você começar 🧡`;

    case 'CHECKOUT':
      if (isB2c) {
        if (slot===1) return `${helloWarm}Deu certo de escolher seu kit no site? Ficou alguma dúvida? 🧡`;
        if (slot===2) return `${hello}O link do site abriu certinho pra você? Se ficou em dúvida sobre qual kit escolher ou pagamento, me chama aqui 🧡`;
        return `${hello}Lembrando que no site dá pra fazer em até 2x sem juros ou 3% off no Pix, com frete grátis a partir de 2 caixas ✨ Qualquer dúvida tô por aqui!`;
      }
      if (slot===1) {
        return isDownsell
          ? `${helloWarm}Deu certo de fechar as 2 caixas? Ficou alguma dúvida? 🧡`
          : `${helloWarm}Deu certo de fechar? Ficou alguma dúvida? 🧡`;
      }
      if (slot===2) {
        return isDownsell
          ? `${hello}O link abriu certinho pra você? Se travou no frete ou pagamento, me conta aqui 🧡`
          : `${hello}O link abriu certinho pra você? Os brindes ainda estão inclusos nas vagas de janeiro, se travou em alguma etapa me fala aqui 🧡`;
      }
      return isDownsell
        ? `${hello}Lembrando que nas 2 caixas o frete é grátis e dá pra fazer em 2x sem juros ou 3% off no Pix ✨ Tô por aqui se precisar!`
        : `${hello}Lembrando que pelo link você faz em 2x sem juros ou R$226 no Pix com frete grátis e garante a Garrafa Follow + Adesivos de brinde ✨ Qualquer coisa tô por aqui!`;

    case 'DEFERRED_SOFT':
      if (isB2c) {
        return slot===1
          ? `${hello}Conseguiu olhar o HydroGlow com calma? Se quiser o link do site ou tirar qualquer dúvida, me chama aqui 🧡`
          : `${hello}Passando rapidinho só pra ver se ainda quer o link do site pra garantir seu HydroGlow ✨`;
      }
      return slot===1
        ? `${hello}Conseguiu dar uma olhada com calma? Os brindes ainda estão inclusos nas vagas de janeiro, se quiser tirar alguma dúvida tô aqui 🧡`
        : `${hello}Passando rapidinho só pra ver se ainda faz sentido garantir sua vaga no #teamFollow com a Garrafa Follow de brinde ✨`;
  }
}
