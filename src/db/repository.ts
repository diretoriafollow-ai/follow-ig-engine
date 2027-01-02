import type {
  ConversationRecord,
  DiagnosticsSummary,
  LedgerMessage,
  NormalizedEvent,
  OfferConfig,
  ScheduledFollowup,
  SendChannel,
  SendIntentRecord,
  SendIntentStatus,
} from '../types.ts';
import type { CreatorShippingIssue } from '../services/creator-shipping-issue.ts';

export interface RawEventOutcomeDetails {
  reviewOutcome?: string;
  reviewMetaAccepted?: boolean;
  outcomeStatus?: string;
  outcomeReason?: string;
  outcomeAction?: string;
}

export function summarizeDiagnosticOutcomes(rows: DiagnosticsSummary['byOutcome']) {
  const grouped = new Map<string, DiagnosticsSummary['byOutcome'][number]>();
  for (const row of rows) {
    const outcomeReason = row.outcomeReason
      .replace(/^ai_no_reply:.*$/i,'ai_no_reply')
      .replace(/^((?:held_)?ai_handoff):(?!(?:prazo_entrega|duvida_geral|human_paused|objection_price_downsell_refused|sensitive_review)$).*$/i,'$1:other')
      .replace(/^meta_error:(?!\d{1,8}$).*$/i,'meta_error:other')
      .toLowerCase();
    const safeReason = /^[a-z][a-z0-9_:.-]{0,79}$/.test(outcomeReason) ? outcomeReason : 'other';
    const key = row.outcomeStatus + ':' + safeReason;
    const count = grouped.get(key)?.count ?? 0;
    grouped.set(key,{outcomeStatus:row.outcomeStatus,outcomeReason:safeReason,count:count+row.count});
  }
  const sorted = [...grouped.values()].sort((a,b)=>b.count-a.count || a.outcomeReason.localeCompare(b.outcomeReason));
  const byStatus = (status:string) => Object.fromEntries(sorted.filter(r=>r.outcomeStatus===status).map(r=>[r.outcomeReason,r.count]));
  return {byOutcome:sorted.slice(0,30),ignoredByReason:byStatus('IGNORED'),heldByReason:byStatus('HELD')};
}

export interface DashboardMetricsSnapshot {
  conversationsTotal: number;
  byStage: Record<string, number>;
  heldCount: number;
  uncertainIntents: number;
  sentIntentsLast24h: number;
  dryRunIntentsLast24h: number;
  blockedIntentsLast24h: number;
  aiSpentBrlCurrentMonth: number;
}

export interface CreatorRadarState {
  linked: boolean;
  isExistingCreator: boolean;
  blockReason?: 'omnichannel_opt_out' | 'omnichannel_human_pause' | 'omnichannel_individual_hold' |
    'omnichannel_open_case' | 'creator_identity_conflict';
}

export interface LearnedSkillSummary {
  shortCode: string;
  category: string;
  title: string;
  ruleText: string;
}

export interface FollowupHuntResult {
  checkoutEligible: number;
  offerEligible: number;
  inviteEligible: number;
  unheldCheckout: number;
  scheduled: number;
}

export interface EngineRepository {
  recordRawEventIfNew(event: NormalizedEvent): Promise<{ inserted: boolean }>;
  markRawEventStatus(
    eventKey: string,
    status: 'PROCESSED' | 'IGNORED' | 'FAILED',
    details?: string | RawEventOutcomeDetails,
  ): Promise<void>;
  getReviewedOutcomes(eventKeys: string[]): Promise<Array<{ key: string; status: string; outcome?: string; metaAccepted?: boolean }>>;
  getRitualCommentOutcomes?(ids: string[]): Promise<Array<{
    key: string; status: string; reason?: string; action?: string;
    privateReceipt: boolean; publicReceipt: boolean; processedAt?: Date;
  }>>;
  hasRitualCommentConflict?(igUserId: string, commentId: string): Promise<boolean>;
  getOrphanQueuedEvents?(minAgeSeconds?: number, maxAgeMinutes?: number, limit?: number): Promise<NormalizedEvent[]>;
  getRecordedReelShare(accountId: string, userId: string, mid: string): Promise<{
    payload: unknown; signed: boolean; occurredAt: Date;
  } | undefined>;
  listP0RecoveryCandidates?(accountId:string, now:Date, limit:number, automated?:boolean): Promise<Array<{
    igUserId:string; latestMid:string; reason:string;
  }>>;
  hasP0RecoveryConflict?(userId:string, inboundAt:Date, excludeKey?:string): Promise<boolean>;
  canRetryP0DirectReview?(originalKey:string,userId:string,latestMid:string): Promise<boolean>;

  getConversation(igUserId: string): Promise<ConversationRecord | null>;
  upsertConversation(conv: ConversationRecord): Promise<ConversationRecord>;
  resolveCreatorRadar(igUserId: string, verifiedHandle: string | undefined, now: Date): Promise<CreatorRadarState>;
  syncRadarPreferences(igUserId: string, optOut: boolean, pausedUntil: Date | undefined, now: Date): Promise<void>;
  recordCreatorShippingIssue(igUserId: string, eventKey: string, issue: CreatorShippingIssue,
    occurredAt: Date): Promise<string | null>;

  appendLedgerMessage(msg: LedgerMessage): Promise<void>;
  getRecentLedger(igUserId: string, limit?: number): Promise<LedgerMessage[]>;
  isBotMessageId?(igUserId: string, metaMid: string): Promise<boolean>;
  getSendReceipt(idempotencyKey: string): Promise<Pick<SendIntentRecord, 'status' | 'metaMessageId'> | undefined>;

  reserveSendIntent(
    intent: Omit<SendIntentRecord, 'id' | 'createdAt'>,
  ): Promise<{ reserved: boolean; existing?: SendIntentRecord }>;
  reopenFailedSendIntent?(idempotencyKey: string, renderedText: string, channel?: SendChannel): Promise<boolean>;
  completeSendIntent(
    idempotencyKey: string,
    status: SendIntentStatus,
    details?: { metaMessageId?: string; blockReason?: string; errorDetail?: string },
  ): Promise<void>;
  hasStepSentForCampaign(
    igUserId: string,
    campaignCode: string,
    stepName: string,
  ): Promise<boolean>;

  getOffer(offerCode: string): Promise<OfferConfig | null>;
  upsertOffer(offer: OfferConfig): Promise<void>;

  isConfirmedBuyer(igUserId: string, identityHashes?: string[]): Promise<boolean>;
  live1212SharedPurchase?(igUserId: string): Promise<boolean>;
  live1212RawHistoryConflict?(accountId: string, igUserId: string, acceptMid: string, inviteMid: string, at: Date, acknowledgmentMids?: string[]): Promise<boolean>;
  hasStagedLive1212Invite?(igUserId: string): Promise<boolean>;
  canRetryLive1212Invite?(originalKey: string, igUserId: string, latestMid: string, text: string): Promise<boolean>;
  upsertBuyer(buyer: {
    yampiOrderId: string;
    igUserId?: string;
    identityHash: string;
    paidAt: Date;
    boxesCount: number;
  }): Promise<void>;

  getFollowupUsage?(igUserId:string,since:Date,stepName:string): Promise<{total:number;stage:number}>;
  learningDigest?(from: Date, to: Date): Promise<unknown>;

  scheduleFollowup(followup: ScheduledFollowup): Promise<void>;
  cancelPendingFollowups(igUserId: string, reason: string): Promise<void>;
  getDueFollowups(now: Date, limit?: number): Promise<ScheduledFollowup[]>;
  markFollowupStatus(
    igUserId: string,
    stage: ScheduledFollowup['stage'],
    status: 'SENT' | 'CANCELLED' | 'HELD',
    reason?: string,
    slot?: 1 | 2 | 3,
    anchorMid?: string,
  ): Promise<void>;
  backfillEligibleFollowups(
    now: Date,
    dryRun: boolean,
  ): Promise<{ offerEligible: number; inviteEligible: number; checkoutEligible?: number; unheldCheckout?: number; scheduled: number }>;
  huntEligibleFollowups?(
    now: Date,
    dryRun: boolean,
    limit?: number,
  ): Promise<FollowupHuntResult>;

  getAiBudgetUsage(monthBrt: string): Promise<{ spentBrl: number; callsCount: number }>;
  addAiBudgetUsage(monthBrt: string, costBrl: number): Promise<void>;

  getDashboardMetrics(): Promise<DashboardMetricsSnapshot>;
  getDiagnosticsSummary?(hours?: number): Promise<DiagnosticsSummary>;
  getExpiredHumanPausesToResume?(now: Date, limit?: number): Promise<ConversationRecord[]>;
  releaseHold?(igUserId: string): Promise<{ ok: boolean; reason?: string; restoredStage?: string }>;
  getHeldCases(limit?: number): Promise<
    Array<{ igUserId: string; stage: string; holdReason?: string; updatedAt: Date }>
  >;
  getRecentIntents(limit?: number): Promise<SendIntentRecord[]>;
  listActiveLearnedSkills?(channel?: 'instagram'): Promise<LearnedSkillSummary[]>;
}

const URGENT_HOLD_PATTERNS = [
  'health_sensitive',
  'gift_receipt_review',
  'complaint',
  'explicit_one_box_manual',
  'media_attachment_in_checkout_stage',
  'SAUDE',
  'HEALTH',
  'MENOR_DE_IDADE',
  'RECLAMACAO',
  'SUPORTE_PEDIDO',
];

function isUrgentHoldReason(reason?: string): boolean {
  if (!reason) return false;
  return URGENT_HOLD_PATTERNS.some((p) => reason.includes(p));
}

/**
 * Implementação em memória com suporte a snapshot/restore para testes E2E,
 * teste de carga (500/h) e simulação de reinício sem perda.
 */
export class InMemoryRepository implements EngineRepository {
  async resolveCreatorRadar(_igUserId: string, _handle: string | undefined, _now: Date): Promise<CreatorRadarState> {
    return { linked: false, isExistingCreator: false };
  }

  async syncRadarPreferences(_igUserId: string, _optOut: boolean, _pausedUntil: Date | undefined, _now: Date): Promise<void> {}

  async recordCreatorShippingIssue(_igUserId: string, _eventKey: string, _issue: CreatorShippingIssue,
    _occurredAt: Date): Promise<string | null> { return null; }

  rawEvents = new Map<
    string,
    {
      event: NormalizedEvent;
      status: string;
      outcome?: string;
      metaAccepted?: boolean;
      outcomeStatus?: string;
      outcomeReason?: string;
      outcomeAction?: string;
      receivedAt: Date;
    }
  >();
  conversations = new Map<string, ConversationRecord>();
  ledger: LedgerMessage[] = [];
  intents = new Map<string, SendIntentRecord>();
  offers = new Map<string, OfferConfig>();
  buyersByIg = new Set<string>();
  buyersByHash = new Set<string>();
  followups = new Map<string, ScheduledFollowup>();
  aiBudget = new Map<string, { spentBrl: number; callsCount: number }>();

  constructor(seedDefaultOffers = true) {
    if (seedDefaultOffers) {
      this.offers.set('STANDARD229', {
        offerCode: 'STANDARD229',
        version: '2026-12-22-V3',
        active: true,
        boxes: 4,
        sachets: 28,
        listPriceBrl: 359.5,
        priceBrl: 233.92,
        couponCode: 'BUNDLE337152',
        includesGlass: true,
        freeShipping: true,
        checkoutUrl: 'https://follownutrition.com.br/ritual28/',
        validUntilUtc: new Date('2028-01-01T02:59:59Z'),
        lastYampiOk: true,
      });
      this.offers.set('NATAL229', {
        offerCode: 'NATAL229',
        version: '2026-12-22-V3',
        active: true,
        boxes: 4,
        sachets: 28,
        listPriceBrl: 359.5,
        priceBrl: 233.92,
        couponCode: 'BUNDLE337152',
        includesGlass: true,
        freeShipping: true,
        checkoutUrl: 'https://follownutrition.com.br/ritual28/',
        validUntilUtc: new Date('2028-01-01T02:59:59Z'),
        lastYampiOk: true,
      });
      this.offers.set('DOWNSELL119', {
        offerCode: 'DOWNSELL119',
        version: '2026-11-19-V1',
        active: true,
        boxes: 2,
        sachets: 14,
        listPriceBrl: 159.8,
        priceBrl: 119.0,
        couponCode: 'RITUAL2',
        includesGlass: false,
        freeShipping: true,
        checkoutUrl:
          'https://seguro.follownutrition.com.br/r/SW9QMOVU5N:2?promocode=RITUAL2&utm_source=instagram&utm_medium=organic_social&utm_campaign=teamfollow_ritual28_20261019&utm_content=direct_downsell_2caixas',
        validUntilUtc: new Date('2028-01-01T02:59:59Z'),
        lastYampiOk: true,
      });
    }
  }

  async recordRawEventIfNew(event: NormalizedEvent): Promise<{ inserted: boolean }> {
    if (this.rawEvents.has(event.eventKey)) {
      return { inserted: false };
    }
    this.rawEvents.set(event.eventKey, { event, status: 'QUEUED', receivedAt: new Date() });
    return { inserted: true };
  }

  async getRecordedReelShare(accountId: string, userId: string, mid: string) {
    const event = this.rawEvents.get(`reel_share:${mid}`)?.event;
    if (event && event.igAccountId === accountId && event.igUserId === userId && !event.isEcho) {
      return { payload: event.rawPayload, signed: Boolean(event.signedMetaWebhook), occurredAt: event.occurredAt };
    }
  }

  async markRawEventStatus(
    eventKey: string,
    status: 'PROCESSED' | 'IGNORED' | 'FAILED',
    details?: string | RawEventOutcomeDetails,
  ): Promise<void> {
    const row = this.rawEvents.get(eventKey);
    if (row) {
      row.status = status;
      if (typeof details === 'string') {
        row.outcome = details;
      } else if (details) {
        if (details.reviewOutcome) row.outcome = details.reviewOutcome;
        if (details.reviewMetaAccepted !== undefined) row.metaAccepted = details.reviewMetaAccepted;
        if (details.outcomeStatus) row.outcomeStatus = details.outcomeStatus;
        if (details.outcomeReason) row.outcomeReason = details.outcomeReason;
        if (details.outcomeAction) row.outcomeAction = details.outcomeAction;
      }
    }
  }

  async getOrphanQueuedEvents(minAgeSeconds = 120, maxAgeMinutes = 20, limit = 25): Promise<NormalizedEvent[]> {
    const now = Date.now();
    const minCutoff = now - minAgeSeconds * 1000;
    const maxCutoff = now - maxAgeMinutes * 60_000;
    const out: NormalizedEvent[] = [];
    for (const row of this.rawEvents.values()) {
      const ts = row.receivedAt.getTime();
      if (row.status === 'QUEUED' && ts <= minCutoff && ts >= maxCutoff) {
        out.push(row.event);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  async getReviewedOutcomes(eventKeys: string[]) {
    return eventKeys.flatMap((key) => {
      const v = this.rawEvents.get(key);
      return v ? [{ key, status: v.status, outcome: v.outcome,
        ...(v.metaAccepted !== undefined ? {metaAccepted:v.metaAccepted} : {}) }] : [];
    });
  }

  async hasP0RecoveryConflict(userId:string, inboundAt:Date, excludeKey?:string) {
    return [...this.intents.values()].some(intent=>intent.igUserId===userId && intent.channel!=='COMMENT_PUBLIC_REPLY' &&
      intent.idempotencyKey!==excludeKey && (['RESERVED','UNCERTAIN'].includes(intent.status) ||
        (intent.status==='SENT' && intent.createdAt>=inboundAt)));
  }

  async getConversation(igUserId: string): Promise<ConversationRecord | null> {
    return this.conversations.get(igUserId) ?? null;
  }

  async upsertConversation(conv: ConversationRecord): Promise<ConversationRecord> {
    const updated = { ...conv, updatedAt: new Date() };
    this.conversations.set(conv.igUserId, updated);
    return updated;
  }

  async appendLedgerMessage(msg: LedgerMessage): Promise<void> {
    if (msg.metaMid && this.ledger.some((m) => m.metaMid === msg.metaMid)) {
      return;
    }
    this.ledger.push({ ...msg, id: this.ledger.length + 1 });
  }

  async getRecentLedger(igUserId: string, limit = 15): Promise<LedgerMessage[]> {
    return this.ledger
      .filter((m) => m.igUserId === igUserId)
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id! - b.id!)
      .slice(-limit);
  }

  async isBotMessageId(igUserId: string, metaMid: string): Promise<boolean> {
    if (!metaMid) return false;
    if (this.ledger.some((m) => m.igUserId === igUserId && m.direction === 'OUTBOUND_BOT' && m.metaMid === metaMid)) {
      return true;
    }
    for (const intent of this.intents.values()) {
      if (intent.igUserId === igUserId && intent.metaMessageId === metaMid && intent.status === 'SENT') {
        return true;
      }
    }
    return false;
  }

  async getSendReceipt(idempotencyKey: string): Promise<Pick<SendIntentRecord, 'status' | 'metaMessageId'> | undefined> {
    const intent = this.intents.get(idempotencyKey);
    return intent && { status: intent.status, metaMessageId: intent.metaMessageId };
  }

  async reopenFailedSendIntent(idempotencyKey: string, renderedText: string, channel?: SendChannel): Promise<boolean> {
    const existing = this.intents.get(idempotencyKey);
    if (!existing || existing.status !== 'FAILED') return false;
    existing.status = 'RESERVED';
    if (channel) existing.channel = channel;
    existing.renderedText = renderedText;
    existing.errorDetail = undefined;
    existing.completedAt = undefined;
    return true;
  }

  async reserveSendIntent(
    intent: Omit<SendIntentRecord, 'id' | 'createdAt'>,
  ): Promise<{ reserved: boolean; existing?: SendIntentRecord }> {
    const existing = this.intents.get(intent.idempotencyKey);
    if (existing) {
      return { reserved: false, existing };
    }
    const created: SendIntentRecord = {
      ...intent,
      id: this.intents.size + 1,
      createdAt: new Date(),
    };
    this.intents.set(intent.idempotencyKey, created);
    return { reserved: true };
  }

  async completeSendIntent(
    idempotencyKey: string,
    status: SendIntentStatus,
    details?: { metaMessageId?: string; blockReason?: string; errorDetail?: string },
  ): Promise<void> {
    const existing = this.intents.get(idempotencyKey);
    if (!existing) return;
    existing.status = status;
    existing.metaMessageId = details?.metaMessageId ?? existing.metaMessageId;
    existing.blockReason = details?.blockReason ?? existing.blockReason;
    existing.errorDetail = details?.errorDetail ?? existing.errorDetail;
    existing.completedAt = new Date();
  }

  async hasStepSentForCampaign(
    igUserId: string,
    campaignCode: string,
    stepName: string,
  ): Promise<boolean> {
    for (const intent of this.intents.values()) {
      if (
        intent.igUserId === igUserId &&
        intent.campaignCode === campaignCode &&
        intent.stepName === stepName &&
        (intent.status === 'SENT' || intent.status === 'DRY_RUN')
      ) {
        return true;
      }
    }
    return false;
  }

  async getOffer(offerCode: string): Promise<OfferConfig | null> {
    return this.offers.get(offerCode) ?? null;
  }

  async upsertOffer(offer: OfferConfig): Promise<void> {
    this.offers.set(offer.offerCode, offer);
  }

  async isConfirmedBuyer(igUserId: string, identityHashes: string[] = []): Promise<boolean> {
    if (this.buyersByIg.has(igUserId)) return true;
    return identityHashes.some((h) => this.buyersByHash.has(h));
  }

  async upsertBuyer(buyer: {
    yampiOrderId: string;
    igUserId?: string;
    identityHash: string;
    paidAt: Date;
    boxesCount: number;
  }): Promise<void> {
    if (buyer.igUserId) this.buyersByIg.add(buyer.igUserId);
    this.buyersByHash.add(buyer.identityHash);
  }

  async scheduleFollowup(followup: ScheduledFollowup): Promise<void> {
    const s = followup.slot ?? 1;
    const key = `${followup.igUserId}:${followup.stage}` + (s > 1 ? `:${s}` : '');
    const existing = this.followups.get(key);
    if (!existing || (followup.anchorMid && (!existing.inboundAt || (followup.inboundAt && followup.inboundAt>existing.inboundAt)))) {
      this.followups.set(key, followup);
    } else if (
      existing.status === 'PENDING' && existing.anchorMid === followup.anchorMid &&
      followup.scheduledFor.getTime() < existing.scheduledFor.getTime()
    ) {
      existing.scheduledFor = followup.scheduledFor;
    }
  }

  async cancelPendingFollowups(igUserId: string, reason: string): Promise<void> {
    for (const f of this.followups.values()) {
      if (f.igUserId === igUserId && f.status === 'PENDING') {
        f.status = 'CANCELLED';
        f.cancelReason = reason;
      }
    }
  }

  async getDueFollowups(now: Date, limit = 20): Promise<ScheduledFollowup[]> {
    const due: ScheduledFollowup[] = [];
    for (const f of this.followups.values()) {
      if (f.status === 'PENDING' && f.scheduledFor.getTime() <= now.getTime()) {
        due.push(f);
        if (due.length >= limit) break;
      }
    }
    return due;
  }

  async markFollowupStatus(
    igUserId: string,
    stage: ScheduledFollowup['stage'],
    status: 'SENT' | 'CANCELLED' | 'HELD',
    reason?: string,
    slot?: 1 | 2 | 3,
    anchorMid?: string,
  ): Promise<void> {
    const s = slot ?? 1;
    const key = `${igUserId}:${stage}` + (s > 1 ? `:${s}` : '');
    const existing = this.followups.get(key);
    if (anchorMid && existing?.anchorMid !== anchorMid) return;
    if (existing) {
      existing.status = status;
      existing.cancelReason = reason;
    }
  }

  async backfillEligibleFollowups(
    now: Date,
    dryRun: boolean,
  ): Promise<{ offerEligible: number; inviteEligible: number; checkoutEligible?: number; unheldCheckout?: number; scheduled: number }> {
    return this.huntEligibleFollowups(now, dryRun, 100);
  }

  async huntEligibleFollowups(
    now: Date,
    dryRun: boolean,
    limit = 60,
  ): Promise<FollowupHuntResult> {
    let checkoutEligible = 0;
    let offerEligible = 0;
    let inviteEligible = 0;
    let unheldCheckout = 0;
    let scheduled = 0;
    const minWindowMs = now.getTime() - (23 * 60 + 30) * 60_000;

    // 1. Reativa CHECKOUT HELD por buyer_identity_unverified ainda dentro da janela 24h
    for (const f of this.followups.values()) {
      if (
        f.stage === 'CHECKOUT' &&
        f.status === 'HELD' &&
        f.cancelReason === 'buyer_identity_unverified' &&
        f.inboundAt &&
        f.inboundAt.getTime() >= minWindowMs
      ) {
        unheldCheckout += 1;
        if (!dryRun) {
          f.status = 'PENDING';
          f.cancelReason = undefined;
          f.scheduledFor = new Date(now.getTime() + unheldCheckout * 8_000);
        }
      }
    }

    const anchorSteps: Record<'CHECKOUT' | 'OFFER' | 'INVITE', readonly string[]> = {
      CHECKOUT: ['LINK', 'DOWNSELL_LINK', 'B2C_STORE_LINK', 'BRINDE_OFFER', 'YEAR_END_FOLLOWUP_LINK'],
      OFFER: ['OFFER', 'DOWNSELL', 'YEAR_END_FOLLOWUP_OFFER', 'REEL_OFFER_PROMPT', 'OFFER_LINK_PROMPT'],
      INVITE: ['INVITE', 'REEL_INVITE', 'GARRAFA_FOLLOWUP_HOOK', 'B2C_OPTIONS'],
    };
    const b2cOrganicInviteSteps = new Set(['FAQ_PRODUCT', 'FAQ_EXPLORE', 'FAQ_SHIPPING', 'AI_REPLY']);
    const slotWaitMin: Record<'CHECKOUT' | 'OFFER' | 'INVITE', readonly [number, number, number]> = {
      CHECKOUT: [30, 180, 480],
      OFFER: [40, 210, 540],
      INVITE: [45, 240, 600],
    };

    for (const c of this.conversations.values()) {
      if (scheduled >= limit) break;
      if (c.optOut || c.isBuyer || c.isExistingCreator || c.holdReason) continue;
      if (c.stage === 'HUMAN_PAUSED' || c.stage === 'STOPPED' || c.stage === 'BOUGHT') continue;
      if (c.humanPausedUntil && c.humanPausedUntil.getTime() > now.getTime()) continue;
      if (!c.lastInboundAt || c.lastInboundAt.getTime() < minWindowMs) continue;

      let fuStage: 'CHECKOUT' | 'OFFER' | 'INVITE' | undefined;
      if (c.stage === 'LINK_SENT' || c.stage === 'DOWNSELL_LINK_SENT') fuStage = 'CHECKOUT';
      else if (c.stage === 'OFFER_SENT' || c.stage === 'DOWNSELL_OFFERED') fuStage = 'OFFER';
      else if (c.stage === 'WAIT_INTEREST' || c.stage === 'INVITED') fuStage = 'INVITE';
      if (!fuStage) continue;

      // Já tem PENDING nesse estágio? Pula.
      const existingForStage = Array.from(this.followups.values()).filter(
        (f) => f.igUserId === c.igUserId && f.stage === fuStage,
      );
      if (existingForStage.some((f) => f.status === 'PENDING')) continue;

      const ledger = (await this.getRecentLedger(c.igUserId, 40)).filter(
        (m) => m.direction !== 'OUTBOUND_PUBLIC_REPLY',
      );
      const anchor = [...ledger]
        .reverse()
        .find(
          (m) =>
            m.direction === 'OUTBOUND_BOT' &&
            Boolean(m.metaMid) &&
            m.campaignCode === c.activeCampaign &&
            m.occurredAt.getTime() >= c.lastInboundAt!.getTime() &&
            (anchorSteps[fuStage!].includes(m.stepName ?? '') ||
              (fuStage === 'INVITE' &&
                c.activeCampaign === 'B2C_LOJA' &&
                (b2cOrganicInviteSteps.has(m.stepName ?? '') || Boolean(m.stepName?.startsWith('FAQ_LABEL_'))))),
        );
      if (!anchor?.metaMid) continue;

      const afterAnchor = ledger.slice(ledger.indexOf(anchor) + 1);
      if (
        afterAnchor.some(
          (m) =>
            m.direction !== 'OUTBOUND_BOT' ||
            (!m.stepName?.startsWith('FOLLOWUP_') && m.stepName !== 'POST_LINK_NOTE'),
        )
      ) {
        continue;
      }

      const stageSentCount = afterAnchor.filter((m) => m.stepName === `FOLLOWUP_${fuStage}`).length;
      if (stageSentCount >= 3) continue;
      const total24hFollowups = ledger.filter(
        (m) =>
          m.direction === 'OUTBOUND_BOT' &&
          Boolean(m.metaMid) &&
          m.occurredAt.getTime() >= now.getTime() - 24 * 60 * 60_000 &&
          m.stepName?.startsWith('FOLLOWUP_'),
      ).length;
      if (total24hFollowups >= 6) continue;

      const nextSlot = (stageSentCount + 1) as 1 | 2 | 3;
      const lastTouchAt = (afterAnchor.at(-1) ?? anchor).occurredAt;
      const minWaitMs = slotWaitMin[fuStage][nextSlot - 1] * 60_000;
      if (now.getTime() - lastTouchAt.getTime() < minWaitMs) continue;

      if (
        existingForStage.some(
          (f) => f.slot === nextSlot && f.anchorMid === anchor.metaMid && f.status === 'SENT',
        )
      ) {
        continue;
      }

      if (fuStage === 'CHECKOUT') checkoutEligible += 1;
      else if (fuStage === 'OFFER') offerEligible += 1;
      else inviteEligible += 1;

      if (!dryRun) {
        const key = `${c.igUserId}:${fuStage}` + (nextSlot > 1 ? `:${nextSlot}` : '');
        const existingSlot = this.followups.get(key);
        if (!existingSlot || existingSlot.status !== 'SENT') {
          this.followups.set(key, {
            igUserId: c.igUserId,
            stage: fuStage,
            slot: nextSlot,
            anchorMid: anchor.metaMid,
            inboundAt: c.lastInboundAt,
            campaignCode: c.activeCampaign,
            scheduledFor: new Date(now.getTime() + scheduled * 8_000),
            status: 'PENDING',
          });
          scheduled += 1;
        }
      }
    }
    return { checkoutEligible, offerEligible, inviteEligible, unheldCheckout, scheduled };
  }

  async getAiBudgetUsage(monthBrt: string): Promise<{ spentBrl: number; callsCount: number }> {
    return this.aiBudget.get(monthBrt) ?? { spentBrl: 0, callsCount: 0 };
  }

  async addAiBudgetUsage(monthBrt: string, costBrl: number): Promise<void> {
    const cur = this.aiBudget.get(monthBrt) ?? { spentBrl: 0, callsCount: 0 };
    cur.spentBrl += costBrl;
    cur.callsCount += 1;
    this.aiBudget.set(monthBrt, cur);
  }

  async getDashboardMetrics(): Promise<DashboardMetricsSnapshot> {
    const byStage: Record<string, number> = {};
    let heldCount = 0;
    for (const c of this.conversations.values()) {
      byStage[c.stage] = (byStage[c.stage] || 0) + 1;
      if (c.holdReason) heldCount += 1;
    }
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    let uncertainIntents = 0;
    let sentIntentsLast24h = 0;
    let dryRunIntentsLast24h = 0;
    let blockedIntentsLast24h = 0;

    for (const intent of this.intents.values()) {
      if (intent.status === 'UNCERTAIN') uncertainIntents += 1;
      if (intent.createdAt.getTime() >= cutoff) {
        if (intent.status === 'SENT') sentIntentsLast24h += 1;
        if (intent.status === 'DRY_RUN') dryRunIntentsLast24h += 1;
        if (intent.status === 'BLOCKED') blockedIntentsLast24h += 1;
      }
    }
    const monthKey = new Date().toISOString().slice(0, 7);
    const budget = this.aiBudget.get(monthKey);
    return {
      conversationsTotal: this.conversations.size,
      byStage,
      heldCount,
      uncertainIntents,
      sentIntentsLast24h,
      dryRunIntentsLast24h,
      blockedIntentsLast24h,
      aiSpentBrlCurrentMonth: budget?.spentBrl ?? 0,
    };
  }

  async getDiagnosticsSummary(hours = 24): Promise<DiagnosticsSummary> {
    const now = Date.now();
    const cutoff = now - hours * 60 * 60_000;
    const counts = new Map<string, { outcomeStatus: string; outcomeReason: string; count: number }>();
    let aiErrorsLast24h = 0;
    let orphanQueuedEvents = 0;
    const orphanCutoff = now - 120_000;

    for (const row of this.rawEvents.values()) {
      if (row.status === 'QUEUED' && row.receivedAt.getTime() <= orphanCutoff && row.receivedAt.getTime() >= cutoff) {
        orphanQueuedEvents += 1;
      }
      if (row.receivedAt.getTime() < cutoff) continue;
      if (!['dm_inbound', 'story_reply', 'reel_share'].includes(row.event.eventType)) continue;
      if (row.outcomeStatus && row.outcomeStatus !== 'PROCESSED') {
        const reason = row.outcomeReason || 'unspecified';
        const k = `${row.outcomeStatus}:${reason}`;
        const cur = counts.get(k) ?? { outcomeStatus: row.outcomeStatus, outcomeReason: reason, count: 0 };
        cur.count += 1;
        counts.set(k, cur);
        if (reason.includes('ai_error')) aiErrorsLast24h += 1;
      }
    }

    let failedIntentsLast24h = 0;
    for (const intent of this.intents.values()) {
      if (intent.status === 'FAILED' && intent.createdAt.getTime() >= cutoff) {
        failedIntentsLast24h += 1;
      }
    }

    let urgentHeldLast24h = 0;
    let expiredHumanPausesPending = 0;
    for (const c of this.conversations.values()) {
      if (c.updatedAt.getTime() >= cutoff && isUrgentHoldReason(c.holdReason)) {
        urgentHeldLast24h += 1;
      }
      if (
        c.humanPausedUntil &&
        c.humanPausedUntil.getTime() <= now &&
        c.humanPausedUntil.getTime() >= cutoff &&
        c.lastInboundAt &&
        c.lastInboundAt.getTime() >= cutoff &&
        (!c.lastOutboundAt || c.lastInboundAt.getTime() > c.lastOutboundAt.getTime()) &&
        !c.optOut &&
        !c.isBuyer &&
        !['STOPPED', 'BOUGHT'].includes(c.stage)
      ) {
        expiredHumanPausesPending += 1;
      }
    }

    return {
      hours,
      ...summarizeDiagnosticOutcomes([...counts.values()]),
      aiErrorsLast24h,
      failedIntentsLast24h,
      urgentHeldLast24h,
      expiredHumanPausesPending,
      orphanQueuedEvents,
    };
  }

  async getExpiredHumanPausesToResume(now: Date, limit = 10): Promise<ConversationRecord[]> {
    const windowCutoff = now.getTime() - (24 * 60 - 10) * 60_000;
    const out: ConversationRecord[] = [];
    for (const c of this.conversations.values()) {
      if (
        c.humanPausedUntil &&
        c.humanPausedUntil.getTime() <= now.getTime() &&
        c.lastInboundAt &&
        c.lastInboundAt.getTime() >= windowCutoff &&
        (!c.lastOutboundAt || c.lastInboundAt.getTime() > c.lastOutboundAt.getTime()) &&
        !c.optOut &&
        !c.isBuyer &&
        !c.isExistingCreator &&
        !c.holdReason &&
        !['STOPPED', 'BOUGHT', 'HUMAN_PAUSED'].includes(c.stage)
      ) {
        out.push(c);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  async releaseHold(igUserId: string): Promise<{ ok: boolean; reason?: string; restoredStage?: string }> {
    const conv = this.conversations.get(igUserId);
    if (!conv) return { ok: false, reason: 'conversation_not_found' };
    if (conv.optOut || conv.stage === 'STOPPED') return { ok: false, reason: 'opt_out_protected' };
    if (conv.isBuyer || conv.stage === 'BOUGHT') return { ok: false, reason: 'buyer_protected' };
    if (conv.holdReason === 'uncertain_send') return { ok: false, reason: 'uncertain_send_protected' };
    const previous = typeof conv.metadata.stageBeforeHold === 'string'
      ? (conv.metadata.stageBeforeHold as ConversationRecord['stage'])
      : 'NEW';
    conv.stage = conv.stage === 'HUMAN_PAUSED' ? previous : conv.stage;
    conv.holdReason = undefined;
    conv.humanPausedUntil = undefined;
    conv.metadata = { ...conv.metadata, releasedAt: new Date().toISOString() };
    await this.upsertConversation(conv);
    return { ok: true, restoredStage: conv.stage };
  }

  async getHeldCases(limit = 50) {
    return Array.from(this.conversations.values())
      .filter((c) => Boolean(c.holdReason) || c.stage === 'HUMAN_PAUSED')
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(0, limit)
      .map((c) => ({
        igUserId: c.igUserId,
        stage: c.stage,
        holdReason: c.holdReason,
        updatedAt: c.updatedAt,
      }));
  }

  async getRecentIntents(limit = 50): Promise<SendIntentRecord[]> {
    return Array.from(this.intents.values())
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }
}
