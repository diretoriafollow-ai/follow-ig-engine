import { DM_WINDOW_HOURS, OFFICIAL_COPIES } from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type { MetaClient } from './meta-client.ts';
import { checkCreatorRadar } from './creator-radar.ts';

/**
 * Executor de follow-ups finitos (máximo 1 OFFER + 1 CHECKOUT = 2 por lead).
 * Regras oficiais da Follow:
 * - OFFER: 15 min após read.mid real assinado (nunca apenas por tempo decorrido).
 * - CHECKOUT: 15 min após link aceito.
 * - Cancela automaticamente diante de: nova resposta, pagamento confirmado na Yampi,
 *   opt-out, pausa humana (40 min), retenção sensível/incerta ou janela 24h vencida.
 */
export class FollowupRunner {
  private config: AppConfig;
  private repo: EngineRepository;
  private meta: MetaClient;
  private withLock: <T>(igUserId: string, fn: () => Promise<T>) => Promise<T>;

  constructor(deps: {
    config: AppConfig;
    repo: EngineRepository;
    meta: MetaClient;
    withLock?: <T>(igUserId: string, fn: () => Promise<T>) => Promise<T>;
  }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.meta = deps.meta;
    this.withLock = deps.withLock ?? (async (_igUserId, fn) => fn());
  }

  async runOnce(now: Date = new Date()): Promise<{ checked: number; sent: number; cancelled: number }> {
    if (this.config.engineMode === 'SHADOW') {
      return { checked: 0, sent: 0, cancelled: 0 };
    }

    const due = await this.repo.getDueFollowups(now, 20);
    let sent = 0;
    let cancelled = 0;

    for (const item of due) {
      await this.withLock(item.igUserId, async () => {
        const conv = await this.repo.getConversation(item.igUserId);
        if (!conv) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'conv_missing');
          cancelled += 1;
          return;
        }

        // Guardas absolutos antes de qualquer follow-up
        if (conv.optOut || conv.stage === 'STOPPED') {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'opt_out');
          cancelled += 1;
          return;
        }

        const isBuyer = conv.isBuyer || (await this.repo.isConfirmedBuyer(conv.igUserId));
        if (isBuyer) {
          conv.isBuyer = true;
          conv.stage = 'BOUGHT';
          conv.holdReason = 'buyer_confirmed';
          await this.repo.upsertConversation(conv);
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'buyer_confirmed');
          cancelled += 1;
          return;
        }

        if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'human_pause');
          cancelled += 1;
          return;
        }

        if (conv.holdReason) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', `held:${conv.holdReason}`);
          cancelled += 1;
          return;
        }

        if (conv.isExistingCreator || (conv.activeCampaign !== 'B2C_LOJA' && item.stage === 'INVITE')) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'creator_or_waiting_for_interest');
          cancelled += 1;
          return;
        }

        // Janela nativa de 24h da Meta (obrigatória)
        if (
          !conv.lastInboundAt ||
          now.getTime() - conv.lastInboundAt.getTime() > DM_WINDOW_HOURS * 60 * 60_000
        ) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'window_24h_expired');
          cancelled += 1;
          return;
        }

        // Garante que a etapa ainda corresponde ao follow-up agendado
        if (item.stage === 'INVITE' && conv.stage !== 'WAIT_INTEREST') {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'stage_changed');
          cancelled += 1;
          return;
        }
        if (item.stage === 'OFFER' && conv.stage !== 'OFFER_SENT') {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'stage_changed');
          cancelled += 1;
          return;
        }
        if (item.stage === 'CHECKOUT' && conv.stage !== 'LINK_SENT' && conv.stage !== 'DOWNSELL_LINK_SENT') {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'stage_changed');
          cancelled += 1;
          return;
        }

        const radar = await checkCreatorRadar(this.repo, this.meta, conv, now);
        if (radar === 'creator_radar_unavailable' || radar === 'creator_profile_unavailable') return;
        if (radar || conv.isExistingCreator) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', radar ?? 'existing_creator');
          cancelled += 1;
          return;
        }

        if (conv.activeCampaign !== 'B2C_LOJA') {
          const confirmedMid = item.stage === 'OFFER' ? conv.metadata.confirmedOfferMid : conv.metadata.confirmedCheckoutMid;
          const ledger = await this.repo.getRecentLedger(item.igUserId, 12);
          const latest = ledger.filter((m) => m.direction !== 'OUTBOUND_PUBLIC_REPLY').at(-1);
          if (!confirmedMid || latest?.direction !== 'OUTBOUND_BOT' || latest.metaMid !== confirmedMid ||
              latest.campaignCode !== conv.activeCampaign || conv.lastInboundAt > latest.occurredAt) {
            await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'commercial_step_unconfirmed_or_superseded');
            cancelled += 1;
            return;
          }
        }

        const text =
          item.stage === 'INVITE'
            ? OFFICIAL_COPIES.followupInvite
            : item.stage === 'OFFER'
              ? OFFICIAL_COPIES.followupOffer
              : conv.activeCampaign === 'B2C_LOJA'
                ? OFFICIAL_COPIES.followupB2cCheckout
                : OFFICIAL_COPIES.followupCheckout;
        const stepName = `FOLLOWUP_${item.stage}`;
        const idempotencyKey = `${conv.igUserId}:${conv.activeCampaign}:${stepName}:once`;

        const sendGuard = await checkCreatorRadar(this.repo, this.meta, conv, new Date(), { recheck: true });
        if (sendGuard === 'creator_radar_unavailable') return;
        if (sendGuard || conv.isExistingCreator) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', sendGuard ?? 'existing_creator');
          cancelled += 1;
          return;
        }
        const reservation = await this.repo.reserveSendIntent({
          idempotencyKey,
          igUserId: conv.igUserId,
          channel: 'DM',
          stepName,
          campaignCode: conv.activeCampaign,
          status: 'RESERVED',
          renderedText: text,
          decisionSource: 'RULE',
        });

        if (!reservation.reserved) {
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'CANCELLED', 'duplicate_intent');
          cancelled += 1;
          return;
        }

        const shouldSendLive = this.config.engineMode === 'LIVE';
        if (!shouldSendLive) {
          await this.repo.completeSendIntent(idempotencyKey, 'DRY_RUN');
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'SENT');
          sent += 1;
          return;
        }

        const res = await this.meta.sendDirectMessage(conv.igUserId, text);
        if (res.ok) {
          await this.repo.completeSendIntent(idempotencyKey, 'SENT', { metaMessageId: res.messageId });
          await this.repo.appendLedgerMessage({
            igUserId: conv.igUserId,
            direction: 'OUTBOUND_BOT',
            metaMid: res.messageId,
            stepName,
            campaignCode: conv.activeCampaign,
            bodyText: text,
            occurredAt: now,
          });
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'SENT');
          sent += 1;
        } else if (res.uncertain) {
          await this.repo.completeSendIntent(idempotencyKey, 'UNCERTAIN', {
            errorDetail: `${res.errorCode}: ${res.errorMessage}`,
          });
          conv.holdReason = 'uncertain_send';
          await this.repo.upsertConversation(conv);
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'HELD', 'uncertain_send');
        } else {
          await this.repo.completeSendIntent(idempotencyKey, 'FAILED', {
            errorDetail: `${res.errorCode}: ${res.errorMessage}`,
          });
          await this.repo.markFollowupStatus(item.igUserId, item.stage, 'HELD', `meta_error:${res.errorCode}`);
        }
      });
    }

    return { checked: due.length, sent, cancelled };
  }
}
