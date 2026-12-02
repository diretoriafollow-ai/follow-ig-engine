import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config/env.ts';
import { InMemoryRepository } from '../src/db/repository.ts';
import type { QueueDispatcher } from '../src/queues/bullmq-manager.ts';
import { type AlertTransport, OpsAlertMonitor } from '../src/services/ops-alerts.ts';

class StubAlertTransport implements AlertTransport {
  sent: string[] = [];
  isConfigured() {
    return true;
  }
  async send(message: string) {
    this.sent.push(message);
    return { ok: true, detail: 'stub_ok' };
  }
}

test('OpsAlertMonitor detecta fila P1, divergência Yampi e respeita cooldown sem spam', async () => {
  const config = loadConfig({ AI_BUDGET_ALERT_BRL: '100', AI_MONTHLY_BUDGET_BRL: '150' });
  const repo = new InMemoryRepository(true);
  const transport = new StubAlertTransport();

  const stubQueue: QueueDispatcher = {
    async enqueueEvent() {
      return { queue: 'P1_HOT_DM', jobId: '1' };
    },
    async getQueueCounts() {
      return {
        P1_HOT_DM: { waiting: 12, active: 2, failed: 0 },
        P2_NEW_DM: { waiting: 0, active: 0, failed: 0 },
        P3_COMMENTS: { waiting: 0, active: 0, failed: 0 },
        P4_FOLLOWUP: { waiting: 0, active: 0, failed: 0 },
      };
    },
    async close() {},
  };

  // Marca oferta como divergente na Yampi
  const std = (await repo.getOffer('STANDARD229'))!;
  std.lastYampiOk = false;
  await repo.upsertOffer(std);

  const monitor = new OpsAlertMonitor({
    config,
    repo,
    queue: stubQueue,
    transport,
    cooldownMs: 30 * 60_000,
  });

  const t0 = 1_700_000_000_000;
  const r1 = await monitor.checkAndNotify(t0);
  assert.deepEqual(r1.alertsSent.sort(), ['p1_backlog', 'yampi_divergent']);
  assert.equal(transport.sent.length, 2);

  // 5 minutos depois -> deduplicado pelo cooldown (zero spam!)
  const r2 = await monitor.checkAndNotify(t0 + 5 * 60_000);
  assert.equal(r2.alertsSent.length, 0);
  assert.equal(transport.sent.length, 2);

  // 31 minutos depois -> permite novo alerta se problema persistir
  const r3 = await monitor.checkAndNotify(t0 + 31 * 60_000);
  assert.equal(r3.alertsSent.length, 2);
});
