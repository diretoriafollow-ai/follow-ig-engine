import Fastify from 'fastify';
import type { AppConfig } from './config/env.ts';
import type { EngineRepository } from './db/repository.ts';
import type { QueueDispatcher } from './queues/bullmq-manager.ts';
import type { AiBrain } from './services/ai-brain.ts';
import type { MediaCommentScanner } from './services/comment-scanner.ts';
import {
  type MetaClient,
  parseMetaWebhookPayload,
  verifyMetaWebhookSignature,
} from './services/meta-client.ts';
import type { AlertTransport } from './services/ops-alerts.ts';

export function buildServer(deps: {
  config: AppConfig;
  repo: EngineRepository;
  queue: QueueDispatcher;
  ai?: AiBrain;
  meta?: MetaClient;
  commentScanner?: MediaCommentScanner;
  alertTransport?: AlertTransport;
  healthcheckDb?: () => Promise<boolean>;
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
    const dbOk = deps.healthcheckDb ? await deps.healthcheckDb() : true;
    const queues = await deps.queue.getQueueCounts();
    return reply.code(dbOk ? 200 : 503).send({
      ok: dbOk,
      service: 'follow-ig-engine',
      revision: process.env.RAILWAY_GIT_COMMIT_SHA,
      directPolicy: 'current-reply-20261206',
      storyMentionPolicy: 'manual-review',
      doubtPromptPolicy: 'explicit-unspecified-only',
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

  app.get('/api/dashboard/held', async () => {
    const items = await deps.repo.getHeldCases(50);
    return { count: items.length, items };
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
