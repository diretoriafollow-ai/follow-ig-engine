import type { EngineRepository } from '../db/repository.ts';
import type { QueueDispatcher } from '../queues/bullmq-manager.ts';
import type { MetaClient } from './meta-client.ts';
import type { ProcessOutcome } from './funnel-engine.ts';
import { LIVE21, LIVE21_ALERT, LIVE21_END, LIVE21_INVITE, LIVE21_POSTS, inviteWindow,
  giftQuestion, liveRequest, reminderWindow, type Live21Entry } from './live2112.ts';

// A receipt is the durable subscription. Neither comment ingestion nor a queued job is a receipt.
export class Live21Runner {
  private deps: {
    account: string;
    repo: EngineRepository;
    queue: QueueDispatcher;
    meta: MetaClient;
    pending: () => Promise<Live21Entry[]>;
    send: (entry: Live21Entry) => Promise<ProcessOutcome>;
  };
  private busy=false;
  private checked=new Map<string,number>();
  private opening?:NodeJS.Timeout;
  private timer?:NodeJS.Timeout;
  private reconcile?:NodeJS.Timeout;
  private firstScan?:NodeJS.Timeout;
  constructor(deps: Live21Runner['deps']) { this.deps=deps; }

  async scan(now=new Date()) {
    const {account,repo,queue,meta}=this.deps;
    if (!inviteWindow(now) || !meta.fetchMediaComments) return;
    const recentIds = meta.fetchRecentOwnMedia
      ? (await meta.fetchRecentOwnMedia(10).catch(() => [])).map((m) => m.id)
      : [];
    const mediaIds = Array.from(new Set([...LIVE21_POSTS, ...recentIds]));
    for (const mediaId of mediaIds) {
      const comments=await meta.fetchMediaComments(mediaId,200);
      const isOfficialGiftPost = LIVE21_POSTS.includes(mediaId);
      for (const row of comments) {
        const occurredAt=new Date(row.timestamp);
        const request=liveRequest(row.text);
        if (!row.fromId || row.fromId===account || (!request && !(isOfficialGiftPost && giftQuestion(row.text))) || !inviteWindow(occurredAt) ||
            +occurredAt>+now-60_000 || await repo.getSendReceipt(row.fromId+':'+LIVE21+':'+LIVE21_INVITE+':once')) continue;
        if (!request && (await repo.getConversation(row.fromId))?.metadata.live21Mentioned) continue;
        const event={eventKey:(request?'live2112-comment:v2:':'live2112-gift:')+row.id,eventType:'comment' as const,igAccountId:account,
          igUserId:row.fromId,mediaId,commentId:row.id,occurredAt,isEcho:false,textBody:row.text,
          rawPayload:{source:'live2112_comment_review'}};
        if ((await repo.recordRawEventIfNew(event)).inserted) await queue.enqueueEvent(event);
      }
    }
  }

  async tick(now=new Date()) {
    const {queue,pending,send}=this.deps;
    if (!reminderWindow(now) || this.busy || !queue.withConversationLock) return;
    this.busy=true;
    try {
      const due=(await pending()).filter(r=>(this.checked.get(r.igUserId)??0)<=+now)
        .sort((a,b)=>(this.checked.get(a.igUserId)??0)-(this.checked.get(b.igUserId)??0)).slice(0,20);
      for (let start=0;start<due.length;start+=4) {
        await Promise.allSettled(due.slice(start,start+4).map(async entry=>{
          this.checked.set(entry.igUserId,+now+30_000);
          const result=await queue.withConversationLock!(entry.igUserId,()=>send(entry));
          if (!result.retryable && !['closed','awaiting_review'].includes(result.reason??'')) {
            this.checked.set(entry.igUserId,LIVE21_END);
          }
        }));
      }
    } finally { this.busy=false; }
  }

  start() {
    const at=Date.now();
    if (at>=LIVE21_END || LIVE21_ALERT-at>2_147_483_647) return;
    const scan=()=>{
      if (Date.now()>=LIVE21_ALERT) { clearInterval(this.reconcile); return; }
      void this.scan().catch(()=>console.error('[live2112] falha na leitura de comentários'));
    };
    if (at<LIVE21_ALERT) {
      // During rolling deployment the retiring P3 consumer may still own waiting jobs.
      this.firstScan=setTimeout(scan,90_000);
      this.reconcile=setInterval(scan,5*60_000);
    }
    const tick=()=>{
      if (Date.now()>=LIVE21_END) { this.stop(); return; }
      void this.tick().catch(()=>console.error('[live2112] falha na rodada de lembretes'));
    };
    this.opening=setTimeout(()=>{this.timer=setInterval(tick,5000);tick();},Math.max(0,LIVE21_ALERT-at));
  }
  stop() {
    clearTimeout(this.opening);
    clearTimeout(this.firstScan);
    clearInterval(this.timer);
    clearInterval(this.reconcile);
  }
}
