import {
  COMMENT_WINDOW_DAYS,
  DM_WINDOW_HOURS,
  HUMAN_PAUSE_MINUTES,
  OFFICIAL_COPIES,
  PUBLIC_COMMENT_ACK,
  REEL_WINDOW_HOURS,
  TRIGGER_KEYWORDS,
  renderB2cStoreMessage,
  renderCheckoutLinkMessage,
  renderInviteNatal,
  renderOfferMessage,
  renderProactiveVideoInvite,
} from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type {
  ConversationRecord,
  DecisionSource,
  NormalizedEvent,
  OfferConfig,
  SendChannel,
} from '../types.ts';
import type { AiBrain } from './ai-brain.ts';
import type { MetaClient } from './meta-client.ts';

const OPT_OUT_REGEX =
  /\b(nao quero|não quero|para de|parar de|stop|cancelar|sem interesse|nao tenho interesse|não tenho interesse|obrigad[oa],?\s*n[aã]o)\b/i;

const HEALTH_OR_SENSITIVE_REGEX =
  /\b(gestante|gravida|grávida|amamentando|lactante|alergia|alergico|alérgico|cirurgia|remedio|remédio|medicamento|diabetes|pressao alta|pressão alta|medico|médico|menor de idade|16 anos|17 anos|18 anos)\b/i;

const COMPLAINT_OR_B2B_REGEX =
  /\b(reclamacao|reclamação|procon|atrasado|nao chegou|não chegou|veio quebrado|veio errado|estorno|reembolso|atacado|revenda|distribuidor|loja fisica|loja física)\b/i;

const YES_ACCEPT_REGEX =
  /^(sim+|s|siim+|claro|quero(\s+sim|\s+muito)?|pode(\s+passar|\s+mandar|\s+enviar)?|manda|envia|me\s+envia|bora|vamos|com\s+certeza|topo|aceito|tenho\s+interesse|faz\s+sentido|por\s+favor|pfv|manda\s+o\s+link|quero\s+o\s+link)([\s,!?.🧡✨👍😍]+(quero|sim|pode\s+passar|pode\s+mandar|pode\s+enviar|manda|envia|por\s+favor|pfv|o\s+link|claro))*[\s!?.🧡✨👍😍]*$/i;

const ASK_LINK_REGEX =
  /\b(manda o link|envia o link|quero o link|passa o link|link do ritual|link pra comprar|como compro|onde compro|quero fechar|quero garantir|vou comprar|quero iniciar)\b/i;

const PRICE_OBJECTION_REGEX =
  /\b(pesou|caro|muito caro|puxado|sem grana|sem dinheiro|fora do orcamento|fora do orçamento|nao cabe no bolso|não cabe no bolso|mais barato|menor valor|menos caixas)\b/i;

const EXPLICIT_ONE_BOX_REGEX = /\b(1 caixa|uma caixa|so uma|só uma|avulsa)\b/i;

const COMMISSION_QUESTION_REGEX = /\b(comissao|comissão|porcentagem|quanto ganha|quanto pago|cupom)\b/i;
const FILTER_OBJECTION_REGEX = /\b(pagar pra|pagar para|tenho que comprar|receber de graca|receber de graça|publi paga|so permuta|só permuta)\b/i;
const PRODUCT_COMPARE_REGEX = /\b(colageno|colágeno).*(eletrolito|eletrólito)|(eletrolito|eletrólito).*(colageno|colágeno)\b/i;
const PRODUCT_EXPLORE_REGEX = /\b(conhecer melhor|saber mais sobre o produto|ver um pouco mais sobre|entender.*produto)\b/i;
const SIMPLE_GREETING_REGEX = /^(oi+|ola|olá|bom dia|boa tarde|boa noite|tudo bem|td bem|opa)[\s!?.🧡]*$/i;
const PURCHASE_CONFIRMED_REGEX =
  /\b(comprei|paguei|fechei|conclui|concluí|fiz o pedido|pedido feito|ja paguei|já paguei|ja comprei|já comprei|finalizei a compra|acabei de comprar|acabei de pagar|fiz o pix|ja fiz o pix|já fiz o pix)\b/i;
const B2C_PERSONAL_INTENT_REGEX =
  /\b(uso pessoal|uso pr[oó]prio|n[aã]o sou creator|n[aã]o quero ser creator|n[aã]o fa[cç]o conte[uú]do|n[aã]o gravo|s[oó] quero comprar|comprar pra mim|comprar para mim|link da loja|site pra comprar|onde compro o hydroglow|onde comprar sem parceria)\b/i;
const CREATOR_DECLINE_REGEX = /\bn[aã]o quero ser creator\b/gi;
const SILENT_ACK_REGEX =
  /^((obrigad[oa]|obg|valeu|vlw|ok+|beleza|blz|t[aá]\s*bom|perfeito|combinado|show|massa|top|am[eé]m|amei|lindo|maravilhoso|entendi|brigad[oa])[\s!?.🧡✨❤️😍👏🥰👍🙏]*|[\s!?.🧡✨❤️😍👏🥰👍🙏🔥🥳💕💖🎉]+)$/i;

export interface ProcessOutcome {
  status: 'PROCESSED' | 'IGNORED' | 'HELD' | 'SHADOW_RECORDED';
  action?: string;
  reason?: string;
  metaMessageId?: string;
}

export class FunnelEngine {
  private config: AppConfig;
  private repo: EngineRepository;
  private meta: MetaClient;
  private ai: AiBrain;

  constructor(deps: {
    config: AppConfig;
    repo: EngineRepository;
    meta: MetaClient;
    ai: AiBrain;
  }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.meta = deps.meta;
    this.ai = deps.ai;
  }

  async processEvent(event: NormalizedEvent, now: Date = new Date()): Promise<ProcessOutcome> {
    // 1. Carrega ou inicializa a conversa
    let conv = await this.repo.getConversation(event.igUserId);
    if (!conv) {
      conv = await this.repo.upsertConversation({
        igUserId: event.igUserId,
        conversationId: event.conversationId,
        username: event.username,
        stage: 'NEW',
        activeCampaign: 'RITUAL28',
        isBuyer: false,
        isExistingCreator: false,
        optOut: false,
        reentryCampaigns: [],
        metadata: {},
        createdAt: now,
        updatedAt: now,
      });
    }

    // 1b. Menções de creators em Stories (story_mention) -> ignorar em silêncio SEMPRE
    if (event.eventType === 'story_mention') {
      return { status: 'IGNORED', reason: 'story_mention_ignored' };
    }

    // 2. Eventos de leitura (dm_read) -> atualiza last_read_mid e antecipa follow-up de oferta para 15min
    if (event.eventType === 'dm_read') {
      conv.lastReadMid = event.metaMid;
      conv.lastReadAt = event.occurredAt;
      await this.repo.upsertConversation(conv);
      if (conv.stage === 'OFFER_SENT') {
        await this.repo.scheduleFollowup({
          igUserId: conv.igUserId,
          stage: 'OFFER',
          scheduledFor: new Date(now.getTime() + 15 * 60_000),
          status: 'PENDING',
        });
      }
      return { status: 'PROCESSED', action: 'RECORD_READ' };
    }

    // 3. Ecos de saída (dm_echo) -> distingue envio do próprio bot vs intervenção humana real
    if (event.eventType === 'dm_echo') {
      const isKnownBotEcho = await this.isKnownBotMid(event.igUserId, event.metaMid);
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: isKnownBotEcho ? 'OUTBOUND_BOT' : 'OUTBOUND_HUMAN',
        metaMid: event.metaMid,
        bodyText: event.textBody,
        occurredAt: event.occurredAt,
      });

      conv.lastOutboundAt = event.occurredAt;
      if (!isKnownBotEcho) {
        // Intervenção humana real: pausa por 40 min desde a última mensagem de QUALQUER lado
        conv.lastHumanOutboundAt = event.occurredAt;
        conv.humanPausedUntil = new Date(
          event.occurredAt.getTime() + HUMAN_PAUSE_MINUTES * 60_000,
        );
        await this.repo.cancelPendingFollowups(conv.igUserId, 'human_intervention');
      }
      await this.repo.upsertConversation(conv);
      return {
        status: 'PROCESSED',
        action: isKnownBotEcho ? 'RECORD_BOT_ECHO' : 'HUMAN_PAUSE_40M',
      };
    }

    // 4. Registra entrada no ledger local (acaba com dependência de paginação/cursor da Meta)
    if (event.textBody) {
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: 'INBOUND',
        metaMid: event.metaMid,
        commentId: event.commentId,
        bodyText: event.textBody,
        occurredAt: event.occurredAt,
      });
    }

    if (event.eventType !== 'comment') {
      conv.lastInboundAt = event.occurredAt;
      // Regra: se já estava em pausa humana, renova 40min a partir da última msg de QUALQUER lado
      if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
        conv.humanPausedUntil = new Date(now.getTime() + HUMAN_PAUSE_MINUTES * 60_000);
      }
      await this.repo.cancelPendingFollowups(conv.igUserId, 'new_inbound');
    }
    await this.repo.upsertConversation(conv);

    // 4b. Mídia/reação/figurinha sem texto (exceto Reel compartilhado e áudio) -> ignora em silêncio sem acionar IA
    if (event.eventType !== 'comment' && event.eventType !== 'reel_share' && event.textBody === '') {
      if (event.isAudioOnly) {
        if (this.config.engineMode === 'SHADOW') {
          return { status: 'SHADOW_RECORDED', reason: 'shadow_mode' };
        }
        const guardBlock = await this.evaluateHardGuards(conv, event, now);
        if (guardBlock) {
          await this.repo.upsertConversation(conv);
          return { status: 'HELD', reason: guardBlock };
        }
        return this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'AUDIO_ASK_TEXT',
          campaignCode: conv.activeCampaign,
          triggerRef: event.metaMid || event.eventKey,
          text: OFFICIAL_COPIES.audioOnlyReply,
          decisionSource: 'RULE',
          now,
        });
      }
      return { status: 'IGNORED', reason: 'empty_or_media_only' };
    }

    // 5. Modo SHADOW: apenas grava histórico e sai sem decidir/enviar
    if (this.config.engineMode === 'SHADOW') {
      return { status: 'SHADOW_RECORDED', reason: 'shadow_mode' };
    }

    // 6. Guardas absolutos (nunca liberar sem revisão humana)
    const guardBlock = await this.evaluateHardGuards(conv, event, now);
    if (guardBlock) {
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: guardBlock };
    }

    // 7. Validação de janela nativa da Meta
    if (!this.isWithinNativeWindow(event, now)) {
      return { status: 'IGNORED', reason: 'native_window_expired' };
    }

    // 8. Roteamento por tipo de evento
    if (event.eventType === 'comment') {
      return this.handleCommentTrigger(conv, event, now);
    }

    // 8b. Hidratação única (sem paginação) para leads que começaram no Apps Script antes da virada
    if (
      conv.stage === 'NEW' &&
      !conv.metadata.coldHydrated &&
      this.meta.fetchRecentMessagesOnce
    ) {
      await this.hydrateFromRecentMetaOnce(conv);
    }

    return this.handleDirectInbound(conv, event, now);
  }

  private async hydrateFromRecentMetaOnce(conv: ConversationRecord): Promise<void> {
    conv.metadata = { ...conv.metadata, coldHydrated: true };
    const msgs = await this.meta.fetchRecentMessagesOnce!(conv.igUserId, 5);
    if (msgs.length === 0) {
      await this.repo.upsertConversation(conv);
      return;
    }
    let inferredStage = conv.stage;
    let inferredCampaign = conv.activeCampaign;
    for (const m of msgs) {
      const isOwn = m.fromId !== conv.igUserId;
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: isOwn ? 'OUTBOUND_BOT' : 'INBOUND',
        metaMid: m.id || undefined,
        bodyText: m.text,
        occurredAt: m.createdAt,
      });
      if (isOwn) {
        if (/follownutrition\.com\.br\/ritual28|seguro\.follownutrition\.com\.br/i.test(m.text)) {
          inferredStage = 'LINK_SENT';
        } else if (/229,90|quer que eu te envie o link/i.test(m.text) && inferredStage !== 'LINK_SENT') {
          inferredStage = 'OFFER_SENT';
        } else if (
          /posso te passar.*(condi|detalhes)|seleção de natal|teamfollow/i.test(m.text) &&
          inferredStage === 'NEW'
        ) {
          inferredStage = 'WAIT_INTEREST';
        }
        if (/seleção de natal|condição de natal/i.test(m.text)) {
          inferredCampaign = 'NATAL2026';
        }
      }
    }
    conv.stage = inferredStage;
    conv.activeCampaign = inferredCampaign;
    await this.repo.upsertConversation(conv);
  }

  private async isKnownBotMid(igUserId: string, metaMid?: string): Promise<boolean> {
    if (!metaMid) return false;
    const recent = await this.repo.getRecentLedger(igUserId, 25);
    return recent.some((m) => m.direction === 'OUTBOUND_BOT' && m.metaMid === metaMid);
  }

  private isWithinNativeWindow(event: NormalizedEvent, now: Date): boolean {
    const ageMs = now.getTime() - event.occurredAt.getTime();
    if (ageMs < 0) return true;
    if (event.eventType === 'comment') {
      return ageMs <= COMMENT_WINDOW_DAYS * 24 * 60 * 60_000;
    }
    if (event.eventType === 'reel_share') {
      return ageMs <= REEL_WINDOW_HOURS * 60 * 60_000;
    }
    return ageMs <= DM_WINDOW_HOURS * 60 * 60_000;
  }

  private async evaluateHardGuards(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<string | null> {
    // 1. Opt-out prévio ou novo pedido de parada
    if (conv.optOut || conv.stage === 'STOPPED') {
      return 'opt_out_preserved';
    }
    const optOutText = event.eventType === 'comment' ? event.textBody : event.textBody.replace(CREATOR_DECLINE_REGEX, '');
    if (OPT_OUT_REGEX.test(optOutText)) {
      conv.optOut = true;
      conv.stage = 'STOPPED';
      conv.holdReason = 'opt_out';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'opt_out');
      return 'opt_out_detected';
    }

    // 2. Comprador confirmado na Yampi -> suprimir comercial (fica com pós-compra)
    const isBuyer = conv.isBuyer || (await this.repo.isConfirmedBuyer(conv.igUserId));
    if (isBuyer) {
      conv.isBuyer = true;
      conv.stage = 'BOUGHT';
      conv.holdReason = 'buyer_confirmed';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'buyer_confirmed');
      return 'buyer_confirmed';
    }

    // 3. Pausa humana ativa (40 min desde última msg de qualquer lado)
    if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
      return 'human_pause_active';
    }

    // 4. Retenções sensíveis existentes (saúde, reclamação, incerto)
    if (
      conv.holdReason === 'health_sensitive' ||
      conv.holdReason === 'complaint' ||
      conv.holdReason === 'uncertain_send'
    ) {
      return `held_${conv.holdReason}`;
    }

    // 5. Detecção imediata de tema de saúde/gestante ou reclamação/B2B -> HUMAN
    if (HEALTH_OR_SENSITIVE_REGEX.test(event.textBody)) {
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = 'health_sensitive';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'health_sensitive');
      return 'health_sensitive';
    }
    if (COMPLAINT_OR_B2B_REGEX.test(event.textBody)) {
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = 'complaint';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'complaint');
      return 'complaint';
    }

    return null;
  }

  private async handleCommentTrigger(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const isNatal = TRIGGER_KEYWORDS.NATAL.test(event.textBody) || TRIGGER_KEYWORDS.COPO.test(event.textBody);
    const isRitual = TRIGGER_KEYWORDS.RITUAL.test(event.textBody);
    const isProactive = Boolean(event.isProactiveCommentScan);

    if (!isNatal && !isRitual && !isProactive) {
      return { status: 'IGNORED', reason: 'comment_no_trigger_keyword' };
    }

    const campaignCode = isNatal ? 'NATAL2026' : 'RITUAL28';
    const triggerRef = event.commentId || event.eventKey;

    // Reentrada controlada para NATAL (regra 01/12: 1x por campanha, sem liberar protegidos)
    const alreadyInvitedThisCampaign = await this.repo.hasStepSentForCampaign(
      conv.igUserId,
      campaignCode,
      'INVITE',
    );
    if (alreadyInvitedThisCampaign) {
      return { status: 'IGNORED', reason: 'already_invited_this_campaign' };
    }

    if (!isNatal && conv.stage !== 'NEW') {
      return { status: 'IGNORED', reason: 'ritual_already_in_progress' };
    }

    let firstName: string | undefined;
    if (isNatal || isProactive) {
      firstName =
        typeof conv.metadata.firstName === 'string'
          ? conv.metadata.firstName
          : await this.meta.fetchUserFirstName?.(conv.igUserId);
      if (firstName) {
        conv.metadata = { ...conv.metadata, firstName };
      }
    }
    const inviteText = isProactive
      ? renderProactiveVideoInvite(firstName)
      : isNatal
        ? renderInviteNatal(firstName)
        : OFFICIAL_COPIES.inviteStandard;

    // Passo 1: envia Private Reply (Direct vinculado ao comentário)
    const dmRes = await this.executeSafeSend({
      conv,
      event,
      channel: 'COMMENT_PRIVATE_REPLY',
      stepName: 'INVITE',
      campaignCode,
      triggerRef,
      text: inviteText,
      decisionSource: 'RULE',
      now,
    });

    if (dmRes.status !== 'PROCESSED') {
      return dmRes;
    }

    // Atualiza estado da conversa para WAIT_INTEREST
    conv.stage = 'WAIT_INTEREST';
    conv.activeCampaign = campaignCode;
    conv.entrySource = isProactive
      ? 'proactive_video_comment'
      : isNatal
        ? 'comment_natal'
        : 'comment_ritual';
    if (isNatal && !conv.reentryCampaigns.includes(campaignCode)) {
      conv.reentryCampaigns.push(campaignCode);
    }
    await this.repo.upsertConversation(conv);

    // Passo 2: SOMENTE após o Direct privado ser aceito pela Meta (e apenas para gatilhos explícitos), envia o aviso público!
    if (event.commentId && !isProactive) {
      const ackText = isNatal ? PUBLIC_COMMENT_ACK.NATAL : PUBLIC_COMMENT_ACK.RITUAL;
      await this.executeSafeSend({
        conv,
        event,
        channel: 'COMMENT_PUBLIC_REPLY',
        stepName: 'PUBLIC_ACK',
        campaignCode,
        triggerRef,
        text: ackText,
        decisionSource: 'RULE',
        now,
      });
    }

    return dmRes;
  }

  private async handleDirectInbound(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const text = event.textBody.trim();
    const isNatalCampaign = conv.activeCampaign === 'NATAL2026';
    const isB2cCampaign = conv.activeCampaign === 'B2C_LOJA';
    const wantsPublicStore = B2C_PERSONAL_INTENT_REGEX.test(text);

    // 1. Entrada por Reel compartilhado ou palavra-chave RITUAL/NATAL/COPO no DM ou Story
    const isNatalOrCopo = TRIGGER_KEYWORDS.NATAL.test(text) || TRIGGER_KEYWORDS.COPO.test(text);
    const isRitualWord = TRIGGER_KEYWORDS.RITUAL.test(text);
    if (
      !wantsPublicStore &&
      (!isB2cCampaign || /^(natal|copo)[\s!?.]*$/i.test(text)) &&
      (event.eventType === 'reel_share' || isNatalOrCopo || isRitualWord) &&
      (conv.stage === 'NEW' || (isNatalOrCopo && !conv.reentryCampaigns.includes('NATAL2026')))
    ) {
      const campaignCode = isNatalOrCopo ? 'NATAL2026' : 'RITUAL28';
      let firstName: string | undefined;
      if (isNatalOrCopo) {
        firstName =
          typeof conv.metadata.firstName === 'string'
            ? conv.metadata.firstName
            : await this.meta.fetchUserFirstName?.(conv.igUserId);
        if (firstName) {
          conv.metadata = { ...conv.metadata, firstName };
        }
      }
      const inviteText = isNatalOrCopo
        ? renderInviteNatal(firstName)
        : OFFICIAL_COPIES.inviteStandard;
      const res = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'INVITE',
        campaignCode,
        triggerRef: event.metaMid || event.eventKey,
        text: inviteText,
        decisionSource: 'RULE',
        now,
      });
      if (res.status === 'PROCESSED') {
        conv.stage = 'WAIT_INTEREST';
        conv.activeCampaign = campaignCode;
        conv.entrySource =
          event.eventType === 'reel_share'
            ? 'reel_share'
            : event.eventType === 'story_reply'
              ? 'story_reply'
              : 'dm_ritual';
        if (isNatalOrCopo && !conv.reentryCampaigns.includes(campaignCode)) {
          conv.reentryCampaigns.push(campaignCode);
        }
        await this.repo.upsertConversation(conv);
        // Ação 3: agenda lembrete único de convite em 4h (dentro da janela 24h)
        await this.repo.scheduleFollowup({
          igUserId: conv.igUserId,
          stage: 'INVITE',
          scheduledFor: new Date(now.getTime() + 4 * 60 * 60_000),
          status: 'PENDING',
        });
      }
      return res;
    }

    // 1b. Ação 5: Lead avisa que já concluiu/pagou a compra -> resposta calorosa oficial (obri)
    if (
      (conv.stage === 'LINK_SENT' || conv.stage === 'DOWNSELL_LINK_SENT' || conv.stage === 'OFFER_SENT') &&
      PURCHASE_CONFIRMED_REGEX.test(text)
    ) {
      const res = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'PURCHASE_CONFIRMED',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.purchaseConfirmedReply,
        decisionSource: 'RULE',
        now,
      });
      if (res.status === 'PROCESSED') {
        await this.repo.cancelPendingFollowups(conv.igUserId, 'purchase_reported');
      }
      return res;
    }

    // 1c. Agradecimentos curtos / emojis soltos (ex.: creators marcando ou agradecendo) -> silêncio!
    if (SILENT_ACK_REGEX.test(text) && conv.stage !== 'WAIT_INTEREST' && conv.stage !== 'OFFER_SENT') {
      return { status: 'IGNORED', reason: 'silent_acknowledgment' };
    }

    // 1d. Funil exclusivo Cliente Final (não-creator / uso pessoal -> Loja Pública de Dezembro)
    if (wantsPublicStore) {
      return this.sendB2cStoreLink(conv, event, 'RULE', now);
    }
    if (isB2cCampaign && ASK_LINK_REGEX.test(text)) {
      return this.sendB2cStoreLink(conv, event, 'RULE', now, event.metaMid || event.eventKey);
    }

    // 2. Caminho rápido determinístico (<10ms): Aceite em WAIT_INTEREST -> OFERTA VALIDADA
    if (conv.stage === 'WAIT_INTEREST' && (YES_ACCEPT_REGEX.test(text) || ASK_LINK_REGEX.test(text))) {
      return this.sendValidatedOffer(conv, event, isNatalCampaign, 'RULE', now);
    }

    // 3. Caminho rápido determinístico: Aceite ou pedido de link em OFFER_SENT (ou repetição em LINK_SENT -> bloqueado por idempotência)
    if (
      !isB2cCampaign &&
      (conv.stage === 'OFFER_SENT' || conv.stage === 'LINK_SENT') &&
      (YES_ACCEPT_REGEX.test(text) || ASK_LINK_REGEX.test(text))
    ) {
      return this.sendValidatedLink(conv, event, isNatalCampaign ? 'NATAL229' : 'STANDARD229', 'LINK', 'RULE', now);
    }

    // 4. Caminho rápido determinístico: Aceite do downsell de 2 caixas -> LINK 2 CAIXAS
    if (conv.stage === 'DOWNSELL_OFFERED' && (YES_ACCEPT_REGEX.test(text) || ASK_LINK_REGEX.test(text))) {
      return this.sendValidatedLink(conv, event, 'DOWNSELL119', 'DOWNSELL_LINK', 'RULE', now);
    }

    // 5. Pedido explícito de 1 caixa -> no funil creator continua HUMAN (regra: 1 caixa TeamFollow é só manual);
    // em conversa B2C já ativa envia link da loja pública (1 caixa R$79,90 + R$9,90 frete)
    if (EXPLICIT_ONE_BOX_REGEX.test(text)) {
      if (conv.activeCampaign === 'B2C_LOJA') {
        return this.sendB2cStoreLink(conv, event, 'RULE', now);
      }
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = 'explicit_one_box_manual';
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: 'explicit_one_box_manual' };
    }

    // 6. Objeção de preço explícita após oferta -> DOWNSELL 2 caixas validado
    if (
      !isB2cCampaign &&
      (conv.stage === 'OFFER_SENT' || conv.stage === 'LINK_SENT') &&
      PRICE_OBJECTION_REGEX.test(text)
    ) {
      return this.sendValidatedDownsell(conv, event, 'RULE', now);
    }

    // 7. Saudação isolada sem contexto (regra 01/12: NÃO disparar convite comercial em saudação solta)
    if (SIMPLE_GREETING_REGEX.test(text) && conv.stage === 'NEW') {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'GREETING',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: 'Oii! Aqui é a Camille da Follow 🧡 Como posso te ajudar hoje?',
        decisionSource: 'RULE',
        now,
      });
    }

    // 8. Respostas salvas determinísticas de alta precisão (custo IA = R$ 0)
    if (PRODUCT_COMPARE_REGEX.test(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_PRODUCT',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.productExplain,
        decisionSource: 'RULE',
        now,
      });
    }
    if (PRODUCT_EXPLORE_REGEX.test(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_EXPLORE',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.productExplore,
        decisionSource: 'RULE',
        now,
      });
    }
    if (!isB2cCampaign && COMMISSION_QUESTION_REGEX.test(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_COMMISSION',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.objectionCommission,
        decisionSource: 'RULE',
        now,
      });
    }
    if (!isB2cCampaign && FILTER_OBJECTION_REGEX.test(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'OBJECTION_FILTER',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.objectionFilter,
        decisionSource: 'RULE',
        now,
      });
    }

    // 9. Cérebro de IA (Gemini / Fallback): quebra objeções livres e identifica clientes fora do Ritual
    const recent = await this.repo.getRecentLedger(conv.igUserId, 12);
    const aiDecision = await this.ai.decide({
      conversation: conv,
      recentMessages: recent,
      incomingText: text,
    });

    if (aiDecision.action === 'NO_REPLY') {
      return { status: 'IGNORED', reason: `ai_no_reply:${aiDecision.intentTag}` };
    }

    if (aiDecision.action === 'PURCHASE_CONFIRMED') {
      await this.repo.cancelPendingFollowups(conv.igUserId, 'purchase_reported');
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'PURCHASE_CONFIRMED',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.purchaseConfirmedReply,
        decisionSource: 'AI_ROUTING',
        now,
      });
    }

    if (aiDecision.action === 'HANDOFF_HUMAN') {
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = `ai_handoff:${aiDecision.intentTag}`;
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: conv.holdReason };
    }

    if (isB2cCampaign && aiDecision.action !== 'REPLY_ONLY' && aiDecision.action !== 'SEND_B2C_STORE') {
      return { status: 'HELD', reason: 'b2c_creator_action_blocked' };
    }

    if (aiDecision.action === 'SEND_INVITE') {
      const res = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'INVITE',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.inviteStandard,
        decisionSource: 'AI_ROUTING',
        now,
      });
      if (res.status === 'PROCESSED') {
        conv.stage = 'WAIT_INTEREST';
        await this.repo.upsertConversation(conv);
      }
      return res;
    }

    if (aiDecision.action === 'SEND_OFFER') {
      return this.sendValidatedOffer(conv, event, isNatalCampaign, 'AI_OBJECTION', now);
    }

    if (aiDecision.action === 'SEND_LINK') {
      return this.sendValidatedLink(
        conv,
        event,
        isNatalCampaign ? 'NATAL229' : 'STANDARD229',
        'LINK',
        'AI_OBJECTION',
        now,
      );
    }

    if (aiDecision.action === 'SEND_DOWNSELL') {
      return this.sendValidatedDownsell(conv, event, 'AI_OBJECTION', now);
    }

    if (aiDecision.action === 'SEND_DOWNSELL_LINK') {
      return this.sendValidatedLink(conv, event, 'DOWNSELL119', 'DOWNSELL_LINK', 'AI_OBJECTION', now);
    }

    if (aiDecision.action === 'SEND_B2C_STORE') {
      return this.sendB2cStoreLink(conv, event, 'AI_ROUTING', now);
    }

    // REPLY_ONLY com resposta contextual gerada pela IA (dentro das regras oficiais)
    if (aiDecision.replyText) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: `AI_${aiDecision.intentTag.toUpperCase().slice(0, 24)}`,
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: aiDecision.replyText,
        decisionSource: 'AI_OBJECTION',
        now,
      });
    }

    return { status: 'IGNORED', reason: 'no_action_needed' };
  }

  private async validateCommercialOffer(
    offerCode: string,
    now: Date,
  ): Promise<{ ok: true; offer: OfferConfig } | { ok: false; reason: string }> {
    const offer = await this.repo.getOffer(offerCode);
    if (!offer) return { ok: false, reason: `offer_missing:${offerCode}` };
    if (!offer.active) return { ok: false, reason: `offer_inactive:${offerCode}` };
    if (offer.validUntilUtc.getTime() < now.getTime()) {
      return { ok: false, reason: `offer_expired:${offerCode}` };
    }
    if (!offer.lastYampiOk) {
      return { ok: false, reason: `offer_yampi_divergent:${offerCode}` };
    }
    return { ok: true, offer };
  }

  private async sendValidatedOffer(
    conv: ConversationRecord,
    event: NormalizedEvent,
    isNatal: boolean,
    source: DecisionSource,
    now: Date,
  ): Promise<ProcessOutcome> {
    const offerCode = isNatal ? 'NATAL229' : 'STANDARD229';
    const check = await this.validateCommercialOffer(offerCode, now);
    if (!check.ok) {
      conv.holdReason = check.reason;
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: check.reason };
    }

    const rendered = renderOfferMessage(check.offer, isNatal);
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: 'OFFER',
      campaignCode: conv.activeCampaign,
      offerVersion: check.offer.version,
      triggerRef: conv.activeCampaign, // 1 oferta por campanha (anti-duplicação)
      text: rendered,
      decisionSource: source,
      now,
    });

    if (res.status === 'PROCESSED') {
      conv.stage = 'OFFER_SENT';
      conv.holdReason = undefined;
      await this.repo.upsertConversation(conv);
      // Ação 1: agenda follow-up inteligente de 3h mesmo sem dm_read (se dm_read chegar antes, antecipa para 15min)
      await this.repo.scheduleFollowup({
        igUserId: conv.igUserId,
        stage: 'OFFER',
        scheduledFor: new Date(now.getTime() + 3 * 60 * 60_000),
        status: 'PENDING',
      });
    }
    return res;
  }

  private async sendValidatedDownsell(
    conv: ConversationRecord,
    event: NormalizedEvent,
    source: DecisionSource,
    now: Date,
  ): Promise<ProcessOutcome> {
    const check = await this.validateCommercialOffer('DOWNSELL119', now);
    if (!check.ok) {
      conv.holdReason = check.reason;
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: check.reason };
    }

    const rendered = renderOfferMessage(check.offer, false);
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: 'DOWNSELL',
      campaignCode: conv.activeCampaign,
      offerVersion: check.offer.version,
      triggerRef: conv.activeCampaign,
      text: rendered,
      decisionSource: source,
      now,
    });

    if (res.status === 'PROCESSED') {
      conv.stage = 'DOWNSELL_OFFERED';
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async sendB2cStoreLink(
    conv: ConversationRecord,
    event: NormalizedEvent,
    source: DecisionSource,
    now: Date,
    explicitRequestRef?: string,
  ): Promise<ProcessOutcome> {
    const rendered = renderB2cStoreMessage();
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: 'B2C_STORE_LINK',
      campaignCode: 'B2C_LOJA',
      offerVersion: 'B2C-2026-12-01',
      triggerRef: explicitRequestRef || 'B2C_LOJA',
      text: rendered,
      decisionSource: source,
      now,
    });
    if (res.status === 'PROCESSED' && !explicitRequestRef) {
      conv.activeCampaign = 'B2C_LOJA';
      conv.stage = 'LINK_SENT';
      conv.holdReason = undefined;
      await this.repo.upsertConversation(conv);
      await this.repo.scheduleFollowup({
        igUserId: conv.igUserId,
        stage: 'CHECKOUT',
        scheduledFor: new Date(now.getTime() + 15 * 60_000),
        status: 'PENDING',
      });
    }
    return res;
  }

  private async sendValidatedLink(
    conv: ConversationRecord,
    event: NormalizedEvent,
    offerCode: string,
    stepName: 'LINK' | 'DOWNSELL_LINK',
    source: DecisionSource,
    now: Date,
  ): Promise<ProcessOutcome> {
    const check = await this.validateCommercialOffer(offerCode, now);
    if (!check.ok) {
      conv.holdReason = check.reason;
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: check.reason };
    }

    const rendered = renderCheckoutLinkMessage(check.offer);
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName,
      campaignCode: conv.activeCampaign,
      offerVersion: check.offer.version,
      triggerRef: conv.activeCampaign,
      text: rendered,
      decisionSource: source,
      now,
    });

    if (res.status === 'PROCESSED') {
      conv.stage = stepName === 'LINK' ? 'LINK_SENT' : 'DOWNSELL_LINK_SENT';
      await this.repo.upsertConversation(conv);
      // Agenda follow-up único de checkout após 15 min
      await this.repo.scheduleFollowup({
        igUserId: conv.igUserId,
        stage: 'CHECKOUT',
        scheduledFor: new Date(now.getTime() + 15 * 60_000),
        status: 'PENDING',
      });
    }
    return res;
  }

  private isAllowedInCanary(event: NormalizedEvent, campaignCode: string): boolean {
    if (this.config.canaryAllowlist.length === 0) return false;
    return this.config.canaryAllowlist.some(
      (token) =>
        token === campaignCode ||
        token === event.mediaId ||
        token === event.igUserId ||
        (token.toUpperCase() === 'NATAL' && campaignCode === 'NATAL2026'),
    );
  }

  /**
   * Barreira transacional de envio:
   * 1. Reserva intenção por idempotencyKey (impede envio duplo em concorrência ou restart).
   * 2. Respeita DRY_RUN / CANARY / LIVE.
   * 3. Em caso de timeout/erro 5xx, marca UNCERTAIN e retém a conversa sem reenviar cegamente.
   */
  private async executeSafeSend(params: {
    conv: ConversationRecord;
    event: NormalizedEvent;
    channel: SendChannel;
    stepName: string;
    campaignCode: string;
    offerVersion?: string;
    triggerRef: string;
    text: string;
    decisionSource: DecisionSource;
    now: Date;
  }): Promise<ProcessOutcome> {
    const idempotencyKey = `${params.conv.igUserId}:${params.campaignCode}:${params.stepName}:${params.triggerRef}`;

    const reservation = await this.repo.reserveSendIntent({
      idempotencyKey,
      igUserId: params.conv.igUserId,
      channel: params.channel,
      stepName: params.stepName,
      campaignCode: params.campaignCode,
      offerVersion: params.offerVersion,
      status: 'RESERVED',
      renderedText: params.text,
      decisionSource: params.decisionSource,
    });

    if (!reservation.reserved) {
      return {
        status: 'IGNORED',
        reason: `duplicate_intent:${reservation.existing?.status || 'exists'}`,
      };
    }

    const shouldSendLive =
      this.config.engineMode === 'LIVE' ||
      (this.config.engineMode === 'CANARY' &&
        this.isAllowedInCanary(params.event, params.campaignCode));

    if (!shouldSendLive) {
      await this.repo.completeSendIntent(idempotencyKey, 'DRY_RUN');
      await this.repo.appendLedgerMessage({
        igUserId: params.conv.igUserId,
        direction:
          params.channel === 'COMMENT_PUBLIC_REPLY' ? 'OUTBOUND_PUBLIC_REPLY' : 'OUTBOUND_BOT',
        stepName: params.stepName,
        campaignCode: params.campaignCode,
        bodyText: params.text,
        occurredAt: params.now,
      });
      return { status: 'PROCESSED', action: `DRY_RUN_${params.stepName}` };
    }

    let sendRes;
    if (params.channel === 'COMMENT_PRIVATE_REPLY' && params.event.commentId) {
      sendRes = await this.meta.sendPrivateReplyToComment(params.event.commentId, params.text);
    } else if (params.channel === 'COMMENT_PUBLIC_REPLY' && params.event.commentId) {
      sendRes = await this.meta.sendPublicCommentReply(params.event.commentId, params.text);
    } else {
      sendRes = await this.meta.sendDirectMessage(params.conv.igUserId, params.text);
    }

    if (sendRes.ok) {
      await this.repo.completeSendIntent(idempotencyKey, 'SENT', {
        metaMessageId: sendRes.messageId,
      });
      await this.repo.appendLedgerMessage({
        igUserId: params.conv.igUserId,
        direction:
          params.channel === 'COMMENT_PUBLIC_REPLY' ? 'OUTBOUND_PUBLIC_REPLY' : 'OUTBOUND_BOT',
        metaMid: sendRes.messageId,
        commentId: params.event.commentId,
        stepName: params.stepName,
        campaignCode: params.campaignCode,
        bodyText: params.text,
        occurredAt: params.now,
      });
      params.conv.lastOutboundAt = params.now;
      return {
        status: 'PROCESSED',
        action: `SENT_${params.stepName}`,
        metaMessageId: sendRes.messageId,
      };
    }

    if (sendRes.uncertain) {
      await this.repo.completeSendIntent(idempotencyKey, 'UNCERTAIN', {
        errorDetail: `${sendRes.errorCode}: ${sendRes.errorMessage}`,
      });
      params.conv.holdReason = 'uncertain_send';
      await this.repo.upsertConversation(params.conv);
      return { status: 'HELD', reason: 'uncertain_send' };
    }

    await this.repo.completeSendIntent(idempotencyKey, 'FAILED', {
      errorDetail: `${sendRes.errorCode}: ${sendRes.errorMessage}`,
    });
    return { status: 'HELD', reason: `meta_error:${sendRes.errorCode}` };
  }
}
