export type EngineMode = 'SHADOW' | 'DRY_RUN' | 'CANARY' | 'LIVE';

export type QueuePriority = 'P1_HOT_DM' | 'P2_NEW_DM' | 'P3_COMMENTS' | 'P4_FOLLOWUP';

export type IncomingEventType =
  | 'dm_inbound'
  | 'dm_echo'
  | 'dm_read'
  | 'comment'
  | 'reel_share'
  | 'story_reply'
  | 'story_mention';

export type ConversationStage =
  | 'NEW'
  | 'INVITED'
  | 'WAIT_INTEREST'
  | 'OFFER_SENT'
  | 'LINK_SENT'
  | 'DOWNSELL_OFFERED'
  | 'DOWNSELL_LINK_SENT'
  | 'BOUGHT'
  | 'HUMAN_PAUSED'
  | 'STOPPED';

export type MessageDirection =
  | 'INBOUND'
  | 'OUTBOUND_BOT'
  | 'OUTBOUND_HUMAN'
  | 'OUTBOUND_PUBLIC_REPLY';

export type SendChannel = 'DM' | 'COMMENT_PRIVATE_REPLY' | 'COMMENT_PUBLIC_REPLY';

export type SendIntentStatus =
  | 'RESERVED'
  | 'SENT'
  | 'DRY_RUN'
  | 'UNCERTAIN'
  | 'FAILED'
  | 'BLOCKED';

export type DecisionSource = 'RULE' | 'AI_OBJECTION' | 'AI_FAQ' | 'AI_ROUTING' | 'REVIEWED_RECOVERY';

export type DirectReview =
  | { action: 'resume'; latestMid: string; scope?: 'spec08_p0' }
  | { action: 'reply'; latestMid: string; text: string }
  | { action: 'followup'; latestMid: string; text: string; scope?: 'live1212_invite' };

export interface InstagramShareReference {
  mediaId?: string;
  permalink?: string;
}

export interface NormalizedEvent {
  eventKey: string;
  eventType: IncomingEventType;
  igAccountId: string;
  igUserId: string;
  username?: string;
  conversationId?: string;
  metaMid?: string;
  replyToMid?: string;
  commentId?: string;
  mediaId?: string;
  textBody: string;
  isEcho: boolean;
  isStoryMention?: boolean;
  isAudioOnly?: boolean;
  isImageOnly?: boolean;
  isMediaOnly?: boolean;
  isLiveComment?: boolean;
  isProactiveCommentScan?: boolean;
  inboxFolder?: 'requests';
  adReferral?: boolean;
  instagramShares?: InstagramShareReference[];
  signedMetaWebhook?: boolean;
  directReview?: DirectReview;
  reviewedRecovery?: boolean;
  p0RecoveryMid?: string;
  p0RecoveryAt?: Date;
  occurredAt: Date;
  rawPayload: unknown;
}

export interface ConversationRecord {
  igUserId: string;
  conversationId?: string;
  username?: string;
  stage: ConversationStage;
  activeCampaign: string;
  entrySource?: string;
  lastInboundAt?: Date;
  lastOutboundAt?: Date;
  lastHumanOutboundAt?: Date;
  lastReadMid?: string;
  lastReadAt?: Date;
  humanPausedUntil?: Date;
  holdReason?: string;
  isBuyer: boolean;
  isExistingCreator: boolean;
  optOut: boolean;
  reentryCampaigns: string[];
  metadata: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface LedgerMessage {
  id?: number;
  igUserId: string;
  direction: MessageDirection;
  metaMid?: string;
  commentId?: string;
  stepName?: string;
  campaignCode?: string;
  bodyText: string;
  occurredAt: Date;
}

export interface SendIntentRecord {
  id?: number;
  idempotencyKey: string;
  igUserId: string;
  channel: SendChannel;
  stepName: string;
  campaignCode: string;
  offerVersion?: string;
  status: SendIntentStatus;
  metaMessageId?: string;
  renderedText: string;
  decisionSource: DecisionSource;
  blockReason?: string;
  errorDetail?: string;
  createdAt: Date;
  completedAt?: Date;
}

export interface OfferConfig {
  offerCode: string;
  version: string;
  active: boolean;
  boxes: number;
  sachets: number;
  listPriceBrl: number;
  priceBrl: number;
  couponCode: string;
  includesGlass: boolean;
  freeShipping: boolean;
  checkoutUrl: string;
  validUntilUtc: Date;
  lastYampiVerifiedAt?: Date;
  lastYampiOk: boolean;
}

export interface ScheduledFollowup {
  igUserId: string;
  stage: 'INVITE' | 'OFFER' | 'CHECKOUT' | 'DEFERRED_SOFT';
  slot?: 1 | 2 | 3;
  anchorMid?: string;
  inboundAt?: Date;
  campaignCode?: string;
  scheduledFor: Date;
  status: 'PENDING' | 'SENT' | 'CANCELLED' | 'HELD';
  cancelReason?: string;
}

export interface EngineJob {
  jobId: string;
  priority: QueuePriority;
  event: NormalizedEvent;
  enqueuedAtMs: number;
}

export interface AiDecisionResult {
  action:
    | 'NO_REPLY'
    | 'REPLY_ONLY'
    | 'SEND_INVITE'
    | 'SEND_OFFER'
    | 'SEND_LINK'
    | 'SEND_DOWNSELL'
    | 'SEND_DOWNSELL_LINK'
    | 'SEND_B2C_STORE'
    | 'PURCHASE_CONFIRMED'
    | 'HANDOFF_HUMAN';
  replyText?: string;
  reason: string;
  intentTag: string;
  estimatedCostBrl: number;
  provider: 'openai' | 'gemini' | 'anthropic' | 'fallback';
  model?: string;
  transientError?: boolean;
  errorDetail?: string;
}

export interface DiagnosticsSummary {
  hours: number;
  byOutcome: Array<{ outcomeStatus: string; outcomeReason: string; count: number }>;
  ignoredByReason: Record<string,number>;
  heldByReason: Record<string,number>;
  aiErrorsLast24h: number;
  failedIntentsLast24h: number;
  urgentHeldLast24h: number;
  expiredHumanPausesPending: number;
  orphanQueuedEvents: number;
}
