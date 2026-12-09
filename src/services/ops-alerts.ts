import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { QueueDispatcher } from '../queues/bullmq-manager.ts';

export interface AlertTransport {
  send(message: string): Promise<{ ok: boolean; detail?: string }>;
  isConfigured(): boolean;
}

/**
 * Transporte de alertas operacionais para o WhatsApp pessoal do titular (via Z-API oficial
 * já usada pela Follow OU webhook genérico). Nunca inclui dados pessoais de clientes nem segredos.
 */
export class OpsAlertTransport implements AlertTransport {
  private config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
  }

  isConfigured(): boolean {
    return Boolean(
      (this.config.zapiInstanceId &&
        this.config.zapiToken &&
        this.config.ownerWhatsappPhone) ||
        this.config.opsAlertWebhookUrl,
    );
  }

  async send(message: string): Promise<{ ok: boolean; detail?: string }> {
    // 1. Z-API direto para o WhatsApp pessoal do titular
    if (
      this.config.zapiInstanceId &&
      this.config.zapiToken &&
      this.config.ownerWhatsappPhone
    ) {
      const url = `https://api.z-api.io/instances/${encodeURIComponent(
        this.config.zapiInstanceId.trim(),
      )}/token/${encodeURIComponent(this.config.zapiToken.trim())}/send-text`;

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.config.zapiClientToken) {
        headers['Client-Token'] = this.config.zapiClientToken.trim();
      }
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: this.config.ownerWhatsappPhone.replace(/\D/g, ''),
            message,
          }),
        });
        if (res.ok) return { ok: true, detail: 'zapi_ok' };
        return { ok: false, detail: `zapi_http_${res.status}` };
      } catch (err: any) {
        return { ok: false, detail: `zapi_err:${err?.message || 'unknown'}` };
      }
    }

    // 2. Webhook genérico opcional
    if (this.config.opsAlertWebhookUrl) {
      try {
        const res = await fetch(this.config.opsAlertWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            service: 'follow-ig-engine',
            message,
            timestamp: new Date().toISOString(),
          }),
        });
        return { ok: res.ok, detail: `webhook_http_${res.status}` };
      } catch (err: any) {
        return { ok: false, detail: `webhook_err:${err?.message || 'unknown'}` };
      }
    }

    return { ok: false, detail: 'alert_transport_not_configured' };
  }
}

export class OpsAlertMonitor {
  private config: AppConfig;
  private repo: EngineRepository;
  private queue: QueueDispatcher;
  private transport: AlertTransport;
  private lastAlertSentAt = new Map<string, number>();
  private lastUncertainCount = 0;
  private lastAiErrorCount = 0;
  private lastUrgentHeldCount = 0;
  private cooldownMs: number;

  constructor(deps: {
    config: AppConfig;
    repo: EngineRepository;
    queue: QueueDispatcher;
    transport: AlertTransport;
    cooldownMs?: number;
  }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.queue = deps.queue;
    this.transport = deps.transport;
    this.cooldownMs = deps.cooldownMs ?? 30 * 60_000; // 30 min de cooldown por tipo de alerta
  }

  private canEmit(alertKey: string, nowMs: number): boolean {
    const last = this.lastAlertSentAt.get(alertKey);
    if (last !== undefined && nowMs - last < this.cooldownMs) return false;
    this.lastAlertSentAt.set(alertKey, nowMs);
    return true;
  }

  async sendAlert(alertKey: string, text: string, nowMs: number = Date.now()): Promise<boolean> {
    if (!this.transport.isConfigured()) return false;
    if (!this.canEmit(alertKey, nowMs)) return false;
    const res = await this.transport.send(text);
    if (!res.ok) {
      console.warn(`[ops-alert] falha ao enviar alerta (${alertKey}): ${res.detail}`);
    }
    return res.ok;
  }

  async checkAndNotify(nowMs: number = Date.now()): Promise<{ alertsSent: string[] }> {
    const alertsSent: string[] = [];
    if (!this.transport.isConfigured()) return { alertsSent };

    const [metrics, queues, stdOffer, diag] = await Promise.all([
      this.repo.getDashboardMetrics(),
      this.queue.getQueueCounts(),
      this.repo.getOffer('STANDARD229'),
      this.repo.getDiagnosticsSummary ? this.repo.getDiagnosticsSummary(24) : Promise.resolve(undefined),
    ]);

    // 1. Fila P1 quente acumulando ou com jobs falhando
    if (queues.P1_HOT_DM.waiting >= 10 || queues.P1_HOT_DM.failed >= 3) {
      const ok = await this.sendAlert(
        'p1_backlog',
        `⚠️ [Follow IG Engine] Alerta na fila P1 (Direct quente): ${queues.P1_HOT_DM.waiting} aguardando, ${queues.P1_HOT_DM.failed} falhas. Verifique o painel.`,
        nowMs,
      );
      if (ok) alertsSent.push('p1_backlog');
    }

    // 2. Novo envio UNCERTAIN (timeout/5xx da Meta)
    if (metrics.uncertainIntents > this.lastUncertainCount) {
      const diff = metrics.uncertainIntents - this.lastUncertainCount;
      this.lastUncertainCount = metrics.uncertainIntents;
      const ok = await this.sendAlert(
        'uncertain_send',
        `⚠️ [Follow IG Engine] ${diff} novo(s) envio(s) em estado UNCERTAIN (total: ${metrics.uncertainIntents}). Conversa retida para conferência sem reenvio duplo.`,
        nowMs,
      );
      if (ok) alertsSent.push('uncertain_send');
    }

    // 3. Divergência comercial na Yampi
    if (stdOffer && !stdOffer.lastYampiOk) {
      const ok = await this.sendAlert(
        'yampi_divergent',
        `🛑 [Follow IG Engine] Barreira comercial ativa: cupom ${stdOffer.couponCode} apresentou divergência na Yampi. Ofertas retidas até regularização.`,
        nowMs,
      );
      if (ok) alertsSent.push('yampi_divergent');
    }

    // 4. Alerta de orçamento mensal da IA
    if (metrics.aiSpentBrlCurrentMonth >= this.config.aiBudgetAlertBrl) {
      const capped = metrics.aiSpentBrlCurrentMonth >= this.config.aiMonthlyBudgetBrl;
      const key = capped ? 'ai_budget_capped' : 'ai_budget_warn';
      const ok = await this.sendAlert(
        key,
        capped
          ? `🛑 [Follow IG Engine] Teto mensal de IA atingido (R$ ${metrics.aiSpentBrlCurrentMonth.toFixed(2)} / R$ ${this.config.aiMonthlyBudgetBrl}). Dúvidas livres estão indo para atendimento humano.`
          : `⚠️ [Follow IG Engine] Consumo mensal da IA atingiu R$ ${metrics.aiSpentBrlCurrentMonth.toFixed(2)} (alerta configurado em R$ ${this.config.aiBudgetAlertBrl}).`,
        nowMs,
      );
      if (ok) alertsSent.push(key);
    }

    // 5. Falhas de IA esgotadas ou envios FAILED nas últimas 24h
    if (diag) {
      const errTotal = diag.aiErrorsLast24h + diag.failedIntentsLast24h;
      if (errTotal > this.lastAiErrorCount && errTotal > 0) {
        this.lastAiErrorCount = errTotal;
        const ok = await this.sendAlert(
          'ai_or_send_failures',
          `⚠️ [Follow IG Engine] Falhas detectadas (24h): ${diag.aiErrorsLast24h} erro(s) de IA esgotados e ${diag.failedIntentsLast24h} envio(s) FAILED. Verifique o painel.`,
          nowMs,
        );
        if (ok) alertsSent.push('ai_or_send_failures');
      }

      // 6. Novos casos sensíveis/urgentes para atenção humana na janela de 24h
      if (diag.urgentHeldLast24h > this.lastUrgentHeldCount) {
        const diff = diag.urgentHeldLast24h - this.lastUrgentHeldCount;
        this.lastUrgentHeldCount = diag.urgentHeldLast24h;
        const ok = await this.sendAlert(
          'urgent_human_handoff',
          `🔔 [Follow IG Engine] ${diff} novo(s) atendimento(s) sensível(is) (saúde/reclamação/comprovante) aguardando revisão na janela de 24h.`,
          nowMs,
        );
        if (ok) alertsSent.push('urgent_human_handoff');
      }
    }

    return { alertsSent };
  }
}
