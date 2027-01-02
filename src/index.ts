import { Live21Runner } from './services/live2112-runner.ts';
import { loadConfig } from './config/env.ts';
import { PostgresRepository } from './db/postgres-repository.ts';
import { BullMqManager } from './queues/bullmq-manager.ts';
import { buildServer } from './server.ts';
import { PluggableAiBrain } from './services/ai-brain.ts';
import { MediaCommentScanner } from './services/comment-scanner.ts';
import { FollowupRunner } from './services/followup-runner.ts';
import { AutonomousFollowupHunter } from './services/followup-hunter.ts';
import { FunnelEngine } from './services/funnel-engine.ts';
import { LIVE1212_OPENS, Live1212Runner, live1212Window } from './services/live1212.ts';
import { MetaGraphClient } from './services/meta-client.ts';
import { OpsAlertMonitor, OpsAlertTransport } from './services/ops-alerts.ts';
import { queueCommercialRecovery } from './services/p0-direct-recovery.ts';
import { HumanPauseResumer } from './services/pause-resumer.ts';
import { YampiReadOnlyClient } from './services/yampi-client.ts';

async function main() {
  const config = loadConfig();

  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL é obrigatória para iniciar o follow-ig-engine.');
  }
  if (!config.redisUrl) {
    throw new Error('REDIS_URL é obrigatória para iniciar o follow-ig-engine.');
  }

  console.log(
    `[boot] Iniciando follow-ig-engine | modo=${config.engineMode} | ia=${config.aiProvider}`,
  );

  const repo = new PostgresRepository(config.databaseUrl);
  await repo.migrate();
  console.log('[boot] PostgreSQL conectado e migrações verificadas.');

  const queue = new BullMqManager(config);
  const meta = new MetaGraphClient({
    graphVersion: config.metaGraphVersion,
    accessToken: config.igAccessToken,
    igUserId: config.igUserId,
  });
  const alertTransport = new OpsAlertTransport(config);
  const alertMonitor = new OpsAlertMonitor({ config, repo, queue, transport: alertTransport });

  const tokenCheck = await meta.verifyTokenIdentity();
  if (tokenCheck.ok) {
    console.log(
      `[boot] Meta IG token OK: @${tokenCheck.username || 'unknown'} (id=${tokenCheck.userId || 'n/a'})`,
    );
  } else {
    console.warn(`[boot] Meta IG token alerta: ${tokenCheck.error}`);
    await alertMonitor.sendAlert(
      'meta_token_boot',
      `🛑 [Follow IG Engine] Alerta no boot: falha ao validar IG_ACCESS_TOKEN (${tokenCheck.error}).`,
    );
  }
  const ai = new PluggableAiBrain(config, repo);
  const engine = new FunnelEngine({ config, repo, meta, ai });
  const withLock = <T>(igUserId: string, fn: () => Promise<T>) => queue.withConversationLock(igUserId, fn);
  const live1212 = new Live1212Runner({
    store: repo, meta, withLock, enabled: config.runWorkerInProcess && config.engineMode === 'LIVE',
    send: (entry, clock, live) => engine.sendLive1212Reminder(entry, clock, live),
  });

  const live21=new Live21Runner({account:config.igUserId,repo,queue,meta,
    pending:()=>repo.pendingLive21(),send:entry=>engine.sendLive21Reminder(entry)});

  const yampi = new YampiReadOnlyClient({
    alias: config.yampiAlias,
    token: config.yampiToken,
    secretKey: config.yampiSecretKey,
  });

  let followupTimer: NodeJS.Timeout | undefined;
  let hunterTimer: NodeJS.Timeout | undefined;
  let hunterInitialTimer: NodeJS.Timeout | undefined;
  let orphanReconcileTimer: NodeJS.Timeout | undefined;
  let commercialRecoveryTimer: NodeJS.Timeout | undefined;
  let live1212Opening: NodeJS.Timeout | undefined;
  let live1212Timer: NodeJS.Timeout | undefined;
  const followupHunter = new AutonomousFollowupHunter({ config, repo, intervalMinutes: 5 });
  const PURCHASE_CHECK_REGEX =
    /\b(comprei|paguei|fechei|conclui|conclu[ií]|fiz o pedido|pedido feito|ja paguei|j[aá] paguei|ja comprei|j[aá] comprei|finalizei a compra|acabei de comprar|acabei de pagar|fiz o pix)\b/i;

  if (config.runWorkerInProcess) {
    queue.startWorkers(engine, repo);
    console.log(
      `[boot] Workers BullMQ ativos (P1=${config.metaDmConcurrency} concorrência | P3=${config.metaCommentPrivateReplyMaxPerHour}/h | debounce=${config.dmDebounceMs}ms).`,
    );

    const followupRunner = new FollowupRunner({config,repo,meta,withLock,refreshBuyer:async(id,_since,latestMid)=>{
      if (await repo.isConfirmedBuyer(id) || await repo.live1212SharedPurchase(id)) return true;
      const linked=await repo.linkedCheckoutOrders(id);
      if (linked && linked.length > 0) {
        const paid=await yampi.checkRecentPaidByInstagram(id,linked);
        if (paid!==false) return paid;
      }
      // Para leads orgânicos do Direct sem vínculo de pedido prévio, valida contra compradores Yampi por nome de perfil + histórico nativo Meta.
      const conv = await repo.getConversation(id);
      const profileName = (typeof conv?.metadata?.fullName === 'string' && conv.metadata.fullName)
        || (await meta.fetchUserFirstName?.(id));
      if (profileName) {
        const paidByName = await yampi.isPaidByProfileName(profileName);
        if (paidByName === true) return true;
      }
      const h=await meta.fetchDirectHistory(id,4);
      if (!h?.[0] || h[0].id!==latestMid || h[0].fromId!==config.igUserId) return;
      const userMentionedPurchase = h.some(
        (m) => m.fromId === id && PURCHASE_CHECK_REGEX.test(m.text) && !/\?|\bn[aã]o\b/i.test(m.text),
      );
      if (userMentionedPurchase) return true;
      if (linked && linked.length > 0) {
        const fresh=await repo.linkedCheckoutOrders(id);
        if (!fresh || fresh.length!==linked.length || fresh.some(order=>!linked.includes(order))) return;
      }
      return await repo.isConfirmedBuyer(id) || await repo.live1212SharedPurchase(id);
    }});
    const pauseResumer = new HumanPauseResumer({ config, repo, meta, engine, withLock });

    if (config.engineMode === 'LIVE' && live1212Window(new Date()) !== 'expired') {
      const tick = () => {
        if (live1212Window(new Date()) === 'expired') {
          clearInterval(live1212Timer);
          return;
        }
        void live1212.runOnce().catch(() => console.error('[live1212] falha na rodada'));
      };
      live1212Opening = setTimeout(() => {
        live1212Timer = setInterval(tick, 8_000);
        tick();
      }, Math.max(0, LIVE1212_OPENS.getTime() - Date.now()));
    }

    followupTimer = setInterval(async () => {
      try {
        const res = await followupRunner.runOnce();
        if (res.checked > 0) {
          console.log(
            `[followup] checked=${res.checked} sent=${res.sent} cancelled=${res.cancelled}`,
          );
        }
      } catch (err: any) {
        console.error('[followup] erro:', err?.message || err);
      }
      try {
        const pr = await pauseResumer.runOnce();
        if (pr.checked > 0) {
          console.log(
            `[pause-resume] checked=${pr.checked} resumed=${pr.resumed} skipped=${pr.skipped}`,
          );
        }
      } catch (err: any) {
        console.error('[pause-resume] erro:', err?.message || err);
      }
    }, 60_000);

    if (config.engineMode === 'LIVE') {
      if (config.metaAppSecret) live21.start();
      const runHunter = async () => {
        try {
          const h = await followupHunter.runOnce(new Date(), false);
          if (h.scheduled > 0 || h.unheldCheckout > 0) {
            console.log(
              `[followup-hunter] scheduled=${h.scheduled} unheldCheckout=${h.unheldCheckout} (checkout=${h.checkoutEligible} offer=${h.offerEligible} invite=${h.inviteEligible})`,
            );
          }
        } catch (err: any) {
          console.error('[followup-hunter] erro:', err?.message || err);
        }
      };
      hunterInitialTimer = setTimeout(() => void runHunter(), 15_000);
      hunterTimer = setInterval(() => void runHunter(), 5 * 60_000);

      commercialRecoveryTimer = setInterval(async () => {
        try {
          const queued = await queueCommercialRecovery(repo, queue, config.igUserId);
          if (queued) console.log(`[commercial-recovery] queued=${queued}`);
        } catch {
          console.error('[commercial-recovery] falha na rodada');
        }
      }, 5 * 60_000);
    }

    // Reconciliador leve: se o Redis oscilar entre recordRawEventIfNew e enqueueEvent, recupera eventos órfãos.
    orphanReconcileTimer = setInterval(async () => {
      try {
        const orphans = await repo.getOrphanQueuedEvents(120, 20, 25);
        for (const ev of orphans) {
          await queue.enqueueEvent(ev);
        }
        if (orphans.length > 0) {
          console.warn(`[reconcile] re-enfileirados ${orphans.length} evento(s) QUEUED órfão(s).`);
        }
      } catch (err: any) {
        console.error('[reconcile] erro:', err?.message || err);
      }
    }, 2 * 60_000);
  }

  // Sincronização somente leitura da Yampi a cada 5 minutos (compradores pagos + validade de cupom)


  let yampiTimer: NodeJS.Timeout | undefined;
  if (yampi.isConfigured()) {
    const runYampiSync = async () => {
      try {
        const res = await yampi.syncPaidBuyers(repo, 2);
        const [bundleTeamFollow, ritual2] = await Promise.all([
          yampi.verifyBundleActive(337152),
          yampi.verifyCouponActive('RITUAL2'),
        ]);
        const endOf2027 = new Date('2028-01-01T02:59:59Z');
        const std = await repo.getOffer('STANDARD229');
        if (std) {
          std.lastYampiVerifiedAt = new Date();
          std.lastYampiOk = bundleTeamFollow.ok;
          if (std.validUntilUtc < endOf2027) std.validUntilUtc = endOf2027;
          await repo.upsertOffer(std);
        }
        const nat = await repo.getOffer('NATAL229');
        if (nat) {
          nat.lastYampiVerifiedAt = new Date();
          nat.lastYampiOk = bundleTeamFollow.ok;
          if (nat.validUntilUtc < endOf2027) nat.validUntilUtc = endOf2027;
          await repo.upsertOffer(nat);
        }
        const ds = await repo.getOffer('DOWNSELL119');
        if (ds) {
          ds.lastYampiVerifiedAt = new Date();
          ds.lastYampiOk = ritual2.ok;
          if (ds.validUntilUtc < endOf2027) ds.validUntilUtc = endOf2027;
          await repo.upsertOffer(ds);
        }
        console.log(
          `[yampi-sync] synced=${res.synced} | BUNDLE337152=${bundleTeamFollow.ok ? 'OK' : bundleTeamFollow.reason} | RITUAL2=${ritual2.ok ? 'OK' : ritual2.reason}`,
        );
      } catch (err: any) {
        console.error('[yampi-sync] erro:', err?.message || err);
      }
    };
    void runYampiSync();
    yampiTimer = setInterval(() => void runYampiSync(), 5 * 60_000);
  }

  const alertTimer = setInterval(async () => {
    try {
      const res = await alertMonitor.checkAndNotify();
      if (res.alertsSent.length > 0) {
        console.log(`[ops-alert] alertas enviados: ${res.alertsSent.join(', ')}`);
      }
    } catch (err: any) {
      console.error('[ops-alert] erro:', err?.message || err);
    }
  }, 2 * 60_000);

  const commentScanner = new MediaCommentScanner({
    repo,
    meta,
    queue,
    igAccountId: config.igUserId,
  });

  const app = buildServer({
    config,
    repo,
    queue,
    ai,
    meta,
    commentScanner,
    alertTransport,
    healthcheckDb: () => repo.healthcheck(),
    creatorShippingBridgeReady: () => repo.creatorShippingBridgeReady(),
    live1212: { store: repo, runner: live1212 },
    live21: config.metaAppSecret ? { report:()=>repo.live21Report(config.igUserId) } : undefined,
    hunterStatus: () => followupHunter.status(),
  });

  await app.listen({ port: config.port, host: config.host });
  console.log(`[boot] Servidor HTTP pronto em http://${config.host}:${config.port}`);

  const shutdown = async (signal: string) => {
    console.log(`[shutdown] Recebido ${signal}, encerrando com segurança...`);
    if (yampiTimer) clearInterval(yampiTimer);
    if (followupTimer) clearInterval(followupTimer);
    if (hunterInitialTimer) clearTimeout(hunterInitialTimer);
    if (hunterTimer) clearInterval(hunterTimer);
    if (orphanReconcileTimer) clearInterval(orphanReconcileTimer);
    if (commercialRecoveryTimer) clearInterval(commercialRecoveryTimer);
    if (live1212Opening) clearTimeout(live1212Opening);
    if (live1212Timer) clearInterval(live1212Timer);
    live21.stop();
    clearInterval(alertTimer);
    await app.close();
    await queue.close();
    await repo.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[boot] Falha fatal:', err);
  process.exit(1);
});
