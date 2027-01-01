import { liveRequest, LIVE21_ALERT, LIVE21_END } from './services/live2112.ts';
import Fastify from 'fastify';
import { createHash } from 'node:crypto';
import { COMMENT_WINDOW_DAYS, HUMAN_PAUSE_MINUTES, isReviewedRitualComment } from './config/knowledge-base.ts';
import type { AppConfig } from './config/env.ts';
import type { EngineRepository } from './db/repository.ts';
import type { QueueDispatcher } from './queues/bullmq-manager.ts';
import type { AiBrain } from './services/ai-brain.ts';
import type { MediaCommentScanner } from './services/comment-scanner.ts';
import {
  isLive1212ApprovedInvite, isLive1212InviteOpen, isLive1212OfferActive, isLive1212OfferTrigger,
  LIVE1212_INVITE_PROOF_RETRY, LIVE1212_INVITE_SCOPE, LIVE1212_OFFER_ENDS, live1212InviteName, live1212Window,
  type Live1212Recipient, type Live1212Runner, type Live1212Store,
} from './services/live1212.ts';
import {
  type MetaClient,
  parseMetaWebhookPayload,
  verifyMetaWebhookSignature,
} from './services/meta-client.ts';
import type { AlertTransport } from './services/ops-alerts.ts';
import { P0_DIRECT_SCOPE, P0_REVIEW_RETRY, p0ReviewKey } from './services/p0-direct-recovery.ts';
import { isStory14DiasEntryWindow } from './services/story-promo-14dias.ts';
import type { HunterStatusSnapshot } from './services/followup-hunter.ts';
import type { DirectReview, NormalizedEvent } from './types.ts';

export function buildServer(deps: {
  config: AppConfig;
  repo: EngineRepository;
  queue: QueueDispatcher;
  ai?: AiBrain;
  meta?: MetaClient;
  commentScanner?: MediaCommentScanner;
  alertTransport?: AlertTransport;
  healthcheckDb?: () => Promise<boolean>;
  creatorShippingBridgeReady?: () => Promise<boolean>;
  live21?: { report: () => Promise<unknown> };
  live1212?: { store: Live1212Store; runner: Live1212Runner; clock?: () => Date };
  hunterStatus?: () => HunterStatusSnapshot;
}) {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
  });

  // Preserva o rawBody para validação criptográfica X-Hub-Signature-256 da Meta
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (req, body: Buffer, done) => {
      (req as any).rawBody = body;
      try {
        const json = body.length > 0 ? JSON.parse(body.toString('utf8')) : {};
        done(null, json);
      } catch (err: any) {
        done(err, undefined);
      }
    },
  );

  // 1. Healthcheck para Railway e monitoramento 24/7
  app.get('/health', async (_req, reply) => {
    const [dbOk,queues,creatorShippingBridgeReady] = await Promise.all([
      deps.healthcheckDb ? deps.healthcheckDb() : true,
      deps.queue.getQueueCounts(),
      deps.creatorShippingBridgeReady?.().catch(() => false) ?? false,
    ]);
    return reply.code(dbOk ? 200 : 503).send({
      ok: dbOk,
      service: 'follow-ig-engine',
      revision: process.env.RAILWAY_GIT_COMMIT_SHA,
      directPolicy: 'current-reply-20261206',
      directConversionPolicy: 'anchored-followups-v2-20261219',
      commercialEntryPolicy: 'instagram-inbound-20261219',
      commercialRecoveryEnabled: deps.config.engineMode === 'LIVE' && deps.config.runWorkerInProcess,
      storyMentionPolicy: 'manual-review',
      creatorAutomationPolicy: 'manual-only-20261209',
      creatorRadarPolicy: 'shared-postgres-spec06',
      creatorShippingBridgeReady,
      productLabelPolicy: 'strawberry-lychee-20261211',
      doubtPromptPolicy: 'disabled-20261209',
      directReviewPolicy: 'native-history-revalidation',
      ritualCommentReviewPolicy: 'verified-comment-profile-and-native-history',
      live2112Policy: 'private-2000-v7-20261221',
      storyEmoji2312Policy: 'story-emoji-garrafa28-20261223',
      story14DiasPolicy: 'story-14dias-99pix-20261226',
      story14DiasActive: deps.config.engineMode === 'LIVE' && isStory14DiasEntryWindow(new Date()),
      checkoutFollowupPolicy: 'verified-yampi-name-and-native-history-20270101',
      downsellValidUntil: '2027-10-19',
      autonomousFollowupHunter: deps.hunterStatus ? deps.hunterStatus() : { enabled: false, intervalMinutes: 5, totalHunted: 0 },
      live2112ReminderAt: new Date(LIVE21_ALERT),
      live2112EndsAt: new Date(LIVE21_END),
      live2112Worker: Boolean(deps.live21) && deps.config.engineMode === 'LIVE' && deps.config.runWorkerInProcess,
      live1212InvitePolicy: 'reviewed-followup-20261212',
      live1212InviteRecoveryPolicy: 'verified-held-proof-v2-20261212',
      live1212ConsentPolicy: 'native-reply-chain-v2-20261212',
      live1212OfferPolicy: 'keyword-live-all-channels-20261212',
      live1212OfferActive: deps.config.engineMode === 'LIVE' && Boolean(deps.config.metaAppSecret) &&
        isLive1212OfferActive(new Date()),
      live1212OfferEndsAt: LIVE1212_OFFER_ENDS,
      reelSharePolicy: 'verified-follow-media-20261211',
      aiRecoveryPolicy: 'bullmq-retry-and-auto-resume-20261209',
      humanPauseMinutes: HUMAN_PAUSE_MINUTES,
      debounceMs: deps.config.dmDebounceMs,
      mode: deps.config.engineMode,
      aiProvider: deps.config.aiProvider,
      queues,
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Verificação inicial do Webhook da Meta (GET)
  app.get('/webhook/meta', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const mode = q['hub.mode'];
    const token = q['hub.verify_token'];
    const challenge = q['hub.challenge'];

    if (mode === 'subscribe' && token && token === deps.config.metaVerifyToken) {
      return reply.code(200).type('text/plain').send(challenge || '');
    }
    return reply.code(403).send({ error: 'verify_token_mismatch' });
  });

  // 3. Ingestão ultra-rápida do Webhook oficial da Meta (POST < 150ms)
  app.post('/webhook/meta', async (req, reply) => {
    const rawBody: Buffer = (req as any).rawBody || Buffer.from('');
    const signature = req.headers['x-hub-signature-256'] as string | undefined;

    if (deps.config.metaAppSecret) {
      const valid = verifyMetaWebhookSignature(rawBody, signature, deps.config.metaAppSecret);
      if (!valid) {
        req.log.warn('Assinatura X-Hub-Signature-256 inválida rejeitada.');
        return reply.code(401).send({ error: 'invalid_signature' });
      }
    }

    const events = parseMetaWebhookPayload(req.body);
    let inserted = 0;
    let duplicates = 0;

    for (const ev of events) {
      const liveKeyword = isLive1212OfferTrigger(ev.textBody) || liveRequest(ev.textBody);
      if (ev.isLiveComment && (!liveKeyword || !isLive1212OfferActive(ev.occurredAt))) continue;
      if (liveKeyword && (ev.eventType === 'dm_inbound' || ev.eventType === 'story_reply') &&
          String((ev.rawPayload as { recipient?: { id?: unknown } }).recipient?.id ?? '') !== ev.igAccountId) continue;
      if (ev.eventType === 'reel_share' || ev.eventType === 'comment' || liveKeyword || ev.inboxFolder || ev.adReferral ||
          (!ev.isEcho && ['dm_inbound','story_reply'].includes(ev.eventType) &&
            String((ev.rawPayload as { recipient?: { id?: unknown } }).recipient?.id ?? '') === ev.igAccountId)) {
        ev.signedMetaWebhook = Boolean(deps.config.metaAppSecret);
        ev.rawPayload = { ...ev.rawPayload as object, signedMetaWebhook: ev.signedMetaWebhook, inboxFolder: ev.inboxFolder, adReferral: ev.adReferral };
      }
      const res = await deps.repo.recordRawEventIfNew(ev);
      if (!res.inserted) {
        duplicates += 1;
        continue;
      }
      inserted += 1;
      await deps.queue.enqueueEvent(ev);
    }

    return reply.code(200).send({
      ok: true,
      received: events.length,
      enqueued: inserted,
      duplicates,
    });
  });

  // 4. API protegida para o Dashboard atual da Follow (follownutrition.com.br/dash)
  app.addHook('preHandler', async (req, reply) => {
    if (!req.url.startsWith('/api/dashboard')) return;
    const key = req.headers['x-dashboard-key'] as string | undefined;
    if (!deps.config.dashboardApiKey || key !== deps.config.dashboardApiKey) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
  });

  app.get('/api/dashboard/status', async () => {
    const [metrics, queues] = await Promise.all([
      deps.repo.getDashboardMetrics(),
      deps.queue.getQueueCounts(),
    ]);
    return {
      mode: deps.config.engineMode,
      aiProvider: deps.config.aiProvider,
      aiMonthlyBudgetBrl: deps.config.aiMonthlyBudgetBrl,
      queues,
      metrics,
      updatedAt: new Date().toISOString(),
    };
  });

  app.get('/api/dashboard/learning-digest',async (_req,reply)=>{
    reply.header('Cache-Control','no-store');
    const to=new Date();
    const from=new Date(to.getTime()-7*24*60*60_000);
    if (!deps.repo.learningDigest) return reply.code(503).send({error:'learning_digest_unavailable'});
    return deps.repo.learningDigest(from,to);
  });

  app.get('/api/dashboard/held', async () => {
    const items = await deps.repo.getHeldCases(50);
    return { count: items.length, items };
  });

  app.get('/api/dashboard/diagnostics', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const requested = Number(q.hours ?? 24);
    const hours = Number.isInteger(requested) ? Math.min(Math.max(requested,1),168) : 24;
    if (!deps.repo.getDiagnosticsSummary) {
      return { ok: false, error: 'diagnostics_unavailable' };
    }
    const summary = await deps.repo.getDiagnosticsSummary(hours);
    return { ok: true, ...summary, updatedAt: new Date().toISOString() };
  });

  app.get('/api/dashboard/p0-direct-recovery', async (_req,reply) => {
    reply.header('Cache-Control','no-store');
    if (!deps.repo.listP0RecoveryCandidates) return reply.code(503).send({error:'p0_recovery_unavailable'});
    return { items: await deps.repo.listP0RecoveryCandidates(deps.config.igUserId,new Date(),200) };
  });

  app.post('/api/dashboard/release-hold', async (req, reply) => {
    if (!deps.repo.releaseHold) {
      return reply.code(503).send({ ok: false, error: 'release_hold_unavailable' });
    }
    const body = (req.body || {}) as { igUserId?: unknown };
    const igUserId = typeof body.igUserId === 'string' ? body.igUserId.trim() : '';
    if (!/^\d{6,30}$/.test(igUserId)) {
      return reply.code(400).send({ ok: false, error: 'invalid_ig_user_id' });
    }
    const res = await deps.repo.releaseHold(igUserId);
    if (!res.ok) {
      return reply.code(409).send(res);
    }
    return res;
  });

  app.get('/api/dashboard/offers', async () => {
    const [standard, natal, downsell] = await Promise.all([
      deps.repo.getOffer('STANDARD229'),
      deps.repo.getOffer('NATAL229'),
      deps.repo.getOffer('DOWNSELL119'),
    ]);
    return { offers: [standard, natal, downsell].filter(Boolean) };
  });

  app.get('/api/dashboard/recent-intents', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const limit = Math.min(Math.max(Number(q.limit || 30), 1), 100);
    const intents = await deps.repo.getRecentIntents(limit);
    return {
      count: intents.length,
      items: intents.map((i) => ({
        id: i.id,
        channel: i.channel,
        stepName: i.stepName,
        campaignCode: i.campaignCode,
        offerVersion: i.offerVersion,
        status: i.status,
        decisionSource: i.decisionSource,
        metaMessageId: i.metaMessageId,
        blockReason: i.blockReason,
        preview: i.renderedText.slice(0, 140),
        createdAt: i.createdAt,
        completedAt: i.completedAt,
      })),
    };
  });

  app.post('/api/dashboard/test-ai', async (req, reply) => {
    if (!deps.ai) {
      return reply.code(503).send({ ok: false, error: 'ai_not_wired' });
    }
    const body = (req.body || {}) as { text?: string; stage?: string };
    const now = new Date();
    const result = await deps.ai.decide({
      conversation: {
        igUserId: 'synthetic_probe',
        stage: (body.stage as any) || 'WAIT_INTEREST',
        activeCampaign: 'RITUAL28',
        entrySource: 'dm_organic',
        isBuyer: false,
        isExistingCreator: false,
        optOut: false,
        reentryCampaigns: [],
        metadata: {},
        createdAt: now,
        updatedAt: now,
      },
      recentMessages: [],
      incomingText: body.text || 'Qual é o sabor do HydroGlow e como funciona a parceria?',
    });
    return { ok: result.provider !== 'fallback', result };
  });

  app.post('/api/dashboard/test-alert', async (_req, reply) => {
    if (!deps.alertTransport || !deps.alertTransport.isConfigured()) {
      return reply.code(503).send({ ok: false, error: 'alert_transport_not_configured' });
    }
    const res = await deps.alertTransport.send(
      `✅ [Follow IG Engine] Alertas 24/7 conectados com sucesso! Motor em modo ${deps.config.engineMode} com IA ${deps.config.aiProvider}.`,
    );
    return { ok: res.ok, detail: res.detail };
  });

  // Ação 1 + 3: Resgate seguro de leads elegíveis em OFFER_SENT e WAIT_INTEREST (dentro da janela 24h)
  app.post('/api/dashboard/backfill-followups', async (req) => {
    const body = (req.body || {}) as { dryRun?: boolean };
    const dryRun = body.dryRun !== false;
    const result = await deps.repo.backfillEligibleFollowups(new Date(), dryRun);
    return { ok: true, dryRun, ...result };
  });

  app.post('/api/dashboard/reviewed-direct', async (req, reply) => {
    const entries = (req.body as { entries?: unknown[] } | undefined)?.entries;
    if (!Array.isArray(entries) || !entries.length || entries.length > 30) {
      return reply.code(400).send({ error: 'expected_1_to_30_reviews' });
    }
    const reviews: NormalizedEvent[] = [];
    const reviewedAt = deps.live1212?.clock?.() ?? new Date();
    const scopedUsers = new Set<string>();
    const reviewedUsers = new Set<string>();
    for (const value of entries) {
      const item = value as { igUserId?: unknown; latestMid?: unknown; action?: unknown; text?: unknown; retryToken?: unknown; scope?: unknown } | null;
      const liveInvite = item?.scope === LIVE1212_INVITE_SCOPE && item.action === 'followup';
      const p0 = item?.scope === P0_DIRECT_SCOPE && item.action === 'resume';
      if (!item || typeof item.igUserId !== 'string' || !/^\d{6,30}$/.test(item.igUserId) ||
          typeof item.latestMid !== 'string' || !/^[a-z\d_=.+:/-]{8,450}$/i.test(item.latestMid) ||
          (item.action !== 'resume' && item.action !== 'reply' && item.action !== 'followup') ||
          (item.scope !== undefined && !liveInvite && !p0 && (item.scope !== 'reel_share' || item.action !== 'resume')) ||
          (item.action !== 'resume' && (typeof item.text !== 'string' || !item.text.trim() || item.text.length > 700)) ||
          (item.retryToken !== undefined && (typeof item.retryToken !== 'string' || !/^[a-z0-9_-]{1,24}$/i.test(item.retryToken)))) {
        return reply.code(400).send({ error: 'invalid_review' });
      }
      if (p0 && ((item.retryToken !== undefined && item.retryToken !== P0_REVIEW_RETRY) ||
          reviewedUsers.has(item.igUserId) || deps.config.engineMode !== 'LIVE')) {
        return reply.code(400).send({error:'invalid_p0_recovery'});
      }
      if (p0 && item.retryToken === P0_REVIEW_RETRY) {
        const original = createHash('sha256').update(`${item.igUserId}:${item.latestMid}:resume:scope=${P0_DIRECT_SCOPE}`).digest('hex').slice(0,28);
        if (!await deps.repo.canRetryP0DirectReview?.(`reviewed-direct:${original}`,item.igUserId,item.latestMid)) {
          return reply.code(409).send({error:'p0_retry_unproven'});
        }
      }
      if (liveInvite) {
        if (!isLive1212InviteOpen(reviewedAt)) return reply.code(410).send({ error: 'live1212_invite_closed' });
        if ((item.retryToken !== undefined && item.retryToken !== LIVE1212_INVITE_PROOF_RETRY) ||
            !isLive1212ApprovedInvite((item.text as string).trim()) || reviewedUsers.has(item.igUserId)) {
          return reply.code(400).send({ error: 'invalid_live1212_invite' });
        }
        scopedUsers.add(item.igUserId);
      } else if (scopedUsers.has(item.igUserId)) {
        return reply.code(400).send({ error: 'invalid_live1212_invite' });
      }
      reviewedUsers.add(item.igUserId);
      const directReview: DirectReview = item.action === 'resume'
        ? { action: item.action, latestMid: item.latestMid, ...(p0 ? {scope:P0_DIRECT_SCOPE} : {}) }
        : liveInvite ? { action: 'followup', scope: LIVE1212_INVITE_SCOPE, latestMid: item.latestMid, text: (item.text as string).trim() }
        : { action: item.action, latestMid: item.latestMid, text: (item.text as string).trim() };
      const baseKey = `${item.igUserId}:${LIVE1212_INVITE_SCOPE}:20261212`;
      const recovery = liveInvite && item.retryToken === LIVE1212_INVITE_PROOF_RETRY;
      if (recovery) {
        const original = createHash('sha256').update(baseKey).digest('hex').slice(0, 28);
        if (!await deps.repo.canRetryLive1212Invite?.(`reviewed-direct:${original}`, item.igUserId, item.latestMid, (item.text as string).trim())) {
          return reply.code(409).send({ error: 'live1212_invite_retry_unproven' });
        }
      }
      const hashSource = liveInvite ? (recovery ? `${baseKey}:${LIVE1212_INVITE_PROOF_RETRY}` : baseKey)
        : `${item.igUserId}:${item.latestMid}:${item.action}${item.retryToken ? `:${item.retryToken}` : ''}${item.scope ? ':scope='+item.scope : ''}`;
      const key = createHash('sha256').update(hashSource).digest('hex').slice(0, 28);
      reviews.push({
        eventKey: p0 && !item.retryToken ? p0ReviewKey(item.igUserId, item.latestMid) : `reviewed-direct:${key}`, eventType: item.scope === 'reel_share' ? 'reel_share' : 'dm_inbound',
        igAccountId: deps.config.igUserId,
        igUserId: item.igUserId, textBody: '', isEcho: false, occurredAt: reviewedAt,
        rawPayload: { reviewAction: directReview.action, ...(liveInvite || p0 ? { directReview } : {}) }, directReview,
      });
    }
    const jobs: string[] = [];
    for (const event of reviews) {
      const recorded = await deps.repo.recordRawEventIfNew(event);
      const review = event.directReview;
      const scope = review && 'scope' in review ? review.scope : undefined;
      // O reconciliador recupera o primeiro payload gravado para este escopo.
      if (recorded.inserted || (scope !== LIVE1212_INVITE_SCOPE && scope !== P0_DIRECT_SCOPE)) {
        await deps.queue.enqueueEvent(event);
      }
      jobs.push(event.eventKey);
    }
    return { queued: jobs.length, jobs };
  });

  app.post('/api/dashboard/reviewed-direct/status', async (req, reply) => {
    const jobs = (req.body as { jobs?: unknown[] } | undefined)?.jobs;
    if (!Array.isArray(jobs) || jobs.length > 100 ||
        jobs.some((j) => typeof j !== 'string' || !/^reviewed-direct:[a-f0-9]{28}$/.test(j))) {
      return reply.code(400).send({ error: 'invalid_review_keys' });
    }
    return { items: await deps.repo.getReviewedOutcomes(jobs as string[]) };
  });

  app.post('/api/dashboard/reviewed-ritual-comments', async (req, reply) => {
    const body = req.body as { commentIds?: unknown[]; retryProfile?: boolean } | undefined;
    const ids = body?.commentIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 30 ||
        ids.some(id => typeof id !== 'string' || !/^\d{6,30}$/.test(id))) {
      return reply.code(400).send({ error: 'expected_1_to_30_comment_ids' });
    }
    if (deps.config.engineMode !== 'LIVE' || !deps.meta?.fetchReviewedRitualComment) {
      return reply.code(503).send({ error: 'comment_recovery_unavailable' });
    }
    const retryProfile = body?.retryProfile === true;
    const previous = retryProfile ? await deps.repo.getRitualCommentOutcomes?.(ids as string[]) : undefined;
    const items = [];
    for (const id of new Set(ids as string[])) {
      const key = `reviewed-ritual-comment:${id}`;
      if (retryProfile && !previous?.some(row => row.key === key && !row.privateReceipt && !row.publicReceipt &&
          ['creator_profile_unavailable', 'creator_profile_unavailable_exhausted'].includes(row.reason ?? ''))) {
        items.push({ id, status: 'profile_retry_unproven' });
        continue;
      }
      const comment = await deps.meta.fetchReviewedRitualComment(id);
      if (!comment || !isReviewedRitualComment(comment.text)) {
        items.push({ id, status: 'comment_or_intent_unproven' });
        continue;
      }
      const occurredAt = new Date(comment.timestamp);
      const age = Date.now() - occurredAt.getTime();
      if (!Number.isFinite(age) || age < 0 || age > COMMENT_WINDOW_DAYS * 86_400_000) {
        items.push({ id, status: 'native_window_expired' });
        continue;
      }
      const event: NormalizedEvent = {
        eventKey: retryProfile ? `${key}:profile` : key, eventType: 'comment', igAccountId: deps.config.igUserId,
        igUserId: comment.fromId, username: comment.username, commentId: id, mediaId: comment.mediaId,
        textBody: comment.text, isEcho: false, occurredAt,
        rawPayload: { source: 'reviewed_ritual_comment', value: { from: { username: comment.username } } },
      };
      const result = await deps.repo.recordRawEventIfNew(event);
      if (result.inserted) await deps.queue.enqueueEvent(event);
      items.push({ id, status: result.inserted ? 'queued' : 'already_recorded' });
    }
    return { items };
  });

  app.post('/api/dashboard/reviewed-ritual-comments/status', async (req, reply) => {
    const ids = (req.body as { commentIds?: unknown[] } | undefined)?.commentIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100 ||
        ids.some(id => typeof id !== 'string' || !/^\d{6,30}$/.test(id))) {
      return reply.code(400).send({ error: 'expected_1_to_100_comment_ids' });
    }
    if (!deps.repo.getRitualCommentOutcomes) {
      return reply.code(503).send({ error: 'comment_outcomes_unavailable' });
    }
    return { items: await deps.repo.getRitualCommentOutcomes(ids as string[]) };
  });

  app.get('/api/dashboard/live2112', async (_req,reply) => {
    reply.header('Cache-Control','no-store');
    if (!deps.live21) return reply.code(503).send({error:'unavailable'});
    return deps.live21.report();
  });
  const live = deps.live1212;
  if (live) {
    const now = () => live.clock?.() ?? new Date();
    app.get('/api/dashboard/live1212', async () => live.runner.status());
    app.post('/api/dashboard/live1212', async (req, reply) => {
      if (live1212Window(now()) === 'expired') return reply.code(410).send({ error: 'live1212_expired' });
      const entries = (req.body as { entries?: unknown } | undefined)?.entries;
      if (!Array.isArray(entries) || entries.length < 1 || entries.length > 30) {
        return reply.code(400).send({ error: 'expected_1_to_30_live1212_entries' });
      }
      const parsed: Live1212Recipient[] = [];
      for (const value of entries) {
        const item = value as Partial<Live1212Recipient> | null;
        if (!item || typeof item.igUserId !== 'string' || !/^\d{6,30}$/.test(item.igUserId) ||
            typeof item.inviteMid !== 'string' || !/^[a-z\d_=.+:/-]{8,450}$/i.test(item.inviteMid) ||
            typeof item.inviteText !== 'string' || item.inviteText.length > 700 || !live1212InviteName(item.inviteText)) {
          return reply.code(400).send({ error: 'invalid_live1212_entry' });
        }
        parsed.push({ igUserId: item.igUserId, inviteMid: item.inviteMid, inviteText: item.inviteText });
      }
      if (new Set(parsed.map((item) => item.igUserId)).size !== parsed.length ||
          new Set(parsed.map((item) => item.inviteMid)).size !== parsed.length) {
        return reply.code(400).send({ error: 'duplicate_live1212_entry' });
      }
      const inserted = await live.store.stageLive1212(parsed);
      if (inserted < 0) return reply.code(409).send({ error: 'conflicting_live1212_entry' });
      return { inserted, alreadyStaged: parsed.length - inserted, window: live1212Window(now()) };
    });
    app.post('/api/dashboard/live1212/signal', async (req, reply) => {
      const active = (req.body as { active?: unknown } | undefined)?.active;
      if (typeof active !== 'boolean') return reply.code(400).send({ error: 'expected_live1212_active_boolean' });
      const observedAt = now();
      if (live1212Window(observedAt) !== 'opening') return reply.code(409).send({ error: 'outside_live1212_opening' });
      await live.store.setLive1212Signal(active ? observedAt : null);
      return { recorded: true, active, observedAt };
    });
  }

  // Ação 2: Lista vídeos/posts recentes da conta oficial + Caça-Comentários (janela 7 dias)
  app.get('/api/dashboard/recent-media', async (_req, reply) => {
    if (!deps.meta?.fetchRecentOwnMedia) {
      return reply.code(503).send({ ok: false, error: 'meta_media_unavailable' });
    }
    const items = await deps.meta.fetchRecentOwnMedia(12);
    return { ok: true, count: items.length, items };
  });

  app.post('/api/dashboard/scan-media', async (req, reply) => {
    if (!deps.commentScanner) {
      return reply.code(503).send({ ok: false, error: 'comment_scanner_unavailable' });
    }
    const body = (req.body || {}) as { mediaId?: string; dryRun?: boolean; maxEnqueue?: number };
    const mediaId = String(body.mediaId || '').trim();
    if (!mediaId) {
      return reply.code(400).send({ ok: false, error: 'mediaId_required' });
    }
    const res = await deps.commentScanner.scanMedia({
      mediaId,
      dryRun: body.dryRun !== false,
      maxEnqueue: body.maxEnqueue ?? 50,
    });
    return { ok: true, ...res };
  });

  return app;
}
