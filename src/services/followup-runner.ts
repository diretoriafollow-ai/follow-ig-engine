import { NATAL_BONUS_END } from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { ConversationRecord, ScheduledFollowup } from '../types.ts';
import type { MetaClient } from './meta-client.ts';
import { checkCreatorRadar } from './creator-radar.ts';
import { followupCopy,followupWindowMs,withinFollowupHours } from './strategic-followups.ts';
import { validateOutboundSafety } from './product-label.ts';

const stages:Record<ScheduledFollowup['stage'],readonly ConversationRecord['stage'][]> = {
  INVITE:['WAIT_INTEREST'],OFFER:['OFFER_SENT'],CHECKOUT:['LINK_SENT','DOWNSELL_LINK_SENT'],
  DEFERRED_SOFT:['WAIT_INTEREST','OFFER_SENT','LINK_SENT','DOWNSELL_OFFERED','DOWNSELL_LINK_SENT'],
};

type BuyerCheck=(id:string,since:Date,latestMid:string)=>Promise<boolean|'unlinked'|undefined>;
export class FollowupRunner {
  private config:AppConfig;
  private repo:EngineRepository;
  private meta:MetaClient;
  private withLock:<T>(id:string,fn:()=>Promise<T>)=>Promise<T>;
  private refreshBuyer?:BuyerCheck;
  private running=false;

  constructor(deps:{config:AppConfig;repo:EngineRepository;meta:MetaClient;
    withLock?:<T>(id:string,fn:()=>Promise<T>)=>Promise<T>;refreshBuyer?:BuyerCheck}) {
    this.config=deps.config;
    this.repo=deps.repo;
    this.meta=deps.meta;
    this.withLock=deps.withLock ?? (async (_id,fn)=>fn());
    this.refreshBuyer=deps.refreshBuyer;
  }

  async runOnce(now=new Date()) {
    const counts={checked:0,sent:0,cancelled:0};
    if(this.running || this.config.engineMode==='SHADOW') return counts;
    this.running=true;
    try {
      const due=await this.repo.getDueFollowups(now,20);
      counts.checked=due.length;
      for(const item of due) await this.withLock(item.igUserId,async()=>{
        const mark = (status:'SENT'|'HELD'|'CANCELLED',reason?:string) =>
          this.repo.markFollowupStatus(item.igUserId,item.stage,status,reason,item.slot,item.anchorMid);
        const cancel=async(reason:string)=>{counts.cancelled++;await mark('CANCELLED',reason);};
        const conv=await this.repo.getConversation(item.igUserId);
        if(!conv) return cancel('conv_missing');
        if(conv.optOut || conv.stage==='STOPPED') return cancel('opt_out');
        if(conv.isBuyer || await this.repo.isConfirmedBuyer(item.igUserId) || await this.repo.live1212SharedPurchase?.(item.igUserId)) {
          conv.isBuyer=true;
          conv.stage='BOUGHT';
          conv.holdReason='buyer_confirmed';
          await this.repo.upsertConversation(conv);
          await this.repo.cancelPendingFollowups(item.igUserId,'buyer_confirmed');
          counts.cancelled++;
          return;
        }
        if(conv.isExistingCreator) return cancel('existing_creator');
        if(conv.holdReason) return cancel('held:'+conv.holdReason);
        if(conv.stage==='HUMAN_PAUSED' || (conv.humanPausedUntil && conv.humanPausedUntil>now)) return cancel('human_pause');
        if(!item.anchorMid || !item.inboundAt || !conv.lastInboundAt || item.inboundAt.getTime()!==conv.lastInboundAt.getTime() ||
           !stages[item.stage].includes(conv.stage) || item.campaignCode!==conv.activeCampaign) return cancel('anchor_missing_or_changed');
        if(item.stage==='CHECKOUT' && item.campaignCode==='B2C_LOJA' && item.slot===2) return cancel('b2c_store_followup_limit');
        const age=now.getTime()-item.inboundAt.getTime();
        if(age<0 || age>=followupWindowMs) return cancel('window_24h_expired');
        if(!withinFollowupHours(now,item.inboundAt)) return;
        if(conv.activeCampaign==='NATAL2026' && now>=NATAL_BONUS_END) return cancel('natal_expired');
        const ledger=(await this.repo.getRecentLedger(item.igUserId,40)).filter(m=>m.direction!=='OUTBOUND_PUBLIC_REPLY');
        const anchor=ledger.find(m=>m.metaMid===item.anchorMid);
        if(!anchor || (item.stage==='DEFERRED_SOFT' ? anchor.direction!=='INBOUND'
          : anchor.direction!=='OUTBOUND_BOT' || anchor.campaignCode!==item.campaignCode)) return cancel('unproven_anchor');
        const recent=ledger.filter(m=>m.metaMid && m.direction==='OUTBOUND_BOT' && m.occurredAt.getTime()>now.getTime()-24*60*60_000 &&
          m.stepName?.startsWith('FOLLOWUP_'));
        const stepName=`FOLLOWUP_${item.stage}`;
        const usage=await this.repo.getFollowupUsage?.(conv.igUserId,new Date(now.getTime()-24*60*60_000),stepName)
          ?? {total:recent.length,stage:recent.filter(m=>m.stepName===stepName).length};
        if(usage.total>=3 || usage.stage>=(item.stage==='DEFERRED_SOFT'?1:2)) return cancel('followup_limit');
        if(ledger.slice(ledger.indexOf(anchor)+1).some(m=>m.direction!=='OUTBOUND_BOT' ||
          (!m.stepName?.startsWith('FOLLOWUP_') && m.stepName!=='POST_LINK_NOTE' &&
           !(item.stage==='DEFERRED_SOFT' && m.stepName==='DEFERRED_ACK')))) return cancel('anchor_superseded');
        if(anchor.occurredAt<item.inboundAt || recent.some(m=>now.getTime()-m.occurredAt.getTime()<2*60*60_000)) return;
        const radar=await checkCreatorRadar(this.repo,this.meta,conv,now,{recheck:true});
        if(radar==='creator_radar_unavailable' || radar==='creator_profile_unavailable') return;
        if(radar || conv.isExistingCreator) return cancel(radar ?? 'existing_creator');
        const inquiry = ledger.find(m=>m.direction==='INBOUND' && m.occurredAt.getTime()===item.inboundAt?.getTime());
        const askedAboutPayment = item.stage==='OFFER' && item.slot===2 && inquiry &&
          /\b(?:pix|parcelamento|parcelar|parcela|quantas vezes|cart[aã]o|sem juros)\b/i.test(inquiry.bodyText);
        const offer = askedAboutPayment ? await this.repo.getOffer(item.campaignCode==='NATAL2026'?'NATAL229':'STANDARD229') : undefined;
        const paymentQuestion = Boolean(offer?.active && offer.lastYampiOk && offer.validUntilUtc>=now);
        const text=followupCopy(item,conv,paymentQuestion);
        if(!validateOutboundSafety(text)) return cancel('blocked_unsafe_ai_output');
        const live=this.config.engineMode==='LIVE' || (this.config.engineMode==='CANARY' &&
          this.config.canaryAllowlist.some(token=>token===conv.igUserId || token===conv.activeCampaign));
        let purchaseCheckedAt:number|undefined;
        if(live && item.stage==='CHECKOUT') {
          if(!this.refreshBuyer) return;
          const latest=ledger.at(-1)?.metaMid;
          if(!latest) return;
          const buyer=await this.refreshBuyer(conv.igUserId,item.inboundAt,latest);
          if(buyer==='unlinked') return mark('HELD','buyer_identity_unverified');
          if(buyer===undefined) return;
          if(buyer) {await this.repo.cancelPendingFollowups(item.igUserId,'buyer_confirmed');counts.cancelled++;return;}
          purchaseCheckedAt=Date.now();
        }
        const key=`${conv.igUserId}:${conv.activeCampaign}:${stepName}:${item.anchorMid}:${item.slot ?? 1}`;
        const reservation=await this.repo.reserveSendIntent({idempotencyKey:key,igUserId:conv.igUserId,channel:'DM',
          stepName,campaignCode:conv.activeCampaign,status:'RESERVED',renderedText:text,decisionSource:'RULE'});
        if(!reservation.reserved) return cancel('duplicate_intent');
        if(!live) {
          await this.repo.completeSendIntent(key,'DRY_RUN');
          await mark('SENT');
          counts.sent++;
          return;
        }
        if(purchaseCheckedAt!==undefined && Date.now()-purchaseCheckedAt>1_000) {
          await this.repo.completeSendIntent(key,'BLOCKED',{blockReason:'buyer_recheck_stale'});
          await mark('HELD','buyer_recheck_stale');
          return;
        }
        const result=await this.meta.sendDirectMessage(conv.igUserId,text);
        if(result.ok && result.messageId) {
          await this.repo.completeSendIntent(key,'SENT',{metaMessageId:result.messageId});
          await this.repo.appendLedgerMessage({igUserId:conv.igUserId,direction:'OUTBOUND_BOT',metaMid:result.messageId,
            stepName,campaignCode:conv.activeCampaign,bodyText:text,occurredAt:now});
          await mark('SENT');
          counts.sent++;
        } else if(result.uncertain || result.ok) {
          await this.repo.completeSendIntent(key,'UNCERTAIN',{errorDetail:'followup_uncertain'});
          conv.holdReason='uncertain_send';
          await this.repo.upsertConversation(conv);
          await this.repo.cancelPendingFollowups(item.igUserId,'uncertain_send');
        } else {
          await this.repo.completeSendIntent(key,'FAILED',{errorDetail:String(result.errorCode)});
          await mark('HELD','meta_error:'+result.errorCode);
        }
      });
      return counts;
    } finally {this.running=false;}
  }
}
