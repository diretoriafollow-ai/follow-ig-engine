import type { AppConfig } from '../config/env.ts';
import type { EngineRepository, FollowupHuntResult } from '../db/repository.ts';
import { withinFollowupHours } from './strategic-followups.ts';

export interface HunterStatusSnapshot {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt?: string;
  totalHunted: number;
  lastResult?: FollowupHuntResult;
}

/**
 * Caçador autônomo de oportunidades no Direct (janela oficial 24h da Meta).
 * Varre continuamente conversas paradas >= 30–45 min em todas as etapas comerciais
 * (LINK_SENT, DOWNSELL_LINK_SENT, OFFER_SENT, DOWNSELL_OFFERED, WAIT_INTEREST),
 * ancora no meta_mid real do ledger e agenda o próximo toque estratégico sem duplicar.
 */
export class AutonomousFollowupHunter {
  private config: AppConfig;
  private repo: EngineRepository;
  private intervalMinutes: number;
  private running = false;
  private lastRunAt?: Date;
  private totalHunted = 0;
  private lastResult?: FollowupHuntResult;

  constructor(deps: { config: AppConfig; repo: EngineRepository; intervalMinutes?: number }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.intervalMinutes = deps.intervalMinutes ?? 5;
  }

  status(): HunterStatusSnapshot {
    return {
      enabled: this.config.engineMode === 'LIVE' && this.config.runWorkerInProcess,
      intervalMinutes: this.intervalMinutes,
      lastRunAt: this.lastRunAt?.toISOString(),
      totalHunted: this.totalHunted,
      lastResult: this.lastResult,
    };
  }

  async runOnce(now = new Date(), dryRun = false): Promise<FollowupHuntResult> {
    const empty: FollowupHuntResult = {
      checkoutEligible: 0,
      offerEligible: 0,
      inviteEligible: 0,
      unheldCheckout: 0,
      scheduled: 0,
    };
    if (this.running || this.config.engineMode === 'SHADOW') return empty;
    if (!dryRun && !withinFollowupHours(now, new Date(now.getTime() - 20 * 60 * 60_000))) {
      return empty;
    }
    if (!this.repo.huntEligibleFollowups) {
      const legacy = await this.repo.backfillEligibleFollowups(now, dryRun);
      return { ...empty, ...legacy };
    }
    this.running = true;
    try {
      const result = await this.repo.huntEligibleFollowups(now, dryRun, 60);
      this.lastRunAt = now;
      this.lastResult = result;
      this.totalHunted += result.scheduled + result.unheldCheckout;
      return result;
    } finally {
      this.running = false;
    }
  }
}
