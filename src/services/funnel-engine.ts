import {
  giftQuestion, giftResponse, LIVE21_CONFIRM_TEXT, inReminderReach, inviteWindow, liveExtra, liveGiftSupport, liveInvite,
  liveNegative, liveRequest, liveScheduleQuestion, LIVE21, LIVE21_INVITE, LIVE21_POSTS,
  LIVE21_REMINDER, LIVE21_REMINDER_TEXT, LIVE21_PUBLIC_TEXT, LIVE21_PUBLIC_ENABLED, LIVE21_DEFER_COMMENTS_FROM, nativeReminderWindow, reminderWindow, type Live21Entry,
} from './live2112.ts';
import {
  STORY_EMOJI_2312_CAMPAIGN,
  STORY_EMOJI_2312_HOOK_COPY,
  STORY_EMOJI_2312_HOOK_STEP,
  STORY_EMOJI_2312_LINK_COPY,
  STORY_EMOJI_2312_LINK_STEP,
  STORY_EMOJI_2312_WINNER_DETAILS_COPY,
  STORY_EMOJI_2312_WINNER_STEP,
  STORY_EMOJI_2312_WINNER_UID,
  acceptsStoryEmoji2312Offer,
  isStoryEmoji2312EntryWindow,
  isStoryEmoji2312ReplyWindow,
  isStoryEmoji2312WinnerReplyWindow,
} from './story-emoji-2312.ts';
import {
  STORY_14DIAS_CAMPAIGN,
  STORY_14DIAS_GIFT_REPLY_AWAITING,
  STORY_14DIAS_GIFT_REPLY_SENT,
  STORY_14DIAS_GREETING_AWAITING,
  STORY_14DIAS_HOOK_COPY,
  STORY_14DIAS_HOOK_STEP,
  STORY_14DIAS_LINK_COPY,
  STORY_14DIAS_LINK_STEP,
  STORY_14DIAS_PAYMENT_REPLY_AWAITING,
  STORY_14DIAS_PAYMENT_REPLY_SENT,
  acceptsStory14DiasOffer,
  explicitlyRequestsStory14DiasLink,
  getStory14DiasMeta,
  isStory14DiasEntryWindow,
  isStory14DiasGiftQuestion,
  isStory14DiasPaymentQuestion,
  isStory14DiasReplyWindow,
} from './story-promo-14dias.ts';
import { createHash } from 'node:crypto';
import {
  B2C_STORE_URL,
  BRINDE_GARRAFA28_URL,
  COMMENT_WINDOW_DAYS,
  isBrindeTrigger,
  isReviewedRitualComment,
  DM_WINDOW_HOURS,
  HUMAN_PAUSE_MINUTES,
  OFFICIAL_COPIES,
  PUBLIC_COMMENT_ACK,
  REEL_WINDOW_HOURS,
  TRIGGER_KEYWORDS,
  parseB2cKitSelection,
  renderB2cKitLinkMessage,
  renderB2cStoreMessage,
  renderBrindeOfferMessage,
  renderCheckoutLinkMessage,
  renderInviteNatal,
  NATAL_BONUS_END, COPO_REPLY,
  renderOfferMessage,
  renderProactiveVideoInvite,
  type B2cKitChoice,
} from '../config/knowledge-base.ts';
import type { AppConfig } from '../config/env.ts';
import type { EngineRepository } from '../db/repository.ts';
import type {
  ConversationRecord,
  DecisionSource,
  LedgerMessage,
  NormalizedEvent,
  OfferConfig,
  SendChannel,
} from '../types.ts';
import type { AiBrain } from './ai-brain.ts';
import { isStoreKeyword } from './commercial-entry.ts';
import { checkCreatorRadar } from './creator-radar.ts';
import { creatorShippingIssue, type CreatorShippingIssue } from './creator-shipping-issue.ts';
import {
  isLive1212ApprovedInvite, isLive1212InviteOpen, isLive1212InviteTime, isLive1212OfferActive,
  isLive1212OfferTrigger, isLive1212RelatedQuestion, isLive1212ReplyCandidate, isReplyToLive1212Invite, live1212InviteName,
  LIVE1212_INVITE_SCOPE, LIVE1212_INVITE_STEP, LIVE1212_OFFER_CAMPAIGN, LIVE1212_OFFER_COPY, LIVE1212_OFFER_STEP,
  live1212ReminderText, live1212Window, resolveLive1212Acceptance, LIVE1212_CAMPAIGN, LIVE1212_CLOSES,
  LIVE1212_INVITES_FROM, LIVE1212_STEP, type Live1212Recipient,
} from './live1212.ts';
import { isSoftDeferral,scheduleStrategic } from './strategic-followups.ts';
import { P0_DIRECT_SCOPE,P0_LEGACY_HOLDS,P0_RECOVERY_WINDOW_MS } from './p0-direct-recovery.ts';
import { LABEL_REPLIES, labelTopic, looksLikeLabelOutput, officialLabelTopicForDraft, validateOutboundSafety } from './product-label.ts';
import { extractInstagramShareReferencesFromText, parseMetaWebhookPayload, type MetaClient, type NativeDirectMessage } from './meta-client.ts';

const OPT_OUT_REGEX =
  /\b(nao quero|não quero|para de|parar de|stop|cancelar|sem interesse|nao tenho interesse|não tenho interesse|obrigad[oa],?\s*n[aã]o|n[aã]o[,.!\s]+obrigad[oa])\b/i;

const HEALTH_OR_SENSITIVE_REGEX =
  /\b(gestante|gravida|grávida|amamentando|lactante|alergia|alergico|alérgico|cirurgia|remedio|remédio|medicamento|diabetes|pressao alta|pressão alta|medico|médico|menor de idade|16 anos|17 anos|18 anos)\b/i;

const COMPLAINT_OR_B2B_REGEX =
  /\b(reclamacao|reclamação|procon|atrasado|nao chegou|não chegou|veio quebrado|veio errado|estorno|reembolso|atacado|revenda|distribuidor|loja fisica|loja física)\b/i;

const YES_ACCEPT_REGEX =
  /^(sim+|s|siim+|claro|quero(\s+sim|\s+muito)?|pode(\s+passar|\s+mandar|\s+enviar)?|manda|envia|me\s+envia|bora|vamos|com\s+certeza|topo|aceito|tenho\s+interesse|faz\s+sentido|por\s+favor|pfv|manda\s+o\s+link|quero\s+o\s+link)([\s,!?.🧡✨👍😍]+(quero|sim|pode\s+passar|pode\s+mandar|pode\s+enviar|manda|envia|por\s+favor|pfv|o\s+link|claro))*[\s!?.🧡✨👍😍]*$/i;

const ASK_LINK_REGEX =
  /\b(manda o link|envia o link|quero o link|passa o link|link do ritual|link pra comprar|como compro|onde compro|quero fechar|quero garantir|vou comprar|quero iniciar)\b/i;

const DIRECT_CHECKOUT_REQUEST =
  /^(?:por favor[,\s]+)?(?:(?:pode\s+)?(?:me\s+)?(?:manda[r]?|envia[r]?|passa[r]?)\s+(?:pra mim\s+)?(?:o\s+)?link|quero\s+(?:receber\s+)?o\s+link|qual\s+(?:[ée]\s+)?o\s+link(?:\s+(?:pra|para)\s+comprar)?|como\s+(?:eu\s+)?compro|onde\s+(?:eu\s+)?compro)(?:\s+(?:do ritual|de compra|pra comprar|para comprar|amiga|das (?:duas|2|quatro|4) caixas|por favor|pfv))*[\s!?.,🧡✨👍😍]*$/iu;
const DIRECT_OFFER_REQUEST =
  /^(?:qual (?:[ée] )?(?:o (?:valor|preço)|a condi[çc][ãa]o|(?:[ée] )?(?:a |essa )?proposta)|quanto (?:custa|fica|sai)|(?:pode (?:me )?(?:passar|mandar|enviar|explicar|contar)(?: por favor| sim)?|quero (?:saber|conhecer|ver)|gostaria de (?:saber|conhecer)|(?:me )?(?:passa|manda|explica|conta))(?:(?: por favor)? (?:o valor|o preço|a condi[çc][ãa]o|a proposta|os detalhes))?)(?: d[oa] (?:ritual(?: 28 dias)?|parceria|kit|oferta))?(?: sim)?(?:[,\s]+(?:por favor|por gentileza|pfv))?[\s!?.,]*$/iu;
const INVITE_CONVERSATIONAL_ACCEPTANCE =
  /^(?:sim[\s,.!]+pode(?:[\s,.!]+sim)?|pode(?:[\s,.!]+sim)?[\s,.!]+vamos ver como e|vamos ver como e)[\s,.!]*$/;
const EXPLICIT_DOWNSIZE_REQUEST =
  /^(?:(?:eu )?(?:quero|prefiro|gostaria d[ae]|pode me (?:mostrar|passar|mandar|enviar|explicar|falar)|tenho interesse (?:em|na|no))\s+)?(?:(?:a de|o kit de|a opcao d[ae]|essa d[ae]|a segunda opcao d[ae])\s+)?(?:duas|2) caixas(?:\s+(?:por favor|pra comecar|pfv))?[\s,.!?]*$/;
const SMALLER_OPTION_REQUEST =
  /^(?:(?:sim[\s,.!]+)?(?:eu )?(?:quero|prefiro|gostaria|tenho interesse|pode me (?:mostrar|passar|mandar|enviar|explicar|falar)|me (?:mostra|passa|manda|envia|explica|fala|conta))\s+(?:(?:de|em)\s+)?(?:(?:ver|conhecer|saber|receber)\s+)?(?:(?:sobre|de|da)\s+)?)?(?:(?:a|essa|aquela)\s+)?(?:opcao (?:menor|mais em conta|mais acessivel|com menos caixas|de (?:duas|2) caixas)|(?:segunda|2a|2ª|outra) opcao|menor proposta|proposta menor)(?:\s+(?:por favor|pfv|tambem|sim))?[\s,.!?]*$/;
const ASK_ABOUT_SMALLER_OPTION =
  /^(?:(?:sim[\s,.!]+)?ficou(?: sim+| um pouco| puxado| pesado)?|ficou sim+|(?:sim[\s,.!]+)?(?:me )?(?:fala|diz|conta|explica|mostra|passa|manda) (?:mais )?(?:sobre )?(?:qual(?: e| seria)? )?(?:(?:a|essa|aquela) )?(?:opcao(?: menor| de (?:duas|2) caixas)?|segunda opcao|outra opcao|menor proposta)(?: seria)?|(?:sim[\s,.!]+)?qual(?: e| seria) (?:a |essa |aquela )?(?:opcao(?: menor)?|segunda opcao|outra opcao)|(?:sim[\s,.!]+)?(?:como funciona )?(?:a |essa |aquela )?(?:segunda opcao|opcao menor|outra opcao|de (?:duas|2) caixas)|(?:sim[\s,.!]+)?(?:eu )?(?:quero|gostaria de|tenho interesse em) (?:conhecer|ver|saber)(?: sobre)? (?:a |essa |aquela )?(?:segunda opcao|opcao menor|outra opcao|menor)|(?:sim[\s,.!]+)?(?:pode )?(?:me )?(?:mandar?|passar?|enviar?|mostrar?|apresentar?) (?:a |as |essa )?(?:menor proposta|proposta menor|opcao menor|segunda opcao|outras? opcoes?)(?: tambem)?)(?: por favor(?:zinho)?| pfv)?[\s,.!?]*$/;
const MISSING_CHECKOUT_LINK =
  /^(?:(?:oi+|ola)(?: camille)?[\s,.!]+)?(?:(?:desculpa|perdao)(?:[\s,.!]+(?:mas|eu))?[\s,.!]+)?(?:eu )?(?:(?:ainda )?nao recebi (?:o )?link|(?:o )?link nao (?:chegou|abre|abriu|funciona|funcionou)|(?:o )?link expirou|nao (?:consegui|consigo) abrir (?:o )?link)(?: (?:de compra|do ritual|da loja|das (?:duas|2|quatro|4) caixas))?(?: (?:ainda|aqui|por aqui))?[\s,.!?]*$/;
const DEFERRED_OR_COMPETING_REQUEST =
  /\b(?:mais tarde|agora nao|nao (?:agora|vou|posso|preciso|consigo|quero)|vou pensar|depois eu|deixa pra depois|comissao|meu (?:cupom|link)|nao recebi (?:o )?(?:produto|pedido|copo|kit|caixas)|(?:e|mas) (?:como|quando|qual|onde|quanto|pode parcelar))\b|\?\s*\S/;
const CREATOR_SUPPORT_REGEX =
  /\b(meu cupom|meu link de divulga[çc][ãa]o|minha comiss[ãa]o|minhas comiss[õo]es|minha reposi[çc][ãa]o|j[aá] sou (?:creator|parceir[ao])|j[aá] (?:postei|publiquei|marquei|repostei)|(?:postei|publiquei|repostei) (?:o |meu |um )?(?:reel|story|stories|v[ií]deo|conte[uú]do|corrigido)|postei corrigido|envio do v[ií]deo|enviar (?:o |esse )?v[ií]deo|mandei o v[ií]deo|enviei o v[ií]deo|marquei voc[eê]s|meu acesso (?:ao|no) portal)\b/i;
const CREATOR_ENTRY_REGEX =
  /\b(como (?:fa[çc]o|posso) (?:pra|para) (?:ser|virar)|quero (?:ser|virar|fazer)|tenho interesse (?:em|na)|gostaria de (?:ser|fazer)|proposta de)\b.{0,38}\b(creator|ugc|parceria|parceir[ao])\b/i;
const CREATOR_SOFT_INTEREST_REGEX =
  /\b(creator|ugc|parceria|parceir[ao]|teamfollow|ritual|publi|divulgar|indicar|embaixador[ae]?|participar do programa|fazer parte)\b/i;
const CREATOR_SALES_TEXT =
  /follownutrition\.com\.br\/ritual28|seguro\.follownutrition\.com\.br|posso te passar a condi[çc][ãa]o|seu primeiro ritual|quer que eu te envie o link|condi[çc][ãa]o (?:especial )?de (?:compra|creators|criadora)|R\$\s*(?:233[,.]92|226[,.]90|229[,.]90|119(?:[,.]00)?|249[,.]90)\b/i;
const RITUAL_INBOUND_TOPIC = /\b(?:ritual|hydro\s*glow)\b/i;
const RITUAL_PAYMENT_FAQ = 'No checkout, você pode pagar em até 2x sem juros no cartão ou com 3% de desconto no Pix. 🧡';
const SHIPPING_FAQ = 'Pedidos aprovados até as 11h (horário de Brasília) são despachados no mesmo dia útil. Pra ver em quantos dias chega, é só informar seu CEP no checkout 🧡';
const SHIPPING_QUESTION = /\b(?:prazo (?:de |da |para a |pro )?(?:entrega|envio)|(?:quantos dias|quanto tempo)(?:[^.!?]{0,35})\b(?:chegar?|chega|entregar?|entrega|despachar?|envia[r]?)\b|quanto (?:tempo )?demora (?:pra|para) (?:chegar|entregar)|quando (?:chega|entrega)|tempo de entrega)\b/;
const ORDER_SUPPORT = /\b(?:meu pedido|minha encomenda|minha entrega|meu rastreio|rastrear|ja (?:comprei|paguei)|pedido #[0-9]+)\b/;
const DEFERRED_ACK = 'Claro, olha com calma! Se surgir qualquer dúvida, me chama por aqui 🧡';
const UNAUTHORIZED_REPLY_SALES_TEXT =
  /follownutrition\.com\.br\/ritual28|seguro\.follownutrition\.com\.br|quer que eu te envie o link|posso te passar a condi[çc][ãa]o|seu primeiro ritual/i;
const AI_EXPLICIT_OFFER_INTENT =
  /\b(?:condicao|proposta|valor|preco|detalhes|participar|entrar|comecar|conhecer a condicao|saber o valor|quanto custa|quanto fica|como funciona|como faco|como ganho|como ganhar|como consigo|como faz|me mostra|pode mostrar|me conta|me explica|saber mais|quero saber|quero ver)\b/;
const AI_EXPLICIT_LINK_INTENT =
  /\b(?:link|fechar|garantir|comprar|iniciar|finalizar|adquirir|checkout|fazer o pedido|passar o cartao|pagar)\b/;
const POSITIVE_EMOJI_ACCEPT = /^(?:👍|👌|✅)(?:[\s\uFE0F\u200D\p{Emoji_Modifier}])*$/u;
const ONLY_EMOJI_OR_PUNCT = /^[\s\p{Extended_Pictographic}\p{Emoji_Component}\uFE0F\u200D\p{P}\p{S}]+$/u;
const META_RETRYABLE_ERROR_CODES = new Set(['4', '17', '32', '613', '429']);
const SENSITIVE_AI_HANDOFF_REGEX = /(?:SAUDE|HEALTH|MENOR_DE_IDADE|RECLAMACAO|SUPORTE_PEDIDO|B2B|SENSITIVE_REVIEW)/i;

const PRICE_OBJECTION_REGEX =
  /\b(pesou|pesad[oa]|caro|muito caro|puxado|sem grana|sem dinheiro|fora do orcamento|fora do orçamento|nao cabe no bolso|não cabe no bolso|mais barato|menor valor|menos caixas|valor alto|preço alto|achei alto|ficou alto|ficou salgado|mais em conta|mais acess[ií]vel|op[çc][ãa]o menor|segunda op[çc][ãa]o|2[ªa] op[çc][ãa]o|outra op[çc][ãa]o|outras? op[çc][õo]es?|op[çc][ãa]o de (?:duas|2) caixas|essa de (?:duas|2) caixas|n[aã]o consigo investir|n[aã]o consigo esse valor|n[aã]o posso investir|n[aã]o tenho esse valor|sem condi[çc][õo]es (?:agora|no momento)|fora das minhas condi[çc][õo]es|(?:quero|prefiro|tem|quanto (?:custa|fica|sai)|como funciona|conhecer|ver|saber) (?:s[oó] |as |a |essa )?(?:duas|2) caixas)\b/i;

function stripLeadingGreeting(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .trim()
    .replace(
      /^(?:(?:oi+e?|ol[aá]+|bom dia+|boa tarde+|boa noite+)(?:,?\s+camille)?[!.,\s]+|(?:tudo bem|td bem|tudo bom|prazer)(?:\s+por\s+a[ií])?[?!.,\s]+)+/iu,
      '',
    )
    .trim();
}

function requestsSmallerOffer(text: string): boolean {
  const clean = stripLeadingGreeting(text);
  const plain = plainMessage(clean);
  if (PRICE_OBJECTION_REGEX.test(clean) ||
      /\batualmente (?:esse|este|o) (?:valor|investimento)(?: (?:fica|esta|ta|e) muito(?: acima\b| dificil\b|[.!…\s]*$)|[.!…\s]*$)/.test(plain)) {
    return !/\b(?:comissao|meu (?:cupom|link)|nao recebi (?:o )?(?:produto|pedido|copo|kit|caixas))\b/.test(plain);
  }
  return !DEFERRED_OR_COMPETING_REQUEST.test(plain) &&
    (EXPLICIT_DOWNSIZE_REQUEST.test(plain) || SMALLER_OPTION_REQUEST.test(plain));
}

function asksAboutSmallerOption(text: string): boolean {
  const clean = stripLeadingGreeting(text);
  return ASK_ABOUT_SMALLER_OPTION.test(plainMessage(clean).replace(/[,!]+/g, ' ').replace(/\s+/g, ' ').trim());
}

function offersSmallerOption(text: string): boolean {
  return /\b(?:tenho|temos|posso (?:te )?(?:passar|apresentar|mostrar)) (?:uma |a )?(?:opcao menor|menor proposta|proposta menor|segunda opcao|opcao de (?:duas|2) caixas)\b/.test(plainMessage(text));
}

const EXPLICIT_ONE_BOX_REGEX = /\b(1 caixa|uma caixa|so uma|só uma|avulsa)\b/i;
const GIFT_ONE_BOX_CONTEXT_REGEX = /\b(ganh(?:ar|e|ei|ando)|receb(?:er|a)|sorteio|brinde|presente|gr[aá]tis|de gra[çc]a)\b.{0,24}\b(1 caixa|uma caixa)\b/i;
const VAGUE_UNDECIDED_REGEX = /^(?:(?:oi+|ola|bom dia|boa tarde|boa noite)[\s,.!]+)*(?:ainda\s+n[aã]o\s+sei|n[aã]o\s+sei\s+ainda|vou\s+pensar|preciso\s+pensar|estou\s+pensando|to\s+pensando|vou\s+ver)[\s!?.🧡✨😅🤔]*$/i;

function analyzeCompositeQuestion(plain: string) {
  const asksOfferOrPrice =
    /\b(?:qual (?:e )?o valor|quais (?:sao )?os valores|valor(?:es)?|preco|quanto custa|quanto fica|detalhes|condicao(?: especial)?|me passa os detalhes|passa os detalhes|como funciona o ritual)\b/.test(
      plain,
    );
  const asksPayment =
    /\b(?:formas? de pagamento|parcelamento|parcelar|quantas vezes|sem juros|cartao|pix|boleto)\b/.test(plain);
  const asksContentsOrProduct =
    /\b(?:o que (?:exatamente )?vem|vem nas (?:4|quatro|2|duas) caixas|o que (?:e|tem|contem|vem no)|sabor|ingredientes|composicao|saches?|colageno|eletrolitos?)\b/.test(
      plain,
    );
  const asksRefill =
    /\b(?:reposicao|repor|mes seguinte|depois dos 28 dias|apos(?: os)? 28 dias|quantos (?:videos?|conteudos?|reels?)|o que precisa postar)\b/.test(
      plain,
    );
  const asksCommission = /\b(?:comissao|porcentagem|quanto ganha|cupom)\b/.test(plain);
  const asksShipping = SHIPPING_QUESTION.test(plain);
  const asksTwoBoxes = /\b(?:2|duas)\s*caixas?\b/.test(plain);
  const topicCount = [
    asksOfferOrPrice,
    asksPayment,
    asksContentsOrProduct,
    asksRefill,
    asksCommission,
    asksShipping,
  ].filter(Boolean).length;
  return {
    asksOfferOrPrice,
    asksPayment,
    asksContentsOrProduct,
    asksRefill,
    asksCommission,
    asksShipping,
    asksTwoBoxes,
    topicCount,
    isMultiQuestion: topicCount >= 2,
  };
}

function isExplicitOneBoxRequest(text: string): boolean {
  return EXPLICIT_ONE_BOX_REGEX.test(text) && !GIFT_ONE_BOX_CONTEXT_REGEX.test(text);
}

const COMMISSION_QUESTION_REGEX = /\b(comissao|comissão|porcentagem|quanto ganha|quanto pago|cupom)\b/i;
const FILTER_OBJECTION_REGEX = /\b(pagar pra|pagar para|tenho que comprar|tem que comprar|tem q comprar|precisa comprar|preciso comprar|tem que pagar|tem q pagar|precisa pagar|preciso pagar|receber de graca|receber de graça|e de graca|é de graça|e gratis|é grátis|nao e gratis|não é grátis|e pago|é pago|publi paga|so permuta|só permuta)\b/i;
const GARRAFA_HOOK_FILTER_REPLY = [
  'A Garrafa Follow 600 ml + Adesivos vão de brinde grátis, sim! 🧡 Ela acompanha o seu primeiro Ritual de 28 dias no #teamFollow, que é comprado em uma condição especial de criadora (assim você testa o HydroGlow na prática antes de indicar, e nos meses seguintes recebe reposição gratuita cumprindo os conteúdos).',
  '',
  'Quer que eu te passe os valores dessa condição especial?',
].join('\n');
const PRODUCT_COMPARE_REGEX = /\b(colageno|colágeno).*(eletrolito|eletrólito)|(eletrolito|eletrólito).*(colageno|colágeno)\b/i;
const PRODUCT_EXPLORE_REGEX =
  /\b(?:conhecer(?:\s+melhor)?\s+(?:o\s+)?(?:produto|h[iydu]dro\s*glow)|saber\s+mais\s+sobre\s+(?:o\s+)?(?:produto|h[iydu]dro\s*glow)|ver\s+um\s+pouco\s+mais\s+sobre\s+(?:o\s+)?(?:produto|h[iydu]dro\s*glow)|entender.{0,25}(?:produto|h[iydu]dro\s*glow)|(?:me\s+)?explica[rs]?\s+(?:mais\s+)?(?:sobre\s*(?:o|vo)?\s*|do\s+|o\s+)?(?:produto|h[iydu]dro\s*glow)|(?:me\s+)?fal[ae][r]?\s+(?:mais\s+)?(?:sobre\s*(?:o|vo)?\s*|do\s+)(?:produto|h[iydu]dro\s*glow)|o\s+que\s+(?:[eé]|seria)\s+(?:o\s+|esse\s+)?(?:produto|h[iydu]dro\s*glow)|como\s+[eé]\s+(?:o\s+|esse\s+)?(?:produto|h[iydu]dro\s*glow)|me\s+conta\s+(?:mais\s+)?sobre\s+(?:o\s+)?(?:produto|h[iydu]dro\s*glow))\b/i;
const SIMPLE_GREETING_REGEX = /^(oi+|ola|olá|bom dia|boa tarde|boa noite|tudo bem|td bem|opa)[\s!?.🧡]*$/i;
const PURCHASE_CONFIRMED_REGEX =
  /\b(comprei|paguei|fechei|conclui|concluí|fiz o pedido|pedido feito|ja paguei|já paguei|ja comprei|já comprei|finalizei a compra|realizei (?:a compra|o pedido)|acabei de comprar|acabei de pagar|fiz o pix|ja fiz o pix|já fiz o pix)\b/i;
const PURCHASE_NOT_CONFIRMED = /\?|\bn[aã]o\b|\bse (?:eu |j[aá] )?(?:paguei|comprei|fechei|conclu[ií])\b/i;
const B2C_PERSONAL_INTENT_REGEX =
  /\b(uso pessoal|uso pr[oó]prio|n[aã]o sou creator|n[aã]o quero ser creator|n[aã]o fa[cç]o conte[uú]do|n[aã]o gravo|s[oó] quero comprar|comprar pra mim|comprar para mim|link da loja|site pra comprar|onde compro o hydroglow|onde comprar sem parceria)\b/i;
const DIRECT_PRODUCT_PURCHASE = /^(?:(?:(?:eu )?quero|gostaria de) comprar (?:o )?hydro\s*glow|(?:como|onde) (?:eu )?(?:compro|comprar) (?:o )?hydro\s*glow|como (?:faco|posso) (?:pra|para) comprar (?:o )?hydro\s*glow)(?:,? por favor)?[\s.!?]*$/;
const CREATOR_DECLINE_REGEX = /\bn[aã]o quero ser creator\b/gi;
const SILENT_ACK_REGEX =
  /^((obrigad[oa]|obg|valeu|vlw|ok+|beleza|blz|t[aá]\s*bom|perfeito|combinado|show|massa|top|am[eé]m|amei|lindo|maravilhoso|entendi|brigad[oa]|feito|prontinho|enviado)[\s!?.:)(🧡✨❤️😍👏🥰👍🙏]*|[\s!?.:)(🧡✨❤️😍👏🥰👍🙏🔥🥳💕💖🎉]+)$/i;
const GENERIC_DOUBT_PROMPT =
  /\b(?:(?:(?:(?:voc[eê] )?(?:pode|poderia|consegue|quer) (?:me )?(?:contar|dizer|mandar|enviar|explicar)|(?:me )?(?:conta|diz|fala|explica|manda)) (?:(?:qual [eé]|melhor) )?)|qual [eé] )(?:(?:a|as) )?(?:suas? )?(?:d[uú]vidas?|perguntas?|obje[çc][ãa]o)(?: (?:por aqui|aqui|por favor))*[ \t🧡✨❤️]*(?:[!?.,]+|(?=\n|$))/giu;

function onlyGreeting(text: string): boolean {
  return /^(?:(?:oi+|ola|claro|pois nao|sim|tudo bem|(?:estou|to|fico) (?:aqui|por aqui)(?: (?:para|pra) te ajudar)?)[\s.!?,]*)*$/i.test(plainMessage(text));
}

function isCreatorInviteQuestion(text: string): boolean {
  const plain = plainMessage(text);
  return /\b(?:ritual|teamfollow|creators?|hydroglow)\b/.test(plain) &&
    /(?:(?:posso (?:te )?(?:passar|enviar|mandar|mostrar|apresentar|explicar|contar)|quer (?:que (?:eu )?)?(?:te )?(?:passe|envie|mande|mostre|apresente|conte|explique)|quer (?:ver|conhecer|receber|conferir|saber)|te (?:envio|mando|passo|conto)|vou te (?:enviar|passar|mandar|explicar|contar)).{0,60}(?:condic(?:ao|oes)|detalhes?|proposta|valor(?:es)?|como funciona|link com essa condicao)|(?:me confirma se (?:voce|vc) tem interesse|tem interesse em entrar))[^?]*\?/.test(plain);
}

export function isGarrafaFollowupHook(text: string): boolean {
  if (!text || /https?:\/\/|www\.|r\$/i.test(text)) return false;
  const plain = plainMessage(text);
  const hasGarrafa = /\b(?:garrafa follow 600\s*ml|novo brinde oficial|brinde novo)\b/.test(plain);
  const asksInterest =
    /(?:tem interesse em (?:garantir|receber)|quer que eu te mostre como ganhar|quer saber como ganhar|quer garantir a sua)[^?]*\?/.test(plain);
  return hasGarrafa && asksInterest;
}

export function isYearEndRitualFollowupEcho(text: string): 'LINK' | 'OFFER' | 'HOOK' | undefined {
  if (!text) return undefined;
  const plain = plainMessage(text);
  const hasUrgency = /\b(?:31\/12|virada(?: do ano)?|ultimos dias de dezembro|encerra amanha|ainda este ano|lote limitado|primeiras vagas|ultimas unidades|ano novo|comeco de janeiro|vagas de janeiro|2027|comecar o ano|deu certo de fechar)\b/.test(plain);
  const hasRitual = /\b(?:ritual(?: de)? 28 dias|#?teamfollow|garrafa follow|hydroglow)\b/.test(plain);
  if (!hasUrgency || !hasRitual) return undefined;
  if (/follownutrition\.com\.br\/ritual28\b/i.test(text)) return 'LINK';
  if (/r\$\s*(?:233[,.]92|226[,.]90)\b/i.test(text) && /\blink\b/.test(plain)) return 'OFFER';
  if (/\?/.test(text)) return 'HOOK';
  return undefined;
}

const GARRAFA_CONTINUATION_BLOCKERS =
  /\b(?:agora nao|nao quero|nao tenho interesse|nao posso|nao consigo|nao vou|vou pensar|depois|mais tarde|deixa pra depois|pagar|pago|gratis|de graca|gratuit[oa]|comprar|seguidores?|sabor|ingrediente|composicao|gluten|lactose|acucar|taurina|alergia|entrega|frete|rastreio|pedido|cupom|comissao|reposicao|quanto tempo|quantos dias|parcela|cartao|pix|boleto)\b/;

export function isGarrafaHookContinuation(text: string): boolean {
  if (!text.trim()) return false;
  if (
    isExplicitOneBoxRequest(text) ||
    OPT_OUT_REGEX.test(text) ||
    HEALTH_OR_SENSITIVE_REGEX.test(text) ||
    COMPLAINT_OR_B2B_REGEX.test(text) ||
    B2C_PERSONAL_INTENT_REGEX.test(text) ||
    CREATOR_SUPPORT_REGEX.test(text) ||
    FILTER_OBJECTION_REGEX.test(text) ||
    PRICE_OBJECTION_REGEX.test(text) ||
    COMMISSION_QUESTION_REGEX.test(text) ||
    isSoftDeferral(text) ||
    confirmsPurchase(text) ||
    Boolean(labelTopic(text))
  ) {
    return false;
  }
  const clean = stripLeadingGreeting(text);
  const plain = plainMessage(clean);
  if (!plain || SHIPPING_QUESTION.test(plain) || ORDER_SUPPORT.test(plain) || GARRAFA_CONTINUATION_BLOCKERS.test(plain)) {
    return false;
  }
  const words = plain
    .replace(/\b(sim)m+\b/g, '$1')
    .replace(/\b(clar|quer|bor|com)o+\b/g, '$1o')
    .replace(/\b(pode)e+\b/g, '$1')
    .replace(/[.,!?…:;()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words || words.length > 90) return false;
  const askHowOrShow =
    /(?:como(?:\s+(?:assim|funciona(?:\s+(?:isso|o ritual|a parceria|o teamfollow|(?:pra|para)\s+(?:ganhar|participar|garantir|receber|conseguir|entrar)))?|faz(?:\s+(?:pra|para)\s+(?:ganhar|participar|garantir|receber|conseguir|entrar))?|(?:eu\s+)?faco(?:\s+(?:pra|para)\s+(?:ganhar|participar|garantir|receber|conseguir|entrar))?|(?:eu\s+)?ganho|ganhar|que\s+(?:ganha|faz|funciona|participa)|(?:eu\s+)?consigo(?:\s+(?:ganhar|participar|garantir))?|participo|participar|e))?|o que (?:precisa|preciso|tem que|tenho que|eu faco|eu preciso|faco)(?:\s+fazer)?|qual (?:e|seria|o passo a passo)|quais as regras|(?:pode\s+)?(?:me\s+)?(?:mostra[r]?|explica[r]?|conta[r]?|fala[r]?|diz(?:er)?)(?:\s+(?:pra mim|para mim|sim|mais|como|como funciona|como ganhar|como participar|por favor|pfv))?|(?:eu\s+)?quero(?:\s+muito|\s+demais|\s+sim)?(?:\s+(?:saber|ver|ganhar|garantir|receber|participar|entrar|que me mostre)(?:\s+(?:sim|mais|detalhes|como|como ganhar|como funciona|como participar|a minha|esse brinde|o brinde|a garrafa))?)?|(?:eu\s+)?quero\s+(?:a minha|esse brinde|o brinde|a garrafa|essa garrafa)|(?:eu\s+)?tenho(?:\s+sim|\s+muito)?(?:\s+interesse(?:\s+em\s+(?:ganhar|garantir|receber|participar|entrar|saber))?)?|gostaria(?:\s+sim|\s+de\s+(?:saber|ganhar|garantir|receber|participar))|claro(?:\s+que\s+sim)?|com certeza|obvio|bora|topo|aceito|adoraria|pode(?:\s+sim)?|(?:pode\s+)?(?:me\s+)?(?:mandar?|passar?|enviar?)(?:\s+(?:pra mim|para mim|ai|sim|os detalhes))?)/;
  const fullPattern = new RegExp(
    `^(?:(?:(?:sim|claro(?: que sim)?|com certeza|obvio|bora|topo|aceito|adoraria|(?:eu\\s+)?quero(?:\\s+sim|\\s+muito|\\s+demais)?|(?:eu\\s+)?tenho(?:\\s+sim|\\s+muito)?(?:\\s+interesse)?)\\s+(?:e\\s+)?)?${askHowOrShow.source}|${askHowOrShow.source}\\s+(?:sim|quero(?:\\s+saber|\\s+sim)?|por favor|pfv))(?:\\s+(?:por favor|por gentileza|pfv))?$`,
  );
  return fullPattern.test(words);
}

function plainMessage(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').toLowerCase().trim();
}

type CommercialPrompt = 'INVITE' | 'OFFER' | 'DOWNSELL' | 'DOWNSELL_LINK_INVITE';
type CheckoutStep = 'LINK' | 'DOWNSELL_LINK';
type ReelPrompt = 'REEL_INVITE' | 'REEL_OFFER_PROMPT' | 'REEL_DOWNSELL_PROMPT' | 'REEL_CHECKOUT_PROMPT';
const REEL_SHARE_COALESCE_MS = 15 * 60_000;
const REEL_BURST_MS = 5 * 60_000;
const REEL_RECENT_PURCHASE_MS = 30 * 60_000;

function confirmsPurchase(text: string): boolean {
  return PURCHASE_CONFIRMED_REGEX.test(text) && !PURCHASE_NOT_CONFIRMED.test(text);
}

function blocksReelInvite(text: string): boolean {
  const plain = plainMessage(text);
  return OPT_OUT_REGEX.test(text) || HEALTH_OR_SENSITIVE_REGEX.test(text) || Boolean(labelTopic(text)) ||
    COMPLAINT_OR_B2B_REGEX.test(text) || B2C_PERSONAL_INTENT_REGEX.test(text) ||
    CREATOR_SUPPORT_REGEX.test(text) || confirmsPurchase(text) ||
    /^(?:nao[.!?\s]*$|(?:nao|agora nao|hoje nao|por enquanto nao|prefiro nao|melhor nao)[,.!\s]+(?:agradeco|obrigad[oa]|valeu|ainda|quero|vou|posso))|\b(?:agora nao|por enquanto nao|nao,? obrigad[oa]|nao vou (?:comprar|participar|querer|conseguir)|vou (?:ler|ver|olhar|pensar|avaliar)(?: com calma)? (?:mais tarde|depois)|(?:deixar|deixa|deixo) (?:pra|para) depois|vou pensar|pode deixar|como (?:faco|posso) (?:pra|para) vender)\b/.test(plain);
}

export interface ProcessOutcome {
  status: 'PROCESSED' | 'IGNORED' | 'HELD' | 'SHADOW_RECORDED';
  action?: string;
  reason?: string;
  metaMessageId?: string;
  retryable?: boolean;
}

export class FunnelEngine {
  private config: AppConfig;
  private repo: EngineRepository;
  private meta: MetaClient;
  private ai: AiBrain;
  private clock: () => Date;

  constructor(deps: {
    config: AppConfig;
    repo: EngineRepository;
    meta: MetaClient;
    ai: AiBrain;
    clock?: () => Date;
  }) {
    this.config = deps.config;
    this.repo = deps.repo;
    this.meta = deps.meta;
    this.ai = deps.ai;
    this.clock = deps.clock ?? (() => new Date());
  }

  /**
   * Registra mensagem de entrada agrupada durante a janela de debounce de rajada,
   * preservando o texto no ledger para o processamento consolidado do último evento.
   */
  async recordCoalescedInbound(event: NormalizedEvent, now: Date = new Date()): Promise<ProcessOutcome | undefined> {
    let conv = await this.repo.getConversation(event.igUserId);
    if (!conv) {
      conv = await this.repo.upsertConversation({
        igUserId: event.igUserId,
        conversationId: event.conversationId,
        username: event.username,
        entrySource: this.inboundEntrySource(event),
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
    if (event.textBody) {
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: 'INBOUND',
        metaMid: event.metaMid,
        stepName: 'COALESCED_INBOUND',
        bodyText: event.textBody,
        occurredAt: event.occurredAt,
      });
    }
    if (!conv.lastInboundAt || event.occurredAt > conv.lastInboundAt) {
      conv.lastInboundAt = event.occurredAt;
    }
    if (event.eventType === 'story_mention' || event.isStoryMention || CREATOR_SUPPORT_REGEX.test(event.textBody)) {
      conv.isExistingCreator = true;
    }
    if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
      conv.humanPausedUntil = new Date(now.getTime() + HUMAN_PAUSE_MINUTES * 60_000);
    }
    await this.repo.cancelPendingFollowups(conv.igUserId, 'new_inbound');
    await this.repo.upsertConversation(conv);
    const issue = this.shippingIssueFromEvent(event,conv);
    if (this.config.engineMode !== 'SHADOW' && issue) {
      const radar = await checkCreatorRadar(this.repo,this.meta,conv,now,{trustedUsername:event.username});
      if (radar === 'creator_radar_unavailable' || radar === 'creator_profile_unavailable') {
        return {status:'HELD',reason:radar,retryable:true};
      }
      return this.recordShippingIssue(event,conv,issue,radar);
    }
  }

  private shippingIssueFromEvent(event: NormalizedEvent, conv: ConversationRecord) {
    if (conv.optOut || event.eventType !== 'dm_inbound' || !event.signedMetaWebhook || event.reviewedRecovery ||
        event.isEcho || event.igAccountId !== this.config.igUserId || !event.metaMid || OPT_OUT_REGEX.test(event.textBody)) return;
    return creatorShippingIssue(event.textBody);
  }

  private async recordShippingIssue(event: NormalizedEvent, conv: ConversationRecord, issue: CreatorShippingIssue,
    radar?: string): Promise<ProcessOutcome | undefined> {
    if (!conv.isExistingCreator || (radar && radar !== 'omnichannel_open_case' && radar !== 'omnichannel_human_pause' &&
        radar !== 'omnichannel_individual_hold')) return;
    const key = createHash('sha256').update(JSON.stringify([event.igAccountId,event.metaMid])).digest('hex').slice(0,40);
    try {
      const caseId = await this.repo.recordCreatorShippingIssue(conv.igUserId,key,issue,event.occurredAt);
      if (caseId) return {status:'PROCESSED',action:'CREATOR_SHIPMENT_HANDOFF'};
    } catch {
      return {status:'HELD',reason:'creator_shipment_handoff_unavailable',retryable:true};
    }
  }

  async processEvent(event: NormalizedEvent, now: Date = new Date(), reviewedHistory?: NativeDirectMessage[]): Promise<ProcessOutcome> {
    if (event.directReview) return this.processDirectReview(event, now);
    const forLive21 = (inviteWindow(now) || reminderWindow(now)) && (inviteWindow(event.occurredAt) || reminderWindow(event.occurredAt)) &&
      !event.isEcho && !event.isStoryMention && !event.isLiveComment &&
      ['comment','dm_inbound','story_reply'].includes(event.eventType) && liveRequest(event.textBody);
    const liveOfferRequested = !forLive21 && !event.isEcho && !event.isStoryMention && !event.isProactiveCommentScan &&
      ['dm_inbound', 'story_reply', 'comment'].includes(event.eventType) && isLive1212OfferTrigger(event.textBody);
    if (event.isLiveComment && !liveOfferRequested) return { status: 'IGNORED', reason: 'live_comment_no_trigger_keyword' };
    if (liveOfferRequested && (!isLive1212OfferActive(now) || !isLive1212OfferActive(event.occurredAt))) {
      return { status: 'IGNORED', reason: 'live1212_offer_closed' };
    }
    const textShares = (event.eventType === 'dm_inbound' || event.eventType === 'reel_share') && !event.isEcho &&
      !event.isStoryMention ? extractInstagramShareReferencesFromText(event.textBody) : [];
    if (textShares.length && !event.instagramShares?.length) {
      event = { ...event, eventType: 'reel_share', instagramShares: textShares };
    }
    if (event.eventType === 'reel_share' && (event.occurredAt > now || event.igAccountId !== this.config.igUserId ||
        (!event.signedMetaWebhook && !event.reviewedRecovery) || !event.metaMid || event.isEcho)) {
      return { status: 'IGNORED', reason: 'reel_reference_unproven' };
    }
    const reviewedRitualComment = event.eventType === 'comment' && event.eventKey.startsWith('reviewed-ritual-comment:');
    const storeComment = event.eventType === 'comment' && !event.isProactiveCommentScan && isStoreKeyword(event.textBody);
    let reviewedCommentUsername: string | undefined;
    const giftComment=event.eventType==='comment' && event.eventKey.startsWith('live2112-gift:');
    const onGiftPost=event.eventType==='comment' && event.mediaId && LIVE21_POSTS.includes(event.mediaId) &&
      giftQuestion(event.textBody) && !event.isProactiveCommentScan && inviteWindow(now);
    if (giftComment || (onGiftPost && event.signedMetaWebhook)) {
      const proof=onGiftPost && event.commentId && event.igAccountId===this.config.igUserId && !event.isEcho &&
        (!giftComment || event.eventKey==='live2112-gift:'+event.commentId) &&
        await this.meta.fetchReviewedRitualComment?.(event.commentId);
      if (!proof || proof.fromId!==event.igUserId || proof.mediaId!==event.mediaId || proof.text!==event.textBody ||
          !inviteWindow(new Date(proof.timestamp)) || Date.parse(proof.timestamp)>+now ||
          (giftComment && +event.occurredAt!==Date.parse(proof.timestamp))) return {status:'HELD',reason:'live2112_comment_unproven'};
      event={...event,occurredAt:new Date(proof.timestamp)};
      reviewedCommentUsername=proof.username;
    }
    if (forLive21) {
      const recovered = event.eventType === 'comment' && event.eventKey === 'live2112-comment:v2:'+event.commentId;
      if (this.config.engineMode !== 'LIVE' || event.igAccountId !== this.config.igUserId || event.occurredAt > now ||
          (!event.signedMetaWebhook && !recovered) || (event.eventType !== 'comment' && !event.metaMid)) {
        return {status:'HELD',reason:'live2112_source_unproven'};
      }
      if (event.eventType === 'comment') {
        const comment = event.commentId && await this.meta.fetchReviewedRitualComment?.(event.commentId,'live21-private');
        if (!comment || comment.fromId !== event.igUserId || comment.mediaId !== event.mediaId ||
            comment.text !== event.textBody ||
            !(inviteWindow(new Date(comment.timestamp)) || reminderWindow(new Date(comment.timestamp))) || Date.parse(comment.timestamp)>+now) {
          return {status:'HELD',reason:'live2112_comment_unproven'};
        }
        event = {...event,occurredAt:new Date(comment.timestamp)};
        reviewedCommentUsername=comment.username;
      }
    }
    if (storeComment) {
      const comment = event.signedMetaWebhook && event.igAccountId === this.config.igUserId &&
        event.commentId && await this.meta.fetchReviewedRitualComment?.(event.commentId);
      if (!comment || !comment.storeCta || comment.fromId !== event.igUserId ||
          comment.mediaId !== event.mediaId || comment.text !== event.textBody) {
        return { status: 'HELD', reason: 'store_comment_cta_unproven' };
      }
      event = { ...event, occurredAt: new Date(comment.timestamp) };
      if (event.occurredAt > now || !this.isWithinNativeWindow(event, now)) {
        return { status: 'IGNORED', reason: 'native_window_expired' };
      }
      reviewedCommentUsername = comment.username;
    }
    if (reviewedRitualComment) {
      if (!this.isWithinNativeWindow(event, now) || event.occurredAt > now) {
        return { status: 'IGNORED', reason: 'native_window_expired' };
      }
      const comment = event.commentId && await this.meta.fetchReviewedRitualComment?.(event.commentId);
      if (!comment || event.igAccountId !== this.config.igUserId || comment.fromId !== event.igUserId ||
          comment.mediaId !== event.mediaId || comment.text !== event.textBody ||
          Date.parse(comment.timestamp) !== event.occurredAt.getTime() || !isReviewedRitualComment(comment.text)) {
        return { status: 'HELD', reason: 'ritual_comment_changed_or_unproven' };
      }
      reviewedCommentUsername = comment.username;
    }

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

    if (liveOfferRequested) return this.handleLive1212OfferTrigger(conv, event, now);

    const isCreatorSignal =
      event.eventType === 'story_mention' ||
      Boolean(event.isStoryMention) ||
      (event.eventType !== 'comment' && !event.isEcho && CREATOR_SUPPORT_REGEX.test(event.textBody));
    if (isCreatorSignal && !conv.isExistingCreator) {
      conv.isExistingCreator = true;
      await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
    }

    // 2. Eventos de leitura (dm_read) -> atualiza last_read_mid e antecipa follow-up de oferta para 15min
    if (event.eventType === 'dm_read') {
      conv.lastReadMid = event.metaMid;
      conv.lastReadAt = event.occurredAt;
      await this.repo.upsertConversation(conv);
      if (event.signedMetaWebhook && conv.stage === 'OFFER_SENT' && !conv.isExistingCreator && event.metaMid &&
          event.metaMid === conv.metadata.confirmedOfferMid &&
          !await checkCreatorRadar(this.repo, this.meta, conv, now, { skipProfile: true }) && !conv.isExistingCreator) {
        await scheduleStrategic(this.repo,conv,'OFFER',event.metaMid,event.occurredAt,conv.activeCampaign,true);
      }
      return { status: 'PROCESSED', action: 'RECORD_READ' };
    }

    // 3. Ecos de saída (dm_echo) -> distingue envio do próprio bot vs intervenção humana real
    if (event.eventType === 'dm_echo') {
      const isKnownBotEcho = await this.isKnownBotMid(event.igUserId, event.metaMid);
      const isCampaignGarrafaHook = !isKnownBotEcho && isGarrafaFollowupHook(event.textBody);
      const yearEndKind = !isKnownBotEcho && !isCampaignGarrafaHook ? isYearEndRitualFollowupEcho(event.textBody) : undefined;
      let isCompanionGarrafaMedia = false;
      if (!isKnownBotEcho && !isCampaignGarrafaHook && !yearEndKind && !event.textBody.trim()) {
        const recentOutbound = (await this.repo.getRecentLedger(conv.igUserId, 5))
          .filter((m) => m.direction === 'OUTBOUND_BOT' || m.direction === 'OUTBOUND_HUMAN')
          .at(-1);
        if (
          recentOutbound &&
          this.isGarrafaHookMessage(recentOutbound) &&
          Math.abs(event.occurredAt.getTime() - recentOutbound.occurredAt.getTime()) <= 3 * 60_000
        ) {
          isCompanionGarrafaMedia = true;
        }
      }
      const isCampaignEcho = isCampaignGarrafaHook || Boolean(yearEndKind);
      const treatAsCampaignEcho = isCampaignEcho || isCompanionGarrafaMedia;
      const hookCampaignCode =
        isCampaignEcho && conv.activeCampaign !== 'B2C_LOJA' && conv.activeCampaign !== 'NATAL2026'
          ? 'RITUAL28'
          : conv.activeCampaign;
      if (isCampaignEcho && hookCampaignCode !== conv.activeCampaign) {
        conv.activeCampaign = hookCampaignCode;
      }
      const echoStepName = isCampaignGarrafaHook || yearEndKind === 'HOOK'
        ? 'GARRAFA_FOLLOWUP_HOOK'
        : yearEndKind === 'OFFER'
          ? 'YEAR_END_FOLLOWUP_OFFER'
          : yearEndKind === 'LINK'
            ? 'YEAR_END_FOLLOWUP_LINK'
            : isCompanionGarrafaMedia
              ? 'GARRAFA_FOLLOWUP_MEDIA'
              : undefined;
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: isKnownBotEcho || treatAsCampaignEcho ? 'OUTBOUND_BOT' : 'OUTBOUND_HUMAN',
        metaMid: event.metaMid,
        stepName: echoStepName,
        campaignCode: treatAsCampaignEcho ? hookCampaignCode : undefined,
        bodyText: event.textBody,
        occurredAt: event.occurredAt,
      });

      conv.lastOutboundAt = event.occurredAt;
      if (yearEndKind === 'OFFER' && ['NEW', 'INVITED', 'WAIT_INTEREST'].includes(conv.stage)) {
        conv.stage = 'OFFER_SENT';
      } else if (yearEndKind === 'LINK' && !['BOUGHT', 'STOPPED', 'HUMAN_PAUSED'].includes(conv.stage)) {
        conv.stage = 'LINK_SENT';
      }
      if (isCampaignEcho && conv.stage !== 'HUMAN_PAUSED' && conv.humanPausedUntil) {
        const recentHumanTexts = (await this.repo.getRecentLedger(conv.igUserId, 8)).filter(
          (m) =>
            m.direction === 'OUTBOUND_HUMAN' &&
            m.occurredAt.getTime() >= event.occurredAt.getTime() - 3 * 60_000 &&
            Boolean(m.bodyText.trim()),
        );
        if (recentHumanTexts.length === 0) {
          conv.humanPausedUntil = undefined;
        }
      }
      if (!isKnownBotEcho && !treatAsCampaignEcho) {
        if (event.isStoryMention) {
          conv.isExistingCreator = true;
          await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
        }
        // Intervenção humana real: pausa por 20 min desde a última mensagem de QUALQUER lado
        conv.lastHumanOutboundAt = event.occurredAt;
        conv.humanPausedUntil = new Date(
          event.occurredAt.getTime() + HUMAN_PAUSE_MINUTES * 60_000,
        );
        await this.repo.cancelPendingFollowups(conv.igUserId, 'human_intervention');
      }
      await this.repo.upsertConversation(conv);
      if (!isKnownBotEcho && !treatAsCampaignEcho) {
        const radar = await checkCreatorRadar(this.repo, this.meta, conv, now);
        if (radar === 'creator_radar_unavailable') return { status: 'HELD', reason: radar, retryable: true };
      }
      return {
        status: 'PROCESSED',
        action: isKnownBotEcho
          ? 'RECORD_BOT_ECHO'
          : isCampaignEcho
            ? 'RECORD_GARRAFA_HOOK_ECHO'
            : isCompanionGarrafaMedia
              ? 'RECORD_BOT_ECHO'
              : 'HUMAN_PAUSE_20M',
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
      if (!conv.lastInboundAt || event.occurredAt > conv.lastInboundAt) {
        conv.lastInboundAt = event.occurredAt;
      }
      // Regra: se já estava em pausa humana, renova 20min a partir da última msg de QUALQUER lado
      if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
        conv.humanPausedUntil = new Date(now.getTime() + HUMAN_PAUSE_MINUTES * 60_000);
      }
      await this.repo.cancelPendingFollowups(conv.igUserId, 'new_inbound');
    }
    await this.repo.upsertConversation(conv);

    if (this.config.engineMode !== 'SHADOW') {
      let trustedUsername = reviewedCommentUsername ??
        (event.signedMetaWebhook || event.isProactiveCommentScan ? event.username : undefined);
      if (!trustedUsername && event.signedMetaWebhook && event.eventType === 'comment' && event.commentId &&
          event.igAccountId === this.config.igUserId && TRIGGER_KEYWORDS.RITUAL.test(event.textBody)) {
        const comment = await this.meta.fetchReviewedRitualComment?.(event.commentId);
        if (comment?.fromId === event.igUserId && comment.mediaId === event.mediaId && comment.text === event.textBody) {
          trustedUsername = comment.username;
        }
      }
      const radar = await checkCreatorRadar(this.repo, this.meta, conv, now, {
        trustedUsername,
        skipProfile: event.eventType === 'story_mention',
      });
      const issue = this.shippingIssueFromEvent(event,conv);
      if (issue) {
        const handoff = await this.recordShippingIssue(event,conv,issue,radar);
        if (handoff) return handoff;
      }
      if (radar) {
        const optOutText = event.eventType === 'comment' ? event.textBody : event.textBody.replace(CREATOR_DECLINE_REGEX, '');
        if (OPT_OUT_REGEX.test(optOutText)) {
          conv.optOut = true;
          conv.stage = 'STOPPED';
          conv.holdReason = 'opt_out';
          await this.repo.upsertConversation(conv);
          if (radar !== 'creator_identity_conflict') {
            await this.repo.syncRadarPreferences(conv.igUserId, true, conv.humanPausedUntil, now);
          }
        }
        if (radar !== 'creator_radar_unavailable' && radar !== 'creator_profile_unavailable') {
          await this.repo.cancelPendingFollowups(conv.igUserId, radar);
        }
        return { status: 'HELD', reason: radar,
          retryable: radar === 'creator_radar_unavailable' || radar === 'creator_profile_unavailable' };
      }
    }

    // 4a. Marcação de Story ou creator já ativa: silêncio total do agente/IA (atendimento 100% manual)
    if (event.eventType === 'story_mention') {
      if (this.config.engineMode === 'SHADOW') {
        return { status: 'SHADOW_RECORDED', reason: 'shadow_mode' };
      }
      conv.isExistingCreator = true;
      await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
      await this.repo.upsertConversation(conv);
      // Sending an acknowledgment clears the inbox cue before the team can review the Story.
      return { status: 'IGNORED', reason: 'story_mention_for_manual_review' };
    }

    // 4a-bis. Resposta programada única da vencedora da dinâmica Story Emoji 23/12 (@ellensaldanhaofc / cr_267)
    // Ao responder ao anúncio da vitória (texto, emoji, áudio ou figurinha), confirma envio junto com a próxima reposição.
    const storyEmojiMeta = (conv.metadata.storyEmoji2312 as { winnerDetailsSentAt?: string } | undefined) ?? {};
    const isStoryEmojiWinnerReply =
      this.config.engineMode !== 'SHADOW' &&
      event.igUserId === STORY_EMOJI_2312_WINNER_UID &&
      (event.eventType === 'dm_inbound' || event.eventType === 'story_reply') &&
      !event.isEcho &&
      !event.isStoryMention &&
      !conv.optOut &&
      conv.stage !== 'STOPPED' &&
      !OPT_OUT_REGEX.test(event.textBody) &&
      isStoryEmoji2312WinnerReplyWindow(now) &&
      isStoryEmoji2312WinnerReplyWindow(event.occurredAt) &&
      !storyEmojiMeta.winnerDetailsSentAt;
    if (isStoryEmojiWinnerReply) {
      if (!this.isWithinNativeWindow(event, now)) {
        return { status: 'IGNORED', reason: 'native_window_expired' };
      }
      return this.handleStoryEmoji2312WinnerReply(conv, event, now);
    }

    // 4b. Mídia/reação/figurinha sem texto (exceto Reel compartilhado, áudio e reação/figurinha no Story da promo 14 dias)
    const isStory14DiasBlankReply =
      event.eventType === 'story_reply' &&
      !event.isEcho &&
      !event.isStoryMention &&
      !event.isAudioOnly &&
      isStory14DiasEntryWindow(now) &&
      isStory14DiasEntryWindow(event.occurredAt);
    if (event.eventType !== 'comment' && event.eventType !== 'reel_share' && event.textBody === '' && !isStory14DiasBlankReply) {
      if (this.config.engineMode === 'SHADOW') {
        return { status: 'SHADOW_RECORDED', reason: 'shadow_mode' };
      }
      if (conv.isExistingCreator) {
        await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
        return { status: 'IGNORED', reason: 'existing_creator_manual_only' };
      }
      if (event.isAudioOnly) {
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
      if (
        event.isImageOnly &&
        ['OFFER_SENT', 'LINK_SENT', 'DOWNSELL_OFFERED', 'DOWNSELL_LINK_SENT'].includes(conv.stage)
      ) {
        const guardBlock = await this.evaluateHardGuards(conv, event, now);
        if (guardBlock) {
          await this.repo.upsertConversation(conv);
          return { status: 'HELD', reason: guardBlock };
        }
        // Possível comprovante de Pix ou print de erro: preserva stage e sinaliza equipe sem inventar copy.
        conv.holdReason = 'media_attachment_in_checkout_stage';
        conv.metadata = {
          ...conv.metadata,
          pendingMediaAt: now.toISOString(),
          pendingMediaMid: event.metaMid,
        };
        await this.repo.upsertConversation(conv);
        return { status: 'HELD', reason: 'media_attachment_in_checkout_stage' };
      }
      return { status: 'IGNORED', reason: 'empty_or_media_only' };
    }

    // 5. Modo SHADOW: apenas grava histórico e sai sem decidir/enviar
    if (this.config.engineMode === 'SHADOW') {
      return { status: 'SHADOW_RECORDED', reason: 'shadow_mode' };
    }

    // 5b. Creator já ativa (incluindo quem já mencionou a Follow no Story): sem interferência do agente/IA
    // A requested event notice or active Story Emoji participation is independent of creator automation.
    const forStoryEmoji2312 =
      isStoryEmoji2312EntryWindow(now) &&
      isStoryEmoji2312EntryWindow(event.occurredAt) &&
      event.eventType === 'story_reply' &&
      !event.isEcho &&
      !event.isStoryMention &&
      Boolean(event.textBody.trim()) &&
      !CREATOR_SUPPORT_REGEX.test(event.textBody) &&
      !isBrindeTrigger(event.textBody) &&
      !isStoreKeyword(event.textBody) &&
      !/^(?:ritual|natal|copo)[\s!?.,🧡✨]*$/iu.test(event.textBody.trim());
    const replyToStoryEmoji2312 =
      isStoryEmoji2312ReplyWindow(now) &&
      (event.eventType === 'dm_inbound' || event.eventType === 'story_reply') &&
      !event.isEcho &&
      !event.isStoryMention &&
      !CREATOR_SUPPORT_REGEX.test(event.textBody) &&
      Boolean(conv.metadata.storyEmoji2312) &&
      acceptsStoryEmoji2312Offer(event.textBody);
    const story14Meta = getStory14DiasMeta(conv.metadata);
    const story14DiasActive =
      isStory14DiasReplyWindow(now) &&
      Boolean(story14Meta?.hookSentAt) &&
      (event.eventType === 'dm_inbound' || event.eventType === 'story_reply') &&
      !event.isEcho &&
      !event.isStoryMention &&
      !CREATOR_SUPPORT_REGEX.test(event.textBody);
    const forStory14Dias =
      isStory14DiasEntryWindow(now) &&
      isStory14DiasEntryWindow(event.occurredAt) &&
      event.eventType === 'story_reply' &&
      !event.isEcho &&
      !event.isStoryMention &&
      !event.isAudioOnly &&
      !CREATOR_SUPPORT_REGEX.test(event.textBody) &&
      !ORDER_SUPPORT.test(plainMessage(event.textBody));
    const replyToStory14Dias =
      story14DiasActive &&
      !story14Meta?.linkSentAt &&
      acceptsStory14DiasOffer(event.textBody);
    if (conv.isExistingCreator && !forLive21 && !forStoryEmoji2312 && !replyToStoryEmoji2312 && !forStory14Dias && !replyToStory14Dias) {
      const optOutText = event.eventType === 'comment' ? event.textBody : event.textBody.replace(CREATOR_DECLINE_REGEX, '');
      if (OPT_OUT_REGEX.test(optOutText)) {
        conv.optOut = true;
        conv.stage = 'STOPPED';
        conv.holdReason = 'opt_out';
        await this.repo.syncRadarPreferences(conv.igUserId, true, conv.humanPausedUntil, now);
      }
      if (!conv.optOut && !conv.holdReason && event.eventType !== 'comment' &&
          labelTopic(event.textBody,this.isLabelFollowup(conv,event)) === 'review') return this.holdLabelReview(conv,now);
      await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
      await this.repo.upsertConversation(conv);
      return {
        status: 'IGNORED',
        reason: event.eventType === 'comment' ? 'existing_creator_comment' : 'existing_creator_manual_only',
      };
    }

    // 6. Guardas absolutos (nunca liberar sem revisão humana)
    // Na promo dos Stories (14 dias / R$99,90 Pix), clientes que já compraram antes podem participar normalmente ao responder ao Story.
    const guardBlock = await this.evaluateHardGuards(
      conv,
      event,
      now,
      forStory14Dias || replyToStory14Dias || story14DiasActive,
    );
    if (guardBlock) {
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: guardBlock };
    }

    // 7. Validação de janela nativa da Meta
    if (!this.isWithinNativeWindow(event, now)) {
      return { status: 'IGNORED', reason: 'native_window_expired' };
    }

    if (event.eventType==='comment' && liveGiftSupport(event.textBody) && inviteWindow(now)) {
      return {status:'HELD',reason:'gift_receipt_review'};
    }
    if (forLive21 && event.eventType==='comment') return this.inviteLive21(conv,event,now);
    // 8. Roteamento por tipo de evento
    if (onGiftPost && (giftComment || event.signedMetaWebhook)) {
      if (conv.holdReason || conv.metadata.live21Mentioned || !this.repo.hasP0RecoveryConflict ||
          await this.repo.hasP0RecoveryConflict(event.igUserId,event.occurredAt)) {
        return {status:'HELD',reason:'live2112_gift_conflict'};
      }
      const history=await this.meta.fetchDirectHistory?.(event.igUserId,25,true);
      if (!history || history.some(m=>m.createdAt>=event.occurredAt ||
          (m.fromId===event.igUserId && (confirmsPurchase(m.text) || liveNegative(m.text) ||
           OPT_OUT_REGEX.test(m.text) || liveGiftSupport(m.text) || CREATOR_SUPPORT_REGEX.test(m.text) ||
           HEALTH_OR_SENSITIVE_REGEX.test(m.text) || COMPLAINT_OR_B2B_REGEX.test(m.text))))) {
        return {status:'HELD',reason:'live2112_gift_history'};
      }
      return this.answerLiveGift(conv,event,now);
    }
    if (event.eventType === 'comment') {
      if (reviewedRitualComment) {
        if (conv.stage !== 'NEW' || conv.holdReason ||
            !this.repo.hasRitualCommentConflict ||
            await this.repo.hasRitualCommentConflict(event.igUserId, event.commentId ?? '')) {
          return { status: 'HELD', reason: 'ritual_comment_existing_or_uncertain' };
        }
        const history = await this.meta.fetchDirectHistory?.(event.igUserId, 1, true);
        if (!history || history.length) {
          return { status: 'HELD', reason: history ? 'ritual_comment_existing_thread' : 'ritual_comment_native_history_unproven' };
        }
      }
      if (storeComment) {
        if (conv.stage !== 'NEW' || conv.holdReason || !this.repo.hasRitualCommentConflict ||
            await this.repo.hasRitualCommentConflict(event.igUserId, event.commentId ?? '')) {
          return { status: 'HELD', reason: 'store_comment_existing_or_uncertain' };
        }
        const history = await this.meta.fetchDirectHistory?.(event.igUserId, 1, true);
        if (!history || history.length) return { status: 'HELD', reason: 'store_comment_native_history_unproven' };
        return this.sendB2cStoreLink(conv, event, 'RULE', now);
      }
      return this.handleCommentTrigger(conv, event, now);
    }

    if (await this.isLive1212Reply(event)) {
      return { status: 'IGNORED', reason: 'live1212_reply_recorded' };
    }

    const lastRespondedAt =
      typeof conv.metadata.lastRespondedInboundAt === 'string'
        ? new Date(conv.metadata.lastRespondedInboundAt)
        : undefined;
    const isSentDuringBotLatency =
      Boolean(
        lastRespondedAt &&
        event.occurredAt > lastRespondedAt &&
        conv.lastOutboundAt &&
        conv.lastOutboundAt.getTime() - event.occurredAt.getTime() <= 60_000 &&
        (!conv.lastHumanOutboundAt || event.occurredAt >= conv.lastHumanOutboundAt),
      );
    if (
      (event.eventType !== 'reel_share' && conv.lastInboundAt && event.occurredAt < conv.lastInboundAt) ||
      (conv.lastHumanOutboundAt && event.occurredAt < conv.lastHumanOutboundAt) ||
      (lastRespondedAt && event.occurredAt < lastRespondedAt) ||
      (conv.lastOutboundAt && event.occurredAt < conv.lastOutboundAt && !isSentDuringBotLatency)
    ) {
      return { status: 'IGNORED', reason: 'older_than_current_conversation' };
    }

    if (forLive21) return this.inviteLive21(conv,event,now);
    if (replyToStory14Dias) {
      return this.handleStory14DiasReply(conv, event, now, 'RULE');
    }
    if (forStory14Dias) {
      return this.handleStory14DiasEntry(conv, event, now);
    }
    if (replyToStoryEmoji2312) {
      return this.handleStoryEmoji2312Reply(conv, event, now);
    }
    if (forStoryEmoji2312) {
      return this.handleStoryEmoji2312Entry(conv, event, now);
    }
    if (event.eventType === 'reel_share') {
      if (labelTopic(event.textBody, this.isLabelFollowup(conv,event))) {
        return this.handleDirectInbound(conv, { ...event,eventType:'dm_inbound' }, now);
      }
      const reelOutcome = await this.handleReelShare(conv, event, now, reviewedHistory);
      if (
        reelOutcome.status === 'IGNORED' &&
        !textShares.length &&
        !event.reviewedRecovery &&
        event.textBody.trim() !== '' &&
        [
          'reel_reference_unproven',
          'reel_media_source_unavailable',
        ].includes(reelOutcome.reason ?? '')
      ) {
        return this.handleDirectInbound(conv, { ...event, eventType: 'dm_inbound' }, now);
      }
      return reelOutcome;
    }
    if (event.eventType === 'dm_inbound' && event.metaMid && event.textBody && !event.isEcho &&
        typeof conv.metadata.reelPromptAt === 'string' && event.occurredAt > new Date(conv.metadata.reelPromptAt)) {
      delete conv.metadata.reelPromptAt;
      await this.repo.upsertConversation(conv);
    }

    // Se houve mensagens agrupadas por debounce nesta rajada, combina o bloco de texto do turno.
    const effectiveEvent =
      event.eventType === 'dm_inbound' && !event.isEcho && event.textBody
        ? await this.mergeCoalescedBurstText(conv, event)
        : event;

    if (effectiveEvent.textBody && CREATOR_SUPPORT_REGEX.test(effectiveEvent.textBody)) {
      conv.isExistingCreator = true;
      await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
      await this.repo.upsertConversation(conv);
      return { status: 'IGNORED', reason: 'existing_creator_manual_only' };
    }

    // 8b. Hidratação única (sem paginação) para leads que começaram no Apps Script antes da virada
    if (
      conv.stage === 'NEW' &&
      !conv.metadata.coldHydrated &&
      (this.meta.fetchDirectHistory || this.meta.fetchRecentMessagesOnce)
    ) {
      await this.hydrateFromRecentMetaOnce(conv);
      if (conv.isExistingCreator) {
        await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
        return { status: 'IGNORED', reason: 'existing_creator_manual_only' };
      }
    }

    return this.handleDirectInbound(conv, effectiveEvent, now);
  }

  private async processDirectReview(event: NormalizedEvent, now: Date): Promise<ProcessOutcome> {
    if (this.config.engineMode !== 'LIVE') return { status: 'HELD', reason: 'review_sender_not_live' };
    const review = event.directReview!;
    const liveInvite = review.action === 'followup' && review.scope === LIVE1212_INVITE_SCOPE;
    const p0 = review.action === 'resume' && review.scope === P0_DIRECT_SCOPE;
    const reviewStartedAt = Date.now();
    if (liveInvite && (!isLive1212InviteOpen(now) || !isLive1212ApprovedInvite(review.text))) {
      return { status: 'HELD', reason: 'live1212_invite_closed_or_unapproved' };
    }
    let conv = await this.repo.getConversation(event.igUserId);
    if (!conv && review.action !== 'followup') {
      conv = await this.repo.upsertConversation({
        igUserId: event.igUserId,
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
    const previousStage = conv?.metadata.stageBeforeHold;
    const falseHold = p0 && conv?.holdReason && P0_LEGACY_HOLDS.includes(conv.holdReason.toLowerCase()) &&
      (previousStage === 'NEW' || previousStage === 'INVITED' || previousStage === 'WAIT_INTEREST' ||
       previousStage === 'OFFER_SENT' || previousStage === 'LINK_SENT' ||
       previousStage === 'DOWNSELL_OFFERED' || previousStage === 'DOWNSELL_LINK_SENT');
    const radar = conv && await checkCreatorRadar(this.repo, this.meta, conv, now);
    if (radar) return { status: 'HELD', reason: radar, retryable: radar === 'creator_radar_unavailable' || radar === 'creator_profile_unavailable' };
    if (!conv || conv.optOut || conv.isBuyer || conv.isExistingCreator || (conv.holdReason && !falseHold) ||
        ['STOPPED','BOUGHT'].includes(conv.stage) || (conv.stage === 'HUMAN_PAUSED' && !falseHold) ||
        (conv.humanPausedUntil && conv.humanPausedUntil > now) ||
        await this.repo.isConfirmedBuyer(event.igUserId)) {
      return { status: 'HELD', reason: 'review_conversation_protected' };
    }
    if (falseHold) conv = {...conv,stage:previousStage,holdReason:undefined,metadata:{...conv.metadata}};
    const history = await this.meta.fetchDirectHistory?.(event.igUserId, liveInvite ? 25 : undefined);
    const latest = history?.[0];
    if (!history || !latest || latest.id !== review.latestMid) {
      return { status: 'HELD', reason: 'review_history_changed_or_unavailable' };
    }
    const incoming = history?.find((m) => m.fromId === event.igUserId);
    if (!incoming || !this.isWithinNativeWindow({ ...event, occurredAt: incoming.createdAt, reviewedRecovery: true }, now) ||
        incoming.createdAt > now) {
      return { status: 'HELD', reason: 'review_window_unproven' };
    }
    const latestFromLead = latest.fromId === event.igUserId;
    if ((review.action === 'followup' ? latestFromLead : !latestFromLead) ||
        (conv.lastInboundAt && incoming.createdAt.getTime() + 999 < conv.lastInboundAt.getTime()) ||
        (conv.lastOutboundAt && latest.createdAt.getTime() + 999 < conv.lastOutboundAt.getTime())) {
      return { status: 'HELD', reason: 'review_direction_or_order_unproven' };
    }
    if (OPT_OUT_REGEX.test(incoming.text) || HEALTH_OR_SENSITIVE_REGEX.test(incoming.text) || labelTopic(incoming.text) === 'review' ||
        COMPLAINT_OR_B2B_REGEX.test(incoming.text) || CREATOR_SUPPORT_REGEX.test(incoming.text) ||
        confirmsPurchase(incoming.text) || incoming.isStoryMention ||
        (event.eventType === 'reel_share' && blocksReelInvite(incoming.text)) ||
        /^(?:n[aã]o[.!?\s]*$|agora n[aã]o\b)|\b(?:vou deixar quieto|n[aã]o vou conseguir|pode deixar|vou responder (?:segunda|amanh[ãa])|vou comprar (?:segunda|amanh[ãa]))\b/i.test(incoming.text)) {
      return { status: 'HELD', reason: 'review_contact_not_eligible' };
    }
    const ledger = await this.repo.getRecentLedger(conv.igUserId, 20);
    const knownInbound = ledger.find((m) => m.metaMid === incoming.id && m.direction === 'INBOUND');
    const lastOwn = history?.find((m) => m.fromId === this.config.igUserId);
    const knownOwn = lastOwn && ledger.find((m) => m.metaMid === lastOwn.id && m.direction !== 'INBOUND');
    if (lastOwn && (!knownOwn || knownOwn.direction === 'OUTBOUND_HUMAN') &&
        now.getTime() - Math.max(lastOwn.createdAt.getTime(), incoming.createdAt.getTime()) < HUMAN_PAUSE_MINUTES * 60_000) {
      return { status: 'HELD', reason: 'review_possible_recent_human_reply' };
    }
    const consecutiveLeadMsgs: typeof history = [];
    for (const m of history ?? []) {
      if (m.fromId !== event.igUserId) break;
      if (incoming.createdAt.getTime() - m.createdAt.getTime() > 10 * 60_000) break;
      if (m.text) consecutiveLeadMsgs.unshift(m);
    }
    const mergedIncomingText =
      review.action === 'resume' && consecutiveLeadMsgs.length > 1
        ? consecutiveLeadMsgs.map((m) => m.text).join('\n').trim()
        : incoming.text;
    const priorQuestion = p0 && /^[!?….\s]+$/u.test(incoming.text)
      ? history.slice(1,lastOwn ? history.indexOf(lastOwn) : undefined)
        .find(message=>message.fromId===event.igUserId && /[\p{L}\p{N}]/u.test(message.text) &&
          now.getTime()-message.createdAt.getTime()<P0_RECOVERY_WINDOW_MS)
      : undefined;
    const inbound: NormalizedEvent = {
      ...event, directReview: undefined, reviewedRecovery: true, metaMid: incoming.id, replyToMid: incoming.replyToMid,
      textBody: priorQuestion ? [priorQuestion.text,incoming.text].join('\n') : mergedIncomingText, occurredAt: knownInbound &&
        Math.abs(knownInbound.occurredAt.getTime() - incoming.createdAt.getTime()) <= 999
        ? knownInbound.occurredAt : incoming.createdAt,
    };
    if (review.action === 'resume') {
      if (await this.isLive1212Reply(inbound, history)) {
        return { status: 'IGNORED', reason: 'live1212_reply_recorded' };
      }
      const ownPrompt: LedgerMessage | undefined = lastOwn && (knownOwn || {
        igUserId: conv.igUserId, direction: 'OUTBOUND_HUMAN', metaMid: lastOwn.id,
        bodyText: lastOwn.text, occurredAt: lastOwn.createdAt,
      });
      const reel = await this.resolveReviewedReel(inbound, history);
      if (p0) {
        const leadTurns = lastOwn ? history.slice(0,history.indexOf(lastOwn)) : history;
        if (now.getTime()-incoming.createdAt.getTime() >= P0_RECOVERY_WINDOW_MS ||
            !this.repo.hasP0RecoveryConflict ||
            await this.repo.hasP0RecoveryConflict(conv.igUserId,incoming.createdAt) ||
            await this.repo.live1212SharedPurchase?.(conv.igUserId) ||
            (conv.lastHumanOutboundAt && conv.lastHumanOutboundAt >= inbound.occurredAt) ||
            leadTurns.some(m=>OPT_OUT_REGEX.test(m.text.replace(CREATOR_DECLINE_REGEX,'')) ||
              HEALTH_OR_SENSITIVE_REGEX.test(m.text) || labelTopic(m.text)==='review' ||
              CREATOR_SUPPORT_REGEX.test(m.text) || COMPLAINT_OR_B2B_REGEX.test(m.text) ||
              confirmsPurchase(m.text) || m.isStoryMention)) {
          return {status:'HELD',reason:'p0_recovery_protected'};
        }
        const guard = await this.evaluateHardGuards(conv,inbound,now);
        if (guard) return {status:'HELD',reason:guard};
        const proof = {p0RecoveryMid:incoming.id,p0RecoveryAt:incoming.createdAt};
        if (reel) {
          if ('status' in reel) return reel;
          if (conv.metadata.reelPromptMid === reel.metaMid && typeof conv.metadata.reelPromptKey === 'string') {
            const prior = await this.repo.getSendReceipt(conv.metadata.reelPromptKey);
            if (!prior || prior.status === 'FAILED') {
              delete conv.metadata.reelPromptAt;
              delete conv.metadata.reelPromptMid;
            }
          }
          if (ownPrompt && !knownOwn) await this.repo.appendLedgerMessage(ownPrompt);
          return this.handleReelShare(conv,{...reel,...proof},now,history);
        }
        if (!inbound.textBody) return {status:'IGNORED',reason:'review_share_reference_unproven'};
        for (const native of history.slice().reverse()) {
          const isOwn = native.fromId === this.config.igUserId;
          if ((!isOwn && !leadTurns.includes(native)) || !native.text || native.id===incoming.id ||
              native.createdAt > inbound.occurredAt ||
              ledger.some(message=>message.metaMid===native.id)) continue;
          await this.repo.appendLedgerMessage({
            igUserId:conv.igUserId,direction:isOwn?'OUTBOUND_HUMAN':'INBOUND',metaMid:native.id,
            bodyText:native.text,occurredAt:native.createdAt,
          });
        }
        conv.lastInboundAt = inbound.occurredAt;
        await this.repo.appendLedgerMessage({igUserId:conv.igUserId,direction:'INBOUND',metaMid:incoming.id,
          bodyText:incoming.text,occurredAt:inbound.occurredAt});
        return this.handleDirectInbound(conv,{...inbound,...proof},now);
      }
      if (reel) {
        if ('status' in reel) return reel;
        if (ownPrompt && !knownOwn && ownPrompt.occurredAt < reel.occurredAt) await this.repo.appendLedgerMessage(ownPrompt);
        return this.processEvent(reel, now, history);
      }
      if (event.eventType === 'reel_share' || !incoming.text) {
        return { status: 'HELD', reason: 'review_share_reference_unproven' };
      }
      if (ownPrompt && ownPrompt.occurredAt < incoming.createdAt) {
        if (!knownOwn) await this.repo.appendLedgerMessage(ownPrompt);
        if (conv.stage === 'NEW') {
          const earlierLink = history?.some((m) => m.fromId === this.config.igUserId && /https?:\/\//i.test(m.text));
          const earlierOfferMsg = history?.find((m) => m.fromId === this.config.igUserId && CREATOR_SALES_TEXT.test(m.text) && /R\$/i.test(m.text));
          if (!earlierLink && earlierOfferMsg && offersSmallerOption(ownPrompt.bodyText)) {
            if (!ledger.some((m) => m.metaMid === earlierOfferMsg.id)) {
              await this.repo.appendLedgerMessage({
                igUserId: conv.igUserId, direction: 'OUTBOUND_BOT', metaMid: earlierOfferMsg.id,
                stepName: 'OFFER', campaignCode: conv.activeCampaign, bodyText: earlierOfferMsg.text,
                occurredAt: earlierOfferMsg.createdAt,
              });
            }
            conv.stage = 'OFFER_SENT';
            await this.repo.upsertConversation(conv);
          } else {
            const earlierOffer = Boolean(earlierLink || earlierOfferMsg);
            if (earlierOffer || !this.matchesCommercialPrompt(ownPrompt, conv.activeCampaign, 'INVITE')) {
              return { status: 'HELD', reason: 'review_stage_unproven' };
            }
            conv.stage = 'WAIT_INTEREST';
            await this.repo.upsertConversation(conv);
          }
        }
      }
      return this.processEvent(inbound, now);
    }

    if (!incoming.text) return { status: 'HELD', reason: 'review_direction_or_order_unproven' };

    let triggerRef = review.latestMid;
    if (review.action === 'followup') {
      if (liveInvite) {
        return this.sendReviewedLive1212Invite(conv, inbound, review.text, history, ledger,
          () => new Date(now.getTime() + Date.now() - reviewStartedAt));
      }
      const anchor = ledger.find((m) => m.metaMid === latest.id && m.direction === 'OUTBOUND_BOT');
      if (now.getTime() - latest.createdAt.getTime() < 3 * 60 * 60_000) {
        return { status: 'HELD', reason: 'review_followup_anchor_unproven' };
      }
      if (!anchor?.stepName || !['OFFER', 'DOWNSELL', 'LINK', 'DOWNSELL_LINK'].includes(anchor.stepName) ||
          anchor.campaignCode !== conv.activeCampaign) {
        const link = history?.[1];
        if (latest.text !== OFFICIAL_COPIES.postLinkNote || !link || link.fromId !== this.config.igUserId ||
            link.createdAt > latest.createdAt || link.createdAt <= incoming.createdAt ||
            !['RITUAL28', 'NATAL2026'].includes(conv.activeCampaign)) {
          return { status: 'HELD', reason: 'review_followup_anchor_unproven' };
        }
        const knownLink = ledger.find((m) => m.metaMid === link.id);
        if (knownLink?.campaignCode && knownLink.campaignCode !== conv.activeCampaign) {
          return { status: 'HELD', reason: 'review_followup_anchor_unproven' };
        }
        const check = await this.validateCommercialOffer(conv.activeCampaign === 'NATAL2026' ? 'NATAL229' : 'STANDARD229', now);
        if (!check.ok || !this.checkoutShown({
          igUserId: conv.igUserId, direction: 'OUTBOUND_HUMAN', metaMid: link.id, bodyText: link.text, occurredAt: link.createdAt,
        }, 'LINK', check.offer)) {
          return { status: 'HELD', reason: 'review_followup_anchor_unproven' };
        }
        triggerRef = link.id;
      }
    }
    if (/https?:\/\/|www\.|R\$|CPF\b/i.test(review.text)) {
      return { status: 'HELD', reason: 'review_text_needs_official_route' };
    }
    const outcome = await this.executeSafeSend({
      conv, event: inbound, channel: 'DM', stepName: review.action === 'followup' ? 'REVIEWED_FOLLOWUP' : 'REVIEWED_REPLY',
      campaignCode: conv.activeCampaign, triggerRef, text: review.text,
      decisionSource: 'REVIEWED_RECOVERY', now,
    });
    if (outcome.status === 'PROCESSED') {
      await this.repo.upsertConversation(conv);
      await this.repo.cancelPendingFollowups(conv.igUserId, 'review_replied');
    }
    return outcome;
  }

  private async sendReviewedLive1212Invite(
    conv: ConversationRecord, inbound: NormalizedEvent, text: string, history: NativeDirectMessage[],
    ledger: LedgerMessage[], clock: () => Date,
  ): Promise<ProcessOutcome> {
    const held = (reason: string): ProcessOutcome => ({ status: 'HELD', reason });
    const latest = history[0];
    if (!['RITUAL28', 'NATAL2026'].includes(conv.activeCampaign) || latest.fromId !== this.config.igUserId ||
        latest.createdAt <= inbound.occurredAt || !inbound.metaMid) return held('live1212_invite_followup_unproven');
    const sentBefore = history.some((m) => m.fromId === this.config.igUserId && isLive1212InviteTime(m.createdAt) &&
      Boolean(live1212InviteName(m.text)));
    if (sentBefore) return held('live1212_invite_already_contacted');
    if (history.some((m) => m.fromId === conv.igUserId && (confirmsPurchase(m.text) || OPT_OUT_REGEX.test(m.text)))) {
      return held('live1212_purchase_or_opt_out_in_history');
    }

    const [offer, downsell] = await Promise.all([
      this.repo.getOffer(conv.activeCampaign === 'NATAL2026' ? 'NATAL229' : 'STANDARD229'),
      this.repo.getOffer('DOWNSELL119'),
    ]);
    const canonicalInvite = conv.activeCampaign === 'NATAL2026' ? OFFICIAL_COPIES.inviteNatal : OFFICIAL_COPIES.inviteStandard;
    const inviteBody = canonicalInvite.split('\n\n').slice(1).join('\n\n');
    const withoutPunctuation = (value: string) => plainMessage(value).replace(/[,.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
    const classify = (m: NativeDirectMessage): 'offer' | 'link' | 'followup' | 'invite' | 'faq' | undefined => {
      if (m.fromId !== this.config.igUserId || m.isStoryMention) return;
      const known = ledger.find((entry) => entry.metaMid === m.id);
      if (known && (known.direction === 'INBOUND' || known.bodyText !== m.text || !this.belongsToCampaign(known, conv.activeCampaign))) return;
      const step = known?.direction === 'OUTBOUND_BOT' && known.campaignCode === conv.activeCampaign ? known.stepName : undefined;
      if (step === 'OFFER' || step === 'DOWNSELL') return 'offer';
      if (step === 'LINK' || step === 'DOWNSELL_LINK' || step === 'LINK_RESEND' || step === 'DOWNSELL_LINK_RESEND') return 'link';
      if (step === 'FOLLOWUP_OFFER' || step === 'FOLLOWUP_CHECKOUT' ||
          m.text === OFFICIAL_COPIES.followupOffer || m.text === OFFICIAL_COPIES.followupCheckout) return 'followup';
      if (m.text === canonicalInvite) return 'invite';
      if (m.text === inviteBody) {
        const hello = history[history.indexOf(m) + 1];
        if (hello?.fromId === this.config.igUserId && hello.createdAt <= m.createdAt &&
            m.createdAt.getTime() - hello.createdAt.getTime() <= 120_000 &&
            /^(?:oi+e?|ola)(?: [\p{L}'’ -]{1,32})? aqui e (?:a )?camille (?:da )?follow$/u.test(withoutPunctuation(hello.text))) {
          return 'invite';
        }
      }
      if (m.text === OFFICIAL_COPIES.productExplain || m.text === OFFICIAL_COPIES.productExplore ||
          m.text === OFFICIAL_COPIES.objectionFilter ||
          m.text === RITUAL_PAYMENT_FAQ || m.text === LABEL_REPLIES.flavor || m.text === LABEL_REPLIES.nutrition) return 'faq';
      const native: LedgerMessage = {
        igUserId: conv.igUserId, direction: 'OUTBOUND_HUMAN', metaMid: m.id, bodyText: m.text, occurredAt: m.createdAt,
      };
      if (!this.belongsToCampaign(native, conv.activeCampaign)) return;
      if (this.checkoutShown(native, 'LINK', offer) || this.checkoutShown(native, 'DOWNSELL_LINK', downsell)) return 'link';
      if (this.matchesCommercialPrompt(native, conv.activeCampaign, 'OFFER') ||
          (downsell && m.text === renderOfferMessage(downsell, false))) return 'offer';
    };
    let latestStep = classify(latest);
    const previousOwn = history[1];
    if (!latestStep && previousOwn && previousOwn.createdAt > inbound.occurredAt && previousOwn.createdAt <= latest.createdAt) {
      const prior = classify(previousOwn);
      if (latest.text === OFFICIAL_COPIES.postLinkNote && prior === 'link') latestStep = 'link';
      if (/^faz sentido pra (?:vc|voce)\s*\?$/.test(plainMessage(latest.text))) {
        const greetedName = /^(?:oi+e?|ola) (.+)$/.exec(withoutPunctuation(previousOwn.text))?.[1];
        const person = live1212InviteName(text);
        const offerBeforeHello = history[2];
        if (prior === 'offer' || prior === 'link' || prior === 'faq') latestStep = prior;
        else if (previousOwn.fromId === this.config.igUserId && person && greetedName === withoutPunctuation(person) &&
            offerBeforeHello && offerBeforeHello.createdAt <= previousOwn.createdAt &&
            offerBeforeHello.createdAt > inbound.occurredAt && classify(offerBeforeHello) === 'offer') latestStep = 'offer';
      }
    }
    if (!latestStep) return held('live1212_invite_followup_unproven');
    const treatAsCommercial = latestStep !== 'faq';
    if (treatAsCommercial && clock().getTime() - latest.createdAt.getTime() < 3 * 60 * 60_000) {
      return held('review_followup_anchor_unproven');
    }

    if (latestStep === 'followup') {
      const earlierDeal = history.slice(1).some((m) => {
        if (m.createdAt >= latest.createdAt) return false;
        const step = classify(m);
        return step === 'offer' || step === 'link';
      });
      if (!earlierDeal) return held('live1212_invite_commercial_proof_missing');
    } else {
      const nativeInbound = history.findIndex((m) => m.id === inbound.metaMid);
      const previous = history[nativeInbound + 1];
      const joinedPhoto = previous?.fromId === conv.igUserId && previous.createdAt <= inbound.occurredAt &&
        inbound.occurredAt.getTime() - previous.createdAt.getTime() <= 60_000 &&
        (!previous.replyToMid || !inbound.replyToMid || previous.replyToMid === inbound.replyToMid) &&
        /^(?:tem|pode (?:me )?(?:mandar|enviar)) (?:uma |a )?foto[?!., ]*$/.test(plainMessage(previous.text)) &&
        /^da caixa[?!., ]*$/.test(plainMessage(inbound.textBody));
      const preceding = history[nativeInbound + (joinedPhoto ? 2 : 1)];
      const replyToMid = inbound.replyToMid ?? (joinedPhoto ? previous.replyToMid : undefined);
      const quoted = replyToMid ? history.find((m) => m.id === replyToMid) : preceding;
      const quotedStep = quoted && quoted.createdAt < inbound.occurredAt ? classify(quoted) : undefined;
      if (replyToMid && !quotedStep) return held('live1212_invite_inbound_intent_unproven');
      const input = joinedPhoto ? 'Tem foto da caixa?' : stripLeadingGreeting(inbound.textBody);
      const plain = plainMessage(input);
      const buyingContext = quotedStep === 'offer' || quotedStep === 'link';
      const asksAfterInvite = quotedStep === 'invite' && /^como funciona\s*\?$/.test(plain);
      const topicInitiated = buyingContext || asksAfterInvite || conv.entrySource === 'dm_ritual' || history.some((m) =>
        m.fromId === conv.igUserId && m.createdAt < latest.createdAt && RITUAL_INBOUND_TOPIC.test(m.text));
      const productQuestion = topicInitiated && (PRODUCT_EXPLORE_REGEX.test(input) || PRODUCT_COMPARE_REGEX.test(input) ||
        /\b(?:qual (?:e )?o sabor|quais (?:sao )?os ingredientes|qual (?:e )?a composicao|como (?:prepara|e o preparo))\b/.test(plain) ||
        (buyingContext && /^(?:(?:pode (?:me )?(?:mandar|enviar|mostrar)|tem|queria ver|quero ver) )?(?:uma |a )?foto (?:da caixa|do kit|do produto)[?!., ]*$/.test(plain)));
      const explicitPurchase = DIRECT_OFFER_REQUEST.test(input) || DIRECT_CHECKOUT_REQUEST.test(input) ||
        requestsSmallerOffer(input) || /^(?:quanto (?:custa|fica|sai)|qual (?:e )?o (?:valor|preco)) (?:d[oa] )?(?:kit|ritual|hydroglow|(?:4|quatro|2|duas) caixas)(?: [^?!.,]+)?[?!., ]*$/i.test(plain) ||
        /^(?:eu )?(?:pago|tenho que pagar|preciso pagar|tem que pagar|tem que comprar) (?:(?:pelo|por) )?(?:o )?(?:primeiro )?ritual(?:\? achei que (?:voces )?estavam procurando creators para parceria)?[?!., ]*$/.test(plain) ||
        (topicInitiated && /\b(?:parcelamento|parcelar|quantas vezes no cartao|sem juros)\b/.test(plain));
      const contextual = (quotedStep === 'invite' || quotedStep === 'offer') &&
        /^(?:sim+|quero(?: sim)?|pode(?: sim| (?:me )?(?:passar|mandar|enviar))?|claro|tenho interesse)(?:[,.! ]+(?:perfeito|por favor))?[,.! ]*$/.test(plain);
      if ((!productQuestion && !explicitPurchase && !contextual && !asksAfterInvite) ||
          ((latestStep === 'faq' || latestStep === 'invite') && !topicInitiated) ||
          /\b(?:vou pensar|por enquanto nao|nao agora|me chama depois|deixa (?:para|pra) depois)\b/.test(plain)) {
        return held('live1212_invite_inbound_intent_unproven');
      }
    }

    const { hasStagedLive1212Invite, live1212SharedPurchase, live1212RawHistoryConflict } = this.repo;
    if (!hasStagedLive1212Invite || !live1212SharedPurchase || !live1212RawHistoryConflict) return held('live1212_guards_unavailable');
    const inboundMid = inbound.metaMid;
    const check = async () => {
      const at = clock();
      if (!isLive1212InviteOpen(at)) return 'live1212_invite_closed';
      if (at.getTime() - inbound.occurredAt.getTime() >= DM_WINDOW_HOURS * 60 * 60_000) return 'review_window_unproven';
      if (treatAsCommercial && at.getTime() - latest.createdAt.getTime() < 3 * 60 * 60_000) return 'review_followup_anchor_unproven';
      if (await hasStagedLive1212Invite.call(this.repo, conv.igUserId)) return 'live1212_invite_already_contacted';
      if (await this.repo.isConfirmedBuyer(conv.igUserId) || await live1212SharedPurchase.call(this.repo, conv.igUserId)) return 'live1212_buyer';
      if (await live1212RawHistoryConflict.call(this.repo, this.config.igUserId, conv.igUserId, latest.id, inboundMid, latest.createdAt)) {
        return 'review_history_changed_or_unavailable';
      }
      if (!isLive1212InviteOpen(clock())) return 'live1212_invite_closed';
    };
    const blocked = await check();
    if (blocked) return held(blocked);
    const outcome = await this.executeSafeSend({
      conv, event: inbound, now: clock(), channel: 'DM', campaignCode: LIVE1212_CAMPAIGN,
      stepName: LIVE1212_INVITE_STEP, triggerRef: 'once', text, decisionSource: 'REVIEWED_RECOVERY', beforeTransport: check,
    });
    if (outcome.status === 'PROCESSED') await this.repo.cancelPendingFollowups(conv.igUserId, 'review_replied');
    return outcome;
  }

  private async isLive1212Reply(event: NormalizedEvent, history?: NativeDirectMessage[]): Promise<boolean> {
    if (event.eventType !== 'dm_inbound' || event.isEcho || !event.metaMid ||
        event.igAccountId !== this.config.igUserId || event.occurredAt < LIVE1212_INVITES_FROM ||
        event.occurredAt.getTime() >= LIVE1212_CLOSES.getTime() + 24 * 60 * 60_000 ||
        !isLive1212ReplyCandidate(event.textBody)) return false;

    if (isLive1212RelatedQuestion(event.textBody)) {
      const native = history ?? await this.meta.fetchDirectHistory?.(event.igUserId);
      const idx = native?.findIndex((msg) => msg.id === event.metaMid) ?? -1;
      if (!native || idx < 0) return false;
      const context = native.slice(idx);
      return context.some((msg) => msg.fromId === this.config.igUserId && isLive1212InviteTime(msg.createdAt) &&
        Boolean(live1212InviteName(msg.text)) && Boolean(resolveLive1212Acceptance(
          { igUserId: event.igUserId, inviteMid: msg.id, inviteText: msg.text }, context, this.config.igUserId)));
    }

    const incoming: NativeDirectMessage = {
      id: event.metaMid, fromId: event.igUserId, text: event.textBody,
      createdAt: event.occurredAt, replyToMid: event.replyToMid,
    };
    const previousNative = (messages: NativeDirectMessage[]) => {
      if (event.replyToMid) return messages.find((m) => m.id === event.replyToMid);
      const index = messages.findIndex((m) => m.id === event.metaMid);
      return index >= 0 ? messages[index + 1] : undefined;
    };
    if (history) return isReplyToLive1212Invite(incoming, previousNative(history), this.config.igUserId);

    const ledger = await this.repo.getRecentLedger(event.igUserId, 16);
    const earlier = ledger.filter((m) => m.metaMid && m.metaMid !== event.metaMid &&
      m.occurredAt < event.occurredAt && m.direction !== 'OUTBOUND_PUBLIC_REPLY');
    const message = event.replyToMid ? earlier.find((m) => m.metaMid === event.replyToMid) : earlier.at(-1);
    if (message?.metaMid && isReplyToLive1212Invite(incoming, {
      id: message.metaMid, fromId: message.direction === 'INBOUND' ? event.igUserId : this.config.igUserId,
      text: message.bodyText, createdAt: message.occurredAt,
    }, this.config.igUserId)) return true;
    if (message && !event.replyToMid) return false;
    const native = await this.meta.fetchDirectHistory?.(event.igUserId);
    return !!native && isReplyToLive1212Invite(incoming, previousNative(native), this.config.igUserId);
  }

  async sendLive1212Reminder(entry: Live1212Recipient, clock: () => Date, live: () => Promise<boolean>): Promise<ProcessOutcome> {
    const held = (reason: string, retryable = false): ProcessOutcome => ({ status: 'HELD', reason, retryable });
    if (this.config.engineMode !== 'LIVE' || live1212Window(clock()) !== 'opening') return held('live1212_window_closed');
    const receipt = await this.repo.getSendReceipt(`${entry.igUserId}:${LIVE1212_CAMPAIGN}:${LIVE1212_STEP}:once`);
    if (receipt) return receipt.status === 'SENT' && receipt.metaMessageId
      ? { status: 'PROCESSED', action: `SENT_${LIVE1212_STEP}`, metaMessageId: receipt.metaMessageId }
      : held(`live1212_intent_${receipt.status.toLowerCase()}`);

    const conv = await this.repo.getConversation(entry.igUserId);
    const now = clock();
    if (!conv || conv.optOut || conv.isBuyer || conv.isExistingCreator || conv.holdReason ||
        ['HUMAN_PAUSED', 'STOPPED', 'BOUGHT'].includes(conv.stage) ||
        (conv.humanPausedUntil && conv.humanPausedUntil > now)) return held('live1212_conversation_protected');
    const radar = await checkCreatorRadar(this.repo, this.meta, conv, now);
    if (radar || conv.isExistingCreator) return held(radar ?? 'existing_creator_manual_only',
      radar === 'creator_profile_unavailable' || radar === 'creator_radar_unavailable');

    if (!this.repo.live1212SharedPurchase || !this.repo.live1212RawHistoryConflict) return held('live1212_guards_unavailable');
    const buyer = async () => await this.repo.isConfirmedBuyer(entry.igUserId) || await this.repo.live1212SharedPurchase!(entry.igUserId);
    if (await buyer()) return held('live1212_buyer');
    const history = await this.meta.fetchDirectHistory?.(entry.igUserId, 16);
    if (!history) return held('live1212_history_unavailable', true);
    const consent = resolveLive1212Acceptance(entry, history, this.config.igUserId);
    if (!consent) return held('live1212_no_current_acceptance');
    const { accept, anchor, latest, acknowledgments } = consent;

    const verifiedAt = clock();
    const latestOwn = history.find((m) => m.fromId === this.config.igUserId) ?? anchor;
    if (latest.createdAt > verifiedAt || verifiedAt.getTime() - accept.createdAt.getTime() >= DM_WINDOW_HOURS * 60 * 60_000 ||
        (conv.lastInboundAt && latest.createdAt.getTime() + 999 < conv.lastInboundAt.getTime()) ||
        (conv.lastOutboundAt && latestOwn.createdAt.getTime() + 999 < conv.lastOutboundAt.getTime()) ||
        (conv.lastHumanOutboundAt && verifiedAt.getTime() - conv.lastHumanOutboundAt.getTime() < HUMAN_PAUSE_MINUTES * 60_000)) {
      return held('live1212_order_or_window_unproven');
    }
    if (history.some((msg) => msg.fromId === entry.igUserId && (confirmsPurchase(msg.text) || OPT_OUT_REGEX.test(msg.text)))) {
      return held('live1212_purchase_or_opt_out_in_history');
    }
    const conflict = () => this.repo.live1212RawHistoryConflict!(this.config.igUserId, entry.igUserId,
      accept.id, anchor.id, accept.createdAt, acknowledgments.map((msg) => msg.id));
    if (await conflict()) return held('live1212_history_changed');
    const name = live1212InviteName(anchor.text);
    if (!name) return held('live1212_name_unproven');
    if (!await live()) return held('live1212_not_on_air');
    return this.executeSafeSend({
      conv, channel: 'DM', stepName: LIVE1212_STEP, campaignCode: LIVE1212_CAMPAIGN,
      triggerRef: 'once', text: live1212ReminderText(name), decisionSource: 'RULE', now: clock(),
      event: {
        eventKey: `live1212:${accept.id}`, eventType: 'dm_inbound', igUserId: entry.igUserId,
        igAccountId: this.config.igUserId, metaMid: accept.id, replyToMid: accept.replyToMid,
        isEcho: false, textBody: accept.text, occurredAt: accept.createdAt, rawPayload: {},
      },
      beforeTransport: async () => {
        if (await buyer()) return 'live1212_buyer';
        if (await conflict()) return 'live1212_history_changed';
        if (!await live() || live1212Window(clock()) !== 'opening') return 'live1212_signal_or_window_closed';
      },
    });
  }

  private async resolveReviewedReel(
    inbound: NormalizedEvent,
    history: NativeDirectMessage[],
  ): Promise<NormalizedEvent | ProcessOutcome | undefined> {
    const latestTime = history[0].createdAt.getTime();
    for (const message of history) {
      if (message.fromId !== inbound.igUserId || latestTime - message.createdAt.getTime() >= REEL_BURST_MS) break;
      if (message.isStoryMention) return { status: 'HELD', reason: 'review_contact_not_eligible' };
      let references = [
        ...(message.instagramShares ?? []),
        ...extractInstagramShareReferencesFromText(message.text),
      ];
      let occurredAt = message.id === inbound.metaMid ? inbound.occurredAt : message.createdAt;
      let share: NormalizedEvent | undefined;
      if (!references.length) {
        if (message.text && message.id !== inbound.metaMid) continue;
        const saved = await this.repo.getRecordedReelShare(inbound.igAccountId, inbound.igUserId, message.id);
        if (saved?.signed) {
          if (Math.abs(saved.occurredAt.getTime() - message.createdAt.getTime()) > 999) {
            return { status: 'HELD', reason: 'review_share_history_mismatch' };
          }
          const [recorded] = parseMetaWebhookPayload({ entry: [{ id: inbound.igAccountId, messaging: [saved.payload] }] });
          if (recorded?.igUserId === inbound.igUserId && recorded.metaMid === message.id) {
            if (recorded.isStoryMention) return { status: 'HELD', reason: 'review_contact_not_eligible' };
            if (recorded.eventType === 'reel_share') {
              share = recorded;
              occurredAt = saved.occurredAt;
              references = recorded.instagramShares ?? [];
            }
          }
        }
        if (!references.length && (saved || !message.text)) {
          references = await this.meta.fetchDirectShareReferences?.(message.id, inbound.igUserId) ?? [];
        }
      }
      if (!references.length) continue;
      return {
        ...inbound, eventType: 'reel_share', metaMid: message.id, replyToMid: message.replyToMid,
        signedMetaWebhook: Boolean(share), instagramShares: references,
        occurredAt, textBody: message.text || share?.textBody || '',
      };
    }
  }

  private async mergeCoalescedBurstText(
    conv: ConversationRecord,
    event: NormalizedEvent,
  ): Promise<NormalizedEvent> {
    const ledger = await this.repo.getRecentLedger(conv.igUserId, 10);
    if (ledger.length < 2) return event;
    const coalescedParts: string[] = [];
    for (let i = ledger.length - 1; i >= 0; i--) {
      const msg = ledger[i];
      if (msg.direction !== 'INBOUND') break;
      if (event.metaMid && msg.metaMid === event.metaMid) continue;
      if (msg.stepName !== 'COALESCED_INBOUND') break;
      if (event.occurredAt.getTime() - msg.occurredAt.getTime() > 60_000) break;
      coalescedParts.unshift(msg.bodyText);
    }
    if (!coalescedParts.length) return event;
    return {
      ...event,
      textBody: [...coalescedParts, event.textBody].join('\n').trim(),
    };
  }

  private async hydrateFromRecentMetaOnce(
    conv: ConversationRecord,
    messages?: Awaited<ReturnType<NonNullable<MetaClient['fetchRecentMessagesOnce']>>>,
  ): Promise<void> {
    let msgs = messages;
    if (!msgs) {
      if (this.meta.fetchDirectHistory) {
        const raw = await this.meta.fetchDirectHistory(conv.igUserId, 6);
        if (!raw) return; // Falha/timeout temporário na Meta: não trava coldHydrated como true
        msgs = raw.filter((m) => m.text).reverse();
      } else if (this.meta.fetchRecentMessagesOnce) {
        msgs = await this.meta.fetchRecentMessagesOnce(conv.igUserId, 5);
      } else {
        return;
      }
    }
    conv.metadata = { ...conv.metadata, coldHydrated: true };
    if (msgs.length === 0) {
      await this.repo.upsertConversation(conv);
      return;
    }
    let inferredStage = conv.stage;
    let inferredCampaign = conv.activeCampaign;
    for (const m of msgs) {
      const isOwn = m.fromId === this.config.igUserId;
      if (!isOwn && m.fromId !== conv.igUserId) continue;
      let inferredStep: string | undefined;
      if (isOwn) {
        if (/seguro\.follownutrition\.com\.br\/r\/SW9QMOVU5N:2/i.test(m.text)) {
          inferredStep = 'DOWNSELL_LINK';
          inferredStage = 'DOWNSELL_LINK_SENT';
        } else if (/follownutrition\.com\.br\/ritual28|seguro\.follownutrition\.com\.br/i.test(m.text)) {
          inferredStep = 'LINK';
          inferredStage = 'LINK_SENT';
        } else if (/119,00|2 caixas de HydroGlow/i.test(m.text) && !['LINK_SENT', 'DOWNSELL_LINK_SENT'].includes(inferredStage)) {
          inferredStep = 'DOWNSELL';
          inferredStage = 'DOWNSELL_OFFERED';
        } else if (/233,92|229,90|quer que eu te envie o link/i.test(m.text) && inferredStage !== 'LINK_SENT') {
          inferredStep = 'OFFER';
          inferredStage = 'OFFER_SENT';
        } else if (
          /posso te passar.*(condi|detalhes)|seleção de natal|teamfollow/i.test(m.text) &&
          inferredStage === 'NEW'
        ) {
          inferredStep = 'INVITE';
          inferredStage = 'WAIT_INTEREST';
        }
        if (/seleção de natal|condição de natal/i.test(m.text)) {
          inferredCampaign = 'NATAL2026';
        }
      } else if (CREATOR_SUPPORT_REGEX.test(m.text)) {
        conv.isExistingCreator = true;
      }
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId,
        direction: isOwn ? 'OUTBOUND_BOT' : 'INBOUND',
        metaMid: m.id || undefined,
        stepName: inferredStep,
        campaignCode: inferredStep ? inferredCampaign : undefined,
        bodyText: m.text,
        occurredAt: m.createdAt,
      });
    }
    conv.stage = inferredStage;
    conv.activeCampaign = inferredCampaign;
    await this.repo.upsertConversation(conv);
  }

  private async isKnownBotMid(igUserId: string, metaMid?: string): Promise<boolean> {
    if (!metaMid) return false;
    if (this.repo.isBotMessageId) {
      return this.repo.isBotMessageId(igUserId, metaMid);
    }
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
      return event.reviewedRecovery
        ? ageMs < (DM_WINDOW_HOURS - 0.5) * 60 * 60_000
        : ageMs <= REEL_WINDOW_HOURS * 60 * 60_000;
    }
    return ageMs <= DM_WINDOW_HOURS * 60 * 60_000;
  }

  private async evaluateHardGuards(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
    allowBuyerSupport = false,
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
      await this.repo.upsertConversation(conv);
      await this.repo.syncRadarPreferences(conv.igUserId, true, conv.humanPausedUntil, now);
      return 'opt_out_detected';
    }

    if ((!conv.holdReason || conv.holdReason === 'buyer_confirmed') && event.eventType !== 'comment' &&
        (HEALTH_OR_SENSITIVE_REGEX.test(event.textBody) || labelTopic(event.textBody,this.isLabelFollowup(conv,event)) === 'review')) {
      await this.holdLabelReview(conv,now);
      return 'health_sensitive';
    }

    // 2. Comprador confirmado na Yampi -> suprimir comercial (fica com pós-compra)
    const isBuyer = conv.isBuyer || (await this.repo.isConfirmedBuyer(conv.igUserId));
    if (isBuyer && !allowBuyerSupport) {
      conv.isBuyer = true;
      conv.stage = 'BOUGHT';
      conv.holdReason = 'buyer_confirmed';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'buyer_confirmed');
      return 'buyer_confirmed';
    }

    // 3. Pausa humana ativa (20 min desde última msg de qualquer lado)
    if (conv.humanPausedUntil && conv.humanPausedUntil.getTime() > now.getTime()) {
      return 'human_pause_active';
    }

    // 4. Retenções sensíveis existentes (saúde, reclamação, incerto, handoffs sensíveis já registrados)
    if (
      conv.holdReason === 'health_sensitive' ||
      conv.holdReason === 'complaint' ||
      conv.holdReason === 'uncertain_send' ||
      conv.stage === 'HUMAN_PAUSED'
    ) {
      return `held_${conv.holdReason ?? 'human_paused'}`;
    }

    // 5. Detecção imediata de tema de saúde/gestante ou reclamação/B2B -> HUMAN
    if (HEALTH_OR_SENSITIVE_REGEX.test(event.textBody)) {
      conv.metadata.stageBeforeHold = conv.stage;
      conv.metadata.heldAt = now.toISOString();
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = 'health_sensitive';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'health_sensitive');
      return 'health_sensitive';
    }
    if (COMPLAINT_OR_B2B_REGEX.test(event.textBody) || (event.eventType !== 'comment' &&
        SHIPPING_QUESTION.test(plainMessage(event.textBody)) && ORDER_SUPPORT.test(plainMessage(event.textBody)))) {
      conv.metadata.stageBeforeHold = conv.stage;
      conv.metadata.heldAt = now.toISOString();
      conv.stage = 'HUMAN_PAUSED';
      conv.holdReason = 'complaint';
      await this.repo.cancelPendingFollowups(conv.igUserId, 'complaint');
      return 'complaint';
    }

    return null;
  }

  private async inviteLive21(conv: ConversationRecord, event: NormalizedEvent, now: Date): Promise<ProcessOutcome> {
    const comment=event.eventType==='comment';
    if (conv.holdReason || await this.repo.live1212SharedPurchase?.(conv.igUserId)) {
      return {status:'HELD',reason:'live2112_unavailable'};
    }
    if (reminderWindow(now) && !comment) {
      return this.executeSafeSend({conv,event,channel:'DM',campaignCode:LIVE21,stepName:LIVE21_REMINDER,
        triggerRef:'once',text:LIVE21_REMINDER_TEXT,decisionSource:'RULE',now,
        beforeTransport:async()=>reminderWindow(this.clock()) ? undefined : 'live2112_closed'});
    }
    const previous=await this.repo.getSendReceipt(conv.igUserId+':'+LIVE21+':'+LIVE21_INVITE+':once');
    if (previous?.status==='SENT' && previous.metaMessageId) {
      if (comment || !inReminderReach(now)) return {status:'IGNORED',reason:'live2112_already_registered'};
      return this.executeSafeSend({conv,event,channel:'DM',campaignCode:LIVE21,stepName:'LIVE2112_CONFIRMED',
        triggerRef:'once',text:LIVE21_CONFIRM_TEXT,decisionSource:'RULE',now});
    }
    if (comment) {
      if (await this.repo.hasP0RecoveryConflict?.(conv.igUserId,event.occurredAt)) {
        return {status:'HELD',reason:'live2112_pending_send'};
      }
      const h=await this.meta.fetchDirectHistory?.(conv.igUserId,20,true);
      if (!h) return {status:'HELD',reason:'live2112_history_unproven',retryable:true};
      if (h.some(m=>m.createdAt>=event.occurredAt && (m.fromId===conv.igUserId
        ? liveNegative(m.text) || confirmsPurchase(m.text) || liveGiftSupport(m.text)
        : /pedido de lembrete|te lembrar.{0,20}(?:19h50|20h)|lista vip.{0,40}live/i.test(m.text)))) return {status:'HELD',reason:'live2112_history_conflict'};
    }
    if (comment && +now>=LIVE21_DEFER_COMMENTS_FROM) {
      // A comment alone allows a single private reply. Save it for the live, even after restart.
      if (!event.commentId || !event.mediaId || previous || !liveRequest(event.textBody)) {
        return {status:'HELD',reason:'live2112_comment_conflict'};
      }
      if (!conv.metadata.live21Deferred) {
        conv.metadata.live21Deferred={commentId:event.commentId,mediaId:event.mediaId,at:event.occurredAt.toISOString()};
        conv.metadata.live21Mentioned=true;
        await this.repo.upsertConversation(conv);
      }
      return {status:'PROCESSED',action:'LIVE2112_DEFERRED_PRIVATE'};
    }
    const result=await this.executeSafeSend({conv,event,channel:comment?'COMMENT_PRIVATE_REPLY':'DM',
      campaignCode:LIVE21,stepName:LIVE21_INVITE,triggerRef:'once',text:liveInvite(now,comment),decisionSource:'RULE',now,
      beforeTransport:async()=>inviteWindow(this.clock()) ? undefined : 'live2112_invites_closed'});
    if (result.metaMessageId) {
      conv.metadata.live21Mentioned=true;
      await this.repo.upsertConversation(conv);
    }
    return result;
  }

  private async answerLiveGift(conv: ConversationRecord,event: NormalizedEvent,now: Date): Promise<ProcessOutcome> {
    if (await this.repo.live1212SharedPurchase?.(conv.igUserId)) return {status:'HELD',reason:'buyer_confirmed'};
    const comment=event.eventType==='comment';
    const invite=!conv.metadata.live21Mentioned;
    if (comment && !invite) return {status:'IGNORED',reason:'live2112_already_contacted'};
    const answer=giftResponse(now,conv,event.textBody,invite);
    const creator=conv.activeCampaign==='RITUAL28' && ['WAIT_INTEREST','OFFER_SENT','LINK_SENT'].includes(conv.stage);
    const cta=conv.stage.startsWith('DOWNSELL') ? '' : creator
      ? conv.stage==='WAIT_INTEREST' ? 'Posso te passar a condição do Ritual de 28 dias?' :
        conv.stage==='OFFER_SENT' ? OFFICIAL_COPIES.offerLinkPrompt : ''
      : 'Se quiser começar agora, você pode escolher seu kit na loja oficial.\n'+B2C_STORE_URL;
    const result=await this.executeSafeSend({conv,event,channel:comment?'COMMENT_PRIVATE_REPLY':'DM',
      campaignCode:conv.activeCampaign,stepName:'FAQ_GIFT_2112',triggerRef:event.commentId||event.metaMid||event.eventKey,
      text:answer+(cta?'\n\n'+cta:''),decisionSource:'RULE',now,
      beforeTransport:async()=>{
        const at=this.clock();
        if (!inviteWindow(at) || giftResponse(at,conv,event.textBody,invite)!==answer) return 'gift_expired';
        if (comment) {
          const latest=await this.meta.fetchDirectHistory?.(event.igUserId,1,true);
          if (!latest || latest.some(m=>m.createdAt>=event.occurredAt)) return 'gift_history_changed';
        }
        return undefined;
      }});
    if (result.metaMessageId) {
      conv.metadata.live21Mentioned=true;
      if (answer.includes('reservar o novo brinde')) conv.metadata.gift21Offered=now.toISOString();
      await this.repo.upsertConversation(conv);
    }
    return result;
  }

  private async live21Public(conv:ConversationRecord,commentId:string,history:NativeDirectMessage[]):Promise<ProcessOutcome> {
    const id=conv.igUserId;
    // Never reuse a private/hidden proof to post publicly. Verify the still-visible comment twice.
    const proof=async()=>{
      const c=await this.meta.fetchReviewedRitualComment?.(commentId);
      if (!c || !c.publicVisible || c.id!==commentId || c.fromId!==id || !liveRequest(c.text) ||
          !(inviteWindow(new Date(c.timestamp))||reminderWindow(new Date(c.timestamp))) ||
          Date.parse(c.timestamp)>+this.clock()) return;
      return c;
    };
    const c=await proof();
    if (!c) return {status:'HELD',reason:'closed'};
    const event:NormalizedEvent={eventKey:'live2112-public:'+commentId,eventType:'comment',
      igUserId:id,igAccountId:this.config.igUserId,commentId,mediaId:c.mediaId,isEcho:false,
      textBody:c.text,occurredAt:new Date(c.timestamp),rawPayload:{}};
    return this.executeSafeSend({conv,event,channel:'COMMENT_PUBLIC_REPLY',campaignCode:LIVE21,
      stepName:LIVE21_REMINDER,triggerRef:'once',text:LIVE21_PUBLIC_TEXT,decisionSource:'RULE',now:this.clock(),
      beforeTransport:async()=>{
        const fresh=await proof();
        if (!fresh || fresh.mediaId!==c.mediaId || fresh.text!==c.text) return 'comment_changed';
        const d=await this.meta.fetchDirectHistory?.(id,1,true);
        if (!d || d[0]?.id!==history[0]?.id) return 'history_changed';
        const current=await this.repo.getConversation(id);
        if (!current || current.isBuyer || current.optOut || current.holdReason ||
          ['HUMAN_PAUSED','BOUGHT','STOPPED'].includes(current.stage) ||
          (current.humanPausedUntil && current.humanPausedUntil>this.clock()) ||
          await this.repo.isConfirmedBuyer(id) || await this.repo.live1212SharedPurchase?.(id)) return 'protected';
        if (!reminderWindow(this.clock())) return 'expired';
      }});
  }

  async sendLive21Reminder(entry: Live21Entry): Promise<ProcessOutcome> {
    const now=this.clock();
    const hold=(reason:string,retryable=false):ProcessOutcome=>({status:'HELD',reason,retryable});
    if (this.config.engineMode!=='LIVE' || !reminderWindow(now)) return hold('outside_window');
    const id=entry.igUserId;
    const receipt=await this.repo.getSendReceipt(id+':'+LIVE21+':'+LIVE21_INVITE+':once');
    if (entry.deferred ? (!!receipt || !entry.commentId || !!entry.inviteMid) :
        (receipt?.status!=='SENT' || !entry.inviteMid || entry.inviteMid!==receipt.metaMessageId)) return hold('missing_receipt');
    if (await this.repo.getSendReceipt(id+':'+LIVE21+':'+LIVE21_REMINDER+':once')) return hold('already_attempted');
    const conv=await this.repo.getConversation(id);
    if (!conv || conv.isBuyer || conv.optOut || conv.holdReason ||
        ['HUMAN_PAUSED','BOUGHT','STOPPED'].includes(conv.stage) || (conv.humanPausedUntil && conv.humanPausedUntil>now)) return hold('protected');
    const radar = await checkCreatorRadar(this.repo,this.meta,conv,now);
    if (radar && radar !== 'omnichannel_open_case') return hold('protected');
    const buyer=async()=>await this.repo.isConfirmedBuyer(id)||await this.repo.live1212SharedPurchase?.(id);
    if (await buyer()) return hold('buyer');
    const history=await this.meta.fetchDirectHistory?.(id,30,true);
    if (!history) return hold('unavailable',true);
    if (history.some(m=>m.fromId===id && (OPT_OUT_REGEX.test(m.text)||confirmsPurchase(m.text)||
        (m.createdAt>=entry.invitedAt && (HEALTH_OR_SENSITIVE_REGEX.test(m.text)||liveGiftSupport(m.text)||
        CREATOR_SUPPORT_REGEX.test(m.text)||COMPLAINT_OR_B2B_REGEX.test(m.text)))))) return hold('sensitive');
    const route=nativeReminderWindow(entry,history,this.config.igUserId,this.clock());
    if (entry.deferred) {
      const saved=conv.metadata.live21Deferred as {commentId:string;mediaId:string;at:string}|undefined;
      if (!saved || saved.commentId!==entry.commentId || Date.parse(saved.at)!==+entry.invitedAt) return hold('missing_registration');
      const verify=async()=>{
        const c=await this.meta.fetchReviewedRitualComment?.(saved.commentId,'live21-private');
        if (!c || c.id!==saved.commentId || c.mediaId!==saved.mediaId || c.fromId!==id ||
            !liveRequest(c.text) || Date.parse(c.timestamp)!==+entry.invitedAt || +entry.invitedAt>+this.clock() ||
            !(inviteWindow(entry.invitedAt)||reminderWindow(entry.invitedAt))) return;
        return c;
      };
      const proof=await verify();
      if (!proof) return hold('comment_unverified',true);
      if (route==='closed') {
        if (await this.repo.hasP0RecoveryConflict?.(id,entry.invitedAt)) return hold('pending_send');
        const event:NormalizedEvent={eventKey:'live2112-private:'+saved.commentId,eventType:'comment',
          igUserId:id,igAccountId:this.config.igUserId,commentId:saved.commentId,mediaId:saved.mediaId,
          textBody:proof.text,isEcho:false,occurredAt:entry.invitedAt,rawPayload:{}};
        return this.executeSafeSend({conv,event,channel:'COMMENT_PRIVATE_REPLY',campaignCode:LIVE21,
          stepName:LIVE21_REMINDER,triggerRef:'once',text:LIVE21_REMINDER_TEXT,decisionSource:'RULE',now:this.clock(),
          beforeTransport:async()=>{
            if (await buyer()) return 'buyer';
            const current=await this.repo.getConversation(id);
            if (!current || current.optOut || current.holdReason || current.isBuyer ||
              ['HUMAN_PAUSED','STOPPED','BOUGHT'].includes(current.stage) ||
              (current.humanPausedUntil && current.humanPausedUntil>this.clock())) return 'protected';
            const fresh=await this.meta.fetchDirectHistory?.(id,1,true);
            if (!fresh || fresh[0]?.id!==history[0]?.id) return 'history_changed';
            if (!(await verify())) return 'comment_unverified';
            if (!reminderWindow(this.clock())) return 'expired';
          }});
      }
    }
    if (LIVE21_PUBLIC_ENABLED && route==='closed' && entry.commentId) return this.live21Public(conv,entry.commentId,history);
    if (route!=='open') return hold(route);
    const inbound=history.find(m=>m.fromId===id)!;
    if (conv.lastInboundAt && +conv.lastInboundAt>+inbound.createdAt+999) return hold('changed',true);
    const event:NormalizedEvent={eventKey:'live2112-reminder:'+entry.inviteMid,eventType:'dm_inbound',
      igUserId:id,igAccountId:this.config.igUserId,metaMid:inbound.id,isEcho:false,textBody:inbound.text,
      occurredAt:inbound.createdAt,rawPayload:{}};
    return this.executeSafeSend({conv,event,channel:'DM',campaignCode:LIVE21,stepName:LIVE21_REMINDER,
      triggerRef:'once',text:LIVE21_REMINDER_TEXT,decisionSource:'RULE',now:this.clock(),beforeTransport:async()=>{
        if (await buyer()) return 'buyer';
        const fresh=await this.meta.fetchDirectHistory?.(id,1);
        if (!fresh?.[0] || fresh[0].id!==history[0].id) return 'history_changed';
        if (!reminderWindow(this.clock()) || +this.clock()-+inbound.createdAt>=86_400_000-5000) return 'expired';
      }});
  }


  private async handleLive1212OfferTrigger(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const comment = event.eventType === 'comment';
    if (this.config.engineMode !== 'LIVE') return { status: 'HELD', reason: 'live1212_sender_not_live' };
    if (!event.signedMetaWebhook || event.igAccountId !== this.config.igUserId ||
        !(comment ? event.commentId : event.metaMid) || event.occurredAt > now) {
      return { status: 'HELD', reason: 'live1212_source_unproven' };
    }
    if (conv.optOut || conv.stage === 'STOPPED') return { status: 'HELD', reason: 'opt_out_preserved' };
    if (conv.stage === 'HUMAN_PAUSED' || (conv.humanPausedUntil && conv.humanPausedUntil > now) ||
        (conv.holdReason && conv.holdReason !== 'buyer_confirmed')) {
      return { status: 'HELD', reason: 'live1212_conversation_protected' };
    }
    if (!comment && ((conv.lastInboundAt && conv.lastInboundAt > event.occurredAt) ||
        (conv.lastHumanOutboundAt && conv.lastHumanOutboundAt > event.occurredAt))) {
      return { status: 'IGNORED', reason: 'live1212_request_superseded' };
    }

    const radar = await checkCreatorRadar(this.repo, this.meta, conv, now, { trustedUsername: event.username });
    if (radar) return { status: 'HELD', reason: radar,
      retryable: radar === 'creator_radar_unavailable' || radar === 'creator_profile_unavailable' };
    if (!comment) {
      await this.repo.appendLedgerMessage({
        igUserId: conv.igUserId, direction: 'INBOUND', metaMid: event.metaMid,
        bodyText: event.textBody, occurredAt: event.occurredAt,
      });
      conv.lastInboundAt = event.occurredAt;
      await this.repo.upsertConversation(conv);
    }

    // Comment private replies are constrained to the actual broadcast by Meta's transport.
    return this.executeSafeSend({
      conv,
      event,
      channel: comment ? 'COMMENT_PRIVATE_REPLY' : 'DM',
      stepName: LIVE1212_OFFER_STEP,
      campaignCode: LIVE1212_OFFER_CAMPAIGN,
      triggerRef: 'once',
      text: LIVE1212_OFFER_COPY,
      decisionSource: 'RULE',
      now,
      allowExplicitLiveOffer: true,
    });
  }

  private async handleStory14DiasEntry(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const rawStoryId =
      (event.rawPayload as { message?: { reply_to?: { story?: { id?: unknown } } } })?.message?.reply_to?.story?.id;
    const prev = getStory14DiasMeta(conv.metadata) ?? {};
    const replies = Array.isArray(prev.replies) ? [...prev.replies] : [];
    const replyText = event.textBody.trim().slice(0, 120) || '[story_reaction]';
    if (!replies.some((r) => event.metaMid && r.mid === event.metaMid)) {
      replies.push({ at: event.occurredAt.toISOString(), mid: event.metaMid, text: replyText });
    }
    conv.metadata = {
      ...conv.metadata,
      story14Dias: {
        ...prev,
        firstAt: prev.firstAt ?? event.occurredAt.toISOString(),
        firstText: prev.firstText ?? replyText,
        storyId: prev.storyId ?? (typeof rawStoryId === 'string' ? rawStoryId : null),
        replies: replies.slice(-10),
      },
    };
    await this.repo.upsertConversation(conv);

    if (prev.hookSentAt) {
      return { status: 'IGNORED', reason: 'story_14dias_additional_reply_recorded' };
    }

    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: STORY_14DIAS_HOOK_STEP,
      campaignCode: STORY_14DIAS_CAMPAIGN,
      triggerRef: 'once',
      text: STORY_14DIAS_HOOK_COPY,
      decisionSource: 'RULE',
      now,
    });
    if (res.status === 'PROCESSED') {
      const updatedMeta = getStory14DiasMeta(conv.metadata) ?? {};
      conv.metadata = {
        ...conv.metadata,
        story14Dias: {
          ...updatedMeta,
          hookSentAt: now.toISOString(),
          hookMid: res.metaMessageId,
        },
      };
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async handleStory14DiasReply(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
    decisionSource: DecisionSource = 'RULE',
  ): Promise<ProcessOutcome> {
    const prev = getStory14DiasMeta(conv.metadata) ?? {};
    if (!prev.hookSentAt) {
      return { status: 'IGNORED', reason: 'story_14dias_hook_not_sent' };
    }
    if (prev.linkSentAt) {
      return { status: 'IGNORED', reason: 'story_14dias_link_already_sent' };
    }
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: STORY_14DIAS_LINK_STEP,
      campaignCode: STORY_14DIAS_CAMPAIGN,
      triggerRef: 'once',
      text: STORY_14DIAS_LINK_COPY,
      decisionSource,
      now,
    });
    if (res.status === 'PROCESSED') {
      const updatedMeta = getStory14DiasMeta(conv.metadata) ?? {};
      conv.metadata = {
        ...conv.metadata,
        story14Dias: {
          ...updatedMeta,
          linkSentAt: now.toISOString(),
          linkMid: res.metaMessageId,
        },
      };
      if (conv.stage === 'NEW') {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'LINK_SENT';
        conv.entrySource = 'story_14dias_20261226';
      }
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async handleStoryEmoji2312Entry(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const rawStoryId =
      (event.rawPayload as { message?: { reply_to?: { story?: { id?: unknown } } } })?.message?.reply_to?.story?.id;
    const prev = (conv.metadata.storyEmoji2312 as {
      firstAt?: string;
      firstGuess?: string;
      storyId?: string | null;
      guesses?: Array<{ at: string; mid?: string; text: string }>;
      hookSentAt?: string;
      linkSentAt?: string;
    } | undefined) ?? {};
    const guesses = Array.isArray(prev.guesses) ? [...prev.guesses] : [];
    const guessText = event.textBody.trim().slice(0, 120);
    if (!guesses.some((g) => event.metaMid && g.mid === event.metaMid)) {
      guesses.push({ at: event.occurredAt.toISOString(), mid: event.metaMid, text: guessText });
    }
    conv.metadata = {
      ...conv.metadata,
      storyEmoji2312: {
        ...prev,
        firstAt: prev.firstAt ?? event.occurredAt.toISOString(),
        firstGuess: prev.firstGuess ?? guessText,
        storyId: prev.storyId ?? (typeof rawStoryId === 'string' ? rawStoryId : null),
        guesses: guesses.slice(-10),
      },
    };
    await this.repo.upsertConversation(conv);

    if (prev.hookSentAt) {
      return { status: 'IGNORED', reason: 'story_emoji_2312_additional_guess_recorded' };
    }

    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: STORY_EMOJI_2312_HOOK_STEP,
      campaignCode: STORY_EMOJI_2312_CAMPAIGN,
      triggerRef: 'once',
      text: STORY_EMOJI_2312_HOOK_COPY,
      decisionSource: 'RULE',
      now,
    });
    if (res.status === 'PROCESSED') {
      const updatedMeta = (conv.metadata.storyEmoji2312 as Record<string, unknown>) ?? {};
      conv.metadata = {
        ...conv.metadata,
        storyEmoji2312: {
          ...updatedMeta,
          hookSentAt: now.toISOString(),
          hookMid: res.metaMessageId,
        },
      };
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async handleStoryEmoji2312Reply(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const prev = (conv.metadata.storyEmoji2312 as { hookSentAt?: string; linkSentAt?: string } | undefined) ?? {};
    if (!prev.hookSentAt) {
      return { status: 'IGNORED', reason: 'story_emoji_2312_hook_not_sent' };
    }
    if (prev.linkSentAt) {
      return { status: 'IGNORED', reason: 'story_emoji_2312_link_already_sent' };
    }
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: STORY_EMOJI_2312_LINK_STEP,
      campaignCode: STORY_EMOJI_2312_CAMPAIGN,
      triggerRef: 'once',
      text: STORY_EMOJI_2312_LINK_COPY,
      decisionSource: 'RULE',
      now,
    });
    if (res.status === 'PROCESSED') {
      const updatedMeta = (conv.metadata.storyEmoji2312 as Record<string, unknown>) ?? {};
      conv.metadata = {
        ...conv.metadata,
        storyEmoji2312: {
          ...updatedMeta,
          linkSentAt: now.toISOString(),
          linkMid: res.metaMessageId,
        },
      };
      if (conv.stage === 'NEW') {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'LINK_SENT';
        conv.entrySource = 'story_emoji_2312';
      }
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async handleStoryEmoji2312WinnerReply(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const prev = (conv.metadata.storyEmoji2312 as { winnerDetailsSentAt?: string } | undefined) ?? {};
    if (prev.winnerDetailsSentAt) {
      return { status: 'IGNORED', reason: 'story_emoji_2312_winner_details_already_sent' };
    }
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: STORY_EMOJI_2312_WINNER_STEP,
      campaignCode: STORY_EMOJI_2312_CAMPAIGN,
      triggerRef: 'once',
      text: STORY_EMOJI_2312_WINNER_DETAILS_COPY,
      decisionSource: 'RULE',
      now,
    });
    if (res.status === 'PROCESSED') {
      const updatedMeta = (conv.metadata.storyEmoji2312 as Record<string, unknown>) ?? {};
      conv.metadata = {
        ...conv.metadata,
        storyEmoji2312: {
          ...updatedMeta,
          winnerReplyAt: event.occurredAt.toISOString(),
          winnerReplyMid: event.metaMid,
          winnerDetailsSentAt: now.toISOString(),
          winnerDetailsMid: res.metaMessageId,
        },
      };
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async handleCommentTrigger(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    if (isBrindeTrigger(event.textBody)) {
      const triggerRef = event.commentId || event.eventKey;
      const dmRes = await this.executeSafeSend({
        conv,
        event,
        channel: 'COMMENT_PRIVATE_REPLY',
        stepName: 'BRINDE_OFFER',
        campaignCode: 'B2C_LOJA',
        triggerRef,
        text: renderBrindeOfferMessage(now),
        decisionSource: 'RULE',
        now,
      });
      if (dmRes.status !== 'PROCESSED') return dmRes;
      if (conv.stage === 'NEW') {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'LINK_SENT';
        conv.entrySource = 'comment_brinde';
        conv.holdReason = undefined;
        conv.metadata = { ...conv.metadata, b2cKit: '4' };
        await this.repo.upsertConversation(conv);
      }
      if (event.commentId && !event.isProactiveCommentScan) {
        await this.executeSafeSend({
          conv,
          event,
          channel: 'COMMENT_PUBLIC_REPLY',
          stepName: 'PUBLIC_ACK_BRINDE',
          campaignCode: 'B2C_LOJA',
          triggerRef,
          text: PUBLIC_COMMENT_ACK.BRINDE,
          decisionSource: 'RULE',
          now,
        });
      }
      return dmRes;
    }
    if (/^(?:copo|garrafa|garrafinha)[\s!?.,🧡✨]*$/iu.test(event.textBody.trim())) {
      return this.executeSafeSend({conv,event,channel:'COMMENT_PRIVATE_REPLY',stepName:'FAQ_COPO',
        campaignCode:'B2C_LOJA',triggerRef:event.commentId || event.eventKey,text:COPO_REPLY,decisionSource:'RULE',now});
    }
    const isNatal = now < NATAL_BONUS_END && TRIGGER_KEYWORDS.NATAL.test(event.textBody);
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

  private inboundEntrySource(event: NormalizedEvent): string | undefined {
    if (event.signedMetaWebhook && event.adReferral) return 'click_to_direct';
    if (event.eventType === 'story_reply') return 'story_reply';
    if (event.signedMetaWebhook && event.inboxFolder === 'requests') return 'direct_requests';
    return undefined;
  }

  private async handleDirectInbound(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    const text = event.textBody.trim();
    const isNatalCampaign = conv.activeCampaign === 'NATAL2026' && now < NATAL_BONUS_END;
    const isB2cCampaign = conv.activeCampaign === 'B2C_LOJA';
    const wantsPublicStore = B2C_PERSONAL_INTENT_REGEX.test(text) ||
      ((conv.stage === 'NEW' || isB2cCampaign) && isStoreKeyword(text)) ||
      (conv.stage === 'NEW' && DIRECT_PRODUCT_PURCHASE.test(plainMessage(stripLeadingGreeting(text))));
    const story14Meta = getStory14DiasMeta(conv.metadata);
    const story14DiasActive = isStory14DiasReplyWindow(now) && Boolean(story14Meta?.hookSentAt);
    const story14DiasAwaitingLink = story14DiasActive && !story14Meta?.linkSentAt;
    const isOrganicNonCreatorNew =
      conv.stage === 'NEW' &&
      conv.activeCampaign !== 'NATAL2026' &&
      !story14DiasAwaitingLink &&
      !['comment_ritual', 'reel_share', 'dm_ritual'].includes(conv.entrySource ?? '') &&
      !CREATOR_ENTRY_REGEX.test(text) &&
      !CREATOR_SOFT_INTEREST_REGEX.test(text);
    const plainPreview = plainMessage(text);
    const composite = analyzeCompositeQuestion(plainPreview);
    const topic = labelTopic(text, this.isLabelFollowup(conv,event));
    if (topic === 'review') return this.holdLabelReview(conv,now);
    if (topic && !composite.isMultiQuestion && !composite.asksOfferOrPrice) {
      const targetCampaign = isOrganicNonCreatorNew ? 'B2C_LOJA' : conv.activeCampaign;
      const result = await this.executeSafeSend({
        conv,event,channel:'DM',stepName:'FAQ_LABEL_' + topic.toUpperCase(),campaignCode:targetCampaign,
        triggerRef:event.metaMid || event.eventKey,text:LABEL_REPLIES[topic],decisionSource:'RULE',now,
      });
      if (result.status === 'PROCESSED') {
        conv.metadata.labelRepliedAt = event.occurredAt.toISOString();
        if (isOrganicNonCreatorNew) {
          conv.activeCampaign = 'B2C_LOJA';
          conv.stage = 'WAIT_INTEREST';
          conv.entrySource = conv.entrySource ?? 'dm_organic';
          conv.metadata = { ...conv.metadata, b2cOrigin: 'organic_site' };
        }
        await this.repo.upsertConversation(conv);
        if (isOrganicNonCreatorNew && result.metaMessageId) {
          await scheduleStrategic(this.repo, conv, 'INVITE', result.metaMessageId, now, 'B2C_LOJA');
        }
        if (story14DiasAwaitingLink && explicitlyRequestsStory14DiasLink(text)) {
          await this.handleStory14DiasReply(conv, event, now, 'RULE');
        }
      }
      return result;
    }

    if (inviteWindow(now) && event.signedMetaWebhook && event.metaMid && event.igAccountId===this.config.igUserId &&
        !event.isStoryMention && !event.isEcho && !event.reviewedRecovery && !conv.holdReason) {
      if (liveGiftSupport(text) || (conv.metadata.gift21Offered && confirmsPurchase(text))) {
        if (conv.metadata.gift21Offered && confirmsPurchase(text) && !liveGiftSupport(text)) {
          await this.executeSafeSend({conv,event,channel:'DM',campaignCode:LIVE21,stepName:'GIFT_PURCHASE_REPORTED',
            triggerRef:'once',text:OFFICIAL_COPIES.purchaseConfirmedReply,decisionSource:'RULE',now});
        }
        conv.metadata.stageBeforeHold=conv.stage;
        conv.holdReason='gift_receipt_review';
        conv.stage='HUMAN_PAUSED';
        await this.repo.cancelPendingFollowups(conv.igUserId,conv.holdReason);
        await this.repo.upsertConversation(conv);
        return {status:'HELD',reason:conv.holdReason};
      }
      if (giftQuestion(text) && !confirmsPurchase(text)) return this.answerLiveGift(conv,event,now);
      if (liveScheduleQuestion(text)) {
        return this.executeSafeSend({conv,event,channel:'DM',campaignCode:LIVE21,stepName:'LIVE2112_INFO',
          triggerRef:event.metaMid,text:liveExtra(now),decisionSource:'RULE',now});
      }
      const last=(await this.repo.getRecentLedger(conv.igUserId,12)).findLast(m=>
        m.direction==='OUTBOUND_BOT'||m.direction==='OUTBOUND_HUMAN');
      if (last?.direction==='OUTBOUND_BOT' && last.campaignCode===LIVE21 &&
          (!event.replyToMid || event.replyToMid===last.metaMid) && last.occurredAt<event.occurredAt) {
        const accept = /^(?:sim+|quero(?: sim)?|me (?:avisa|lembra)|lembrete|pode (?:avisar|me avisar|me lembrar))[s.!🧡]*$/iu.test(text);
        if (accept && last.stepName===LIVE21_INVITE) return {status:'IGNORED',reason:'live2112_acknowledged'};
        if (accept && last.stepName==='LIVE2112_INFO') return this.inviteLive21(conv,event,now);
      }
    }

    const garrafaHook = await this.activeGarrafaHook(conv, event, now);

    // 1. Entrada por palavra-chave BRINDE/RITUAL/NATAL/COPO no DM ou Story
    // Se a lead está em conversa ativa da promo Story 14 Dias (R$99,90 Pix) perguntando sobre pagamento ou brinde, responde dentro da promo!
    if (story14DiasActive && isStory14DiasPaymentQuestion(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'STORY_14DIAS_FAQ_PAYMENT',
        campaignCode: STORY_14DIAS_CAMPAIGN,
        triggerRef: event.metaMid || event.eventKey,
        text: story14DiasAwaitingLink ? STORY_14DIAS_PAYMENT_REPLY_AWAITING : STORY_14DIAS_PAYMENT_REPLY_SENT,
        decisionSource: 'RULE',
        now,
      });
    }
    if (story14DiasActive && isStory14DiasGiftQuestion(text)) {
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'STORY_14DIAS_FAQ_GIFT',
        campaignCode: STORY_14DIAS_CAMPAIGN,
        triggerRef: event.metaMid || event.eventKey,
        text: story14DiasAwaitingLink ? STORY_14DIAS_GIFT_REPLY_AWAITING : STORY_14DIAS_GIFT_REPLY_SENT,
        decisionSource: 'RULE',
        now,
      });
    }
    // Se a lead está respondendo ao gancho da Garrafa no funil #teamFollow com "quero esse brinde/o brinde", mantém o funil #teamFollow.
    const isBareBrindeKeyword = /^brinde[\s!?.,🧡✨]*$/iu.test(text);
    if (
      /^(?:(?:oi+|ola+|eu\s+)?(?:quero|manda|envia|passa)\s+)?(?:o\s+|meu\s+|esse\s+)?brinde[\s!?.,🧡✨]*$/iu.test(text) &&
      isBrindeTrigger(text) &&
      (isBareBrindeKeyword || isB2cCampaign || !garrafaHook)
    ) {
      const dmRes = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'BRINDE_OFFER',
        campaignCode: 'B2C_LOJA',
        triggerRef: event.metaMid || event.eventKey,
        text: renderBrindeOfferMessage(now),
        decisionSource: 'RULE',
        now,
      });
      if (dmRes.status === 'PROCESSED' && conv.stage === 'NEW') {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'LINK_SENT';
        conv.entrySource = this.inboundEntrySource(event) ?? 'dm_brinde';
        conv.holdReason = undefined;
        conv.metadata = { ...conv.metadata, b2cKit: '4' };
        await this.repo.upsertConversation(conv);
      }
      return dmRes;
    }
    const keyword = text.match(/^(ritual|natal|copo)[\s!?.,🧡✨]*$/iu)?.[1]?.toLowerCase();
    if (keyword === 'copo') return this.executeSafeSend({conv,event,channel:'DM',stepName:'FAQ_COPO',
      campaignCode:'B2C_LOJA',triggerRef:event.metaMid || event.eventKey,text:COPO_REPLY,decisionSource:'RULE',now});
    const isNatalOrCopo = keyword === 'natal' && now < NATAL_BONUS_END;
    const isRitualWord = keyword === 'ritual';
    if (
      !wantsPublicStore &&
      (!isB2cCampaign || /^(natal|copo)[\s!?.]*$/i.test(text)) &&
      (isNatalOrCopo || isRitualWord) &&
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
        conv.entrySource = this.inboundEntrySource(event) ?? conv.entrySource ?? 'dm_ritual';
        if (isNatalOrCopo && !conv.reentryCampaigns.includes(campaignCode)) {
          conv.reentryCampaigns.push(campaignCode);
        }
        await this.repo.upsertConversation(conv);
      }
      return res;
    }

    // 1b. Ação 5: Lead avisa que já concluiu/pagou a compra -> resposta calorosa oficial (obri)
    if (
      (conv.stage === 'LINK_SENT' || conv.stage === 'DOWNSELL_LINK_SENT' || conv.stage === 'OFFER_SENT' || Boolean(story14Meta?.linkSentAt)) &&
      PURCHASE_CONFIRMED_REGEX.test(text) && !PURCHASE_NOT_CONFIRMED.test(text)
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

    // Funil exclusivo Cliente Final (não-creator / uso pessoal -> pergunta quantidade e envia link direto)
    // Se a lead está aguardando confirmação da promo Story 14 Dias, não desviar dúvidas mencionando "2 caixas" para a loja de R$154,90!
    const selectedB2cKit = parseB2cKitSelection(text);
    if (wantsPublicStore && !story14DiasAwaitingLink) {
      if (selectedB2cKit) {
        return this.sendB2cKitLink(conv, event, selectedB2cKit, 'RULE', now);
      }
      return this.sendB2cStoreLink(conv, event, 'RULE', now);
    }
    if (isB2cCampaign && selectedB2cKit && !(story14DiasAwaitingLink && selectedB2cKit === '2')) {
      return this.sendB2cKitLink(conv, event, selectedB2cKit, 'RULE', now);
    }
    const plain = plainMessage(text);
    if (isB2cCampaign && MISSING_CHECKOUT_LINK.test(plain)) {
      const direct = await this.commercialLedger(conv);
      const store = direct.findLast(m=>m.direction==='OUTBOUND_BOT' && ['B2C_STORE_LINK','BRINDE_OFFER'].includes(m.stepName ?? '') &&
        this.belongsToCampaign(m,'B2C_LOJA') && m.occurredAt<event.occurredAt);
      const quoted = event.replyToMid ? direct.find(m=>m.metaMid===event.replyToMid) : undefined;
      if (conv.stage !== 'LINK_SENT' || !store || direct.at(-1)?.direction==='OUTBOUND_HUMAN' ||
          (event.replyToMid && (!quoted || !['B2C_STORE_LINK','BRINDE_OFFER','FOLLOWUP_CHECKOUT'].includes(quoted.stepName??'') ||
            !this.belongsToCampaign(quoted,'B2C_LOJA')))) return { status:'HELD',reason:'missing_link_context_unproven' };
      return this.sendB2cStoreLink(conv,event,'RULE',now,'explicit-missing-link');
    }
    if (story14DiasAwaitingLink && ASK_LINK_REGEX.test(text)) {
      return this.handleStory14DiasReply(conv, event, now, 'RULE');
    }
    if (isB2cCampaign && ASK_LINK_REGEX.test(text)) {
      return this.sendB2cStoreLink(conv, event, 'RULE', now, event.metaMid || event.eventKey);
    }
    if (SHIPPING_QUESTION.test(plain) && !ORDER_SUPPORT.test(plain) && !composite.isMultiQuestion && !composite.asksOfferOrPrice) {
      const shippingText = story14DiasAwaitingLink
        ? `${SHIPPING_FAQ}\n\nQuer que eu te envie o link da promo de 2 caixas por R$99,90 no Pix?`
        : SHIPPING_FAQ;
      const targetCampaign = story14DiasAwaitingLink
        ? STORY_14DIAS_CAMPAIGN
        : isOrganicNonCreatorNew
          ? 'B2C_LOJA'
          : conv.activeCampaign;
      const res = await this.executeSafeSend({conv,event,channel:'DM',stepName:'FAQ_SHIPPING',campaignCode:targetCampaign,
        triggerRef:event.metaMid || event.eventKey,text:shippingText,decisionSource:'RULE',now});
      if (res.status === 'PROCESSED' && isOrganicNonCreatorNew) {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'WAIT_INTEREST';
        conv.entrySource = conv.entrySource ?? 'dm_organic';
        conv.metadata = { ...conv.metadata, b2cOrigin: 'organic_site' };
        await this.repo.upsertConversation(conv);
        if (res.metaMessageId) {
          await scheduleStrategic(this.repo, conv, 'INVITE', res.metaMessageId, now, 'B2C_LOJA');
        }
      }
      return res;
    }

    if (!isB2cCampaign && MISSING_CHECKOUT_LINK.test(plain)) {
      return this.handleMissingCheckoutLink(conv, event, now);
    }

    if (event.metaMid && isSoftDeferral(text) && ['WAIT_INTEREST','OFFER_SENT','LINK_SENT','DOWNSELL_OFFERED','DOWNSELL_LINK_SENT'].includes(conv.stage)) {
      const result = await this.executeSafeSend({conv,event,channel:'DM',stepName:'DEFERRED_ACK',campaignCode:conv.activeCampaign,
        triggerRef:event.metaMid,text:DEFERRED_ACK,decisionSource:'RULE',now});
      if (result.metaMessageId || result.reason === 'duplicate_intent:SENT') {
        await scheduleStrategic(this.repo,conv,'DEFERRED_SOFT',event.metaMid,event.occurredAt);
      }
      return result;
    }

    const smaller = requestsSmallerOffer(text);
    const asksWhichOption = asksAboutSmallerOption(text);
    const garrafaContinuation = Boolean(garrafaHook && isGarrafaHookContinuation(text));
    const acceptsInvite = this.isCommercialAcceptance(text, 'INVITE') || garrafaContinuation;
    const acceptsOffer = this.isCommercialAcceptance(text, 'OFFER');
    const acceptsDownsell = this.isCommercialAcceptance(text, 'DOWNSELL');
    if (isB2cCampaign && acceptsInvite && garrafaHook) {
      return this.sendB2cStoreLink(
        conv,
        event,
        'RULE',
        now,
        undefined,
        `garrafa:${garrafaHook.metaMid || event.metaMid || event.eventKey}`,
      );
    }
    if (isB2cCampaign && conv.stage === 'WAIT_INTEREST' && (acceptsInvite || acceptsOffer)) {
      return this.sendB2cStoreLink(
        conv,
        event,
        'RULE',
        now,
        event.metaMid || event.eventKey,
      );
    }
    if (!isB2cCampaign && garrafaHook && !['RITUAL28', 'NATAL2026'].includes(conv.activeCampaign)) {
      conv.activeCampaign = 'RITUAL28';
    }
    const stage = !isB2cCampaign && (acceptsInvite || acceptsOffer || acceptsDownsell || smaller || asksWhichOption)
      ? await this.commercialStage(conv, event, now)
      : conv.stage;

    if (!isB2cCampaign && stage === 'WAIT_INTEREST' && acceptsInvite) {
      const result = await this.sendValidatedOffer(conv, event, isNatalCampaign, 'RULE', now, stage);
      if (result.reason !== 'commercial_context_unproven') return result;
    }

    if (!isB2cCampaign && (stage === 'OFFER_SENT' || stage === 'LINK_SENT')) {
      const latestOwn = (await this.commercialHistory(conv, event, now))?.latest;
      const askedForSmaller = Boolean(
        latestOwn &&
        offersSmallerOption(latestOwn.bodyText) &&
        (acceptsOffer || acceptsDownsell || smaller || asksWhichOption ||
          /^(?:(?:sim[\s,.!]+)?(?:eu )?(?:quero|gostaria|tenho interesse|pode|me (?:conta|fala|explica|passa|manda|mostra)|qual (?:e|seria)|como funciona))/.test(plain)) &&
        !/\b(?:4|quatro) caixas\b/.test(plain),
      );
      if (askedForSmaller) {
        const result = await this.sendValidatedDownsell(conv, event, 'RULE', now, stage, true);
        if (result.reason !== 'commercial_context_unproven') return result;
      }
    }

    if (!isB2cCampaign && (stage === 'OFFER_SENT' || stage === 'LINK_SENT') && acceptsOffer) {
      if (stage === 'LINK_SENT') return { status: 'IGNORED', reason: 'link_already_sent' };
      const result = await this.sendValidatedLink(conv, event, isNatalCampaign ? 'NATAL229' : 'STANDARD229', 'LINK', 'RULE', now, stage);
      if (result.reason !== 'commercial_context_unproven') return result;
      if (await this.hasOfferReminderContext(conv,event,now)) {
        const offer = await this.validateCommercialOffer(isNatalCampaign ? 'NATAL229' : 'STANDARD229',now);
        if (!offer.ok) return {status:'HELD',reason:offer.reason};
        return this.executeSafeSend({conv,event,channel:'DM',stepName:'OFFER_LINK_PROMPT',campaignCode:conv.activeCampaign,
          triggerRef:event.metaMid || event.eventKey,text:OFFICIAL_COPIES.offerLinkPrompt,decisionSource:'RULE',now});
      }
    }

    if (!isB2cCampaign && stage === 'DOWNSELL_OFFERED' && (acceptsDownsell || EXPLICIT_DOWNSIZE_REQUEST.test(plain))) {
      const result = await this.sendValidatedLink(conv, event, 'DOWNSELL119', 'DOWNSELL_LINK', 'RULE', now, stage);
      if (result.reason !== 'commercial_context_unproven') return result;
      if (await this.hasCommercialContext(conv, event, 'DOWNSELL', false)) {
        const confirmation = await this.executeSafeSend({
          conv, event, channel: 'DM', stepName: 'DOWNSELL_LINK_INVITE', campaignCode: conv.activeCampaign,
          triggerRef: this.commercialRef(conv), text: 'Quer que eu te envie o link da opção de 2 caixas? 🧡',
          decisionSource: 'RULE', now,
        });
        if (confirmation.status === 'PROCESSED') {
          conv.stage = 'DOWNSELL_OFFERED';
          await this.repo.upsertConversation(conv);
        }
        return confirmation;
      }
    }

    // Um reconhecimento curto ou emoji/pontuação solta fora de pergunta comercial comprovada permanece em silêncio.
    if (SILENT_ACK_REGEX.test(text) || (ONLY_EMOJI_OR_PUNCT.test(text) && !text.includes('?'))) {
      return { status: 'IGNORED', reason: 'silent_acknowledgment' };
    }

    if (isExplicitOneBoxRequest(text)) {
      return this.sendB2cKitLink(conv, event, '1', 'RULE', now);
    }

    // 6. Objeção de preço explícita após oferta -> DOWNSELL 2 caixas validado
    if (
      !isB2cCampaign &&
      (stage === 'OFFER_SENT' || stage === 'LINK_SENT') &&
      (smaller || asksWhichOption)
    ) {
      const result = await this.sendValidatedDownsell(conv, event, 'RULE', now, stage);
      if (!event.p0RecoveryMid || result.reason !== 'commercial_context_unproven') return result;
    }

    // 7. Saudação isolada (em NEW ou retorno após >2h sem alterar etapa comercial)
    if (SIMPLE_GREETING_REGEX.test(text)) {
      if (story14DiasAwaitingLink) {
        return this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'STORY_14DIAS_GREETING',
          campaignCode: STORY_14DIAS_CAMPAIGN,
          triggerRef: event.metaMid || event.eventKey,
          text: STORY_14DIAS_GREETING_AWAITING,
          decisionSource: 'RULE',
          now,
        });
      }
      if (garrafaHook) {
        const contextualGreeting = isB2cCampaign
          ? 'Oii! Tudo bem? 🧡 Acabei de te chamar sobre o nosso novo brinde oficial (Garrafa Follow 600 ml + adesivos). Quer saber como ganhar a sua?'
          : 'Oii! Tudo bem? 🧡 Acabei de te chamar sobre o nosso novo brinde oficial (Garrafa Follow 600 ml + adesivos) no #teamFollow. Quer saber como ganhar a sua?';
        return this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'GARRAFA_FOLLOWUP_HOOK',
          campaignCode: conv.activeCampaign,
          triggerRef: event.metaMid || event.eventKey,
          text: contextualGreeting,
          decisionSource: 'RULE',
          now,
        });
      }
      if (conv.stage === 'NEW') {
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
      if (
        !conv.lastOutboundAt ||
        now.getTime() - conv.lastOutboundAt.getTime() >= 2 * 60 * 60_000
      ) {
        return this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'GREETING_RETURN',
          campaignCode: conv.activeCampaign,
          triggerRef: event.metaMid || event.eventKey,
          text: 'Oii! Tudo ótimo por aqui 🧡 Como posso te ajudar hoje?',
          decisionSource: 'RULE',
          now,
        });
      }
    }

    // 8. Respostas salvas determinísticas de alta precisão (custo IA = R$ 0)
    // 8a. Pergunta composta de pré-venda (#teamFollow): nunca sequestrar por FAQ isolada — responde TODAS as dúvidas + oferta validada!
    if (
      !isB2cCampaign &&
      !story14DiasAwaitingLink &&
      !conv.isExistingCreator &&
      composite.isMultiQuestion &&
      composite.asksOfferOrPrice &&
      !composite.asksTwoBoxes &&
      ['NEW', 'INVITED', 'WAIT_INTEREST', 'OFFER_SENT'].includes(conv.stage)
    ) {
      const offerCode = isNatalCampaign && now < NATAL_BONUS_END ? 'NATAL229' : 'STANDARD229';
      const check = await this.validateCommercialOffer(offerCode, now);
      if (check.ok) {
        const offer = check.offer;
        const priceStr = offer.priceBrl.toFixed(2).replace('.', ',');
        const listStr = offer.listPriceBrl.toFixed(2).replace('.', ',');
        const savingsInt = Math.floor(Math.max(0, offer.listPriceBrl - offer.priceBrl));
        const pixStr = (offer.priceBrl * 0.97).toFixed(2).replace('.', ',');
        const halfStr = (offer.priceBrl / 2).toFixed(2).replace('.', ',');
        const boxesLine = composite.asksContentsOrProduct
          ? `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês de 17 g no sabor Morango com Lichia, com colágeno hidrolisado, eletrólitos balanceados, vitamina C e biotina, zero açúcar, sem lactose e sem glúten)`
          : `• ${offer.boxes} caixas de HydroGlow (${offer.sachets} sachês)`;
        const blocks: string[] = [
          'Claro! Te passo todos os detalhes certinho 🧡',
          `No seu primeiro Ritual do #teamFollow (${offer.boxes} caixas para 28 dias), de R$${listStr} sai por R$${priceStr} na condição de criadora (são R$${savingsInt} de desconto):\n${boxesLine}${offer.includesGlass ? '\n• Garrafa Follow 600 ml + Adesivos de brinde' : ''}${offer.freeShipping ? '\n• Frete grátis + garantia de 30 dias' : ''}\n• Acesso completo ao #teamFollow: cupom de 10%, portal, roteiro e grupo`,
        ];
        if (composite.asksPayment) {
          blocks.push(`Pagamento: até 2x sem juros no cartão (2x de R$${halfStr}) ou 3% de desconto no Pix (R$${pixStr}). É compra única, sem mensalidade.`);
        }
        if (composite.asksRefill) {
          blocks.push('Reposição após 28 dias: passados 28 dias do recebimento, participando de pelo menos 2 conteúdos distintos em collab no mês e divulgando ativamente seu cupom e link, você recebe reposição gratuita na mesma quantidade de caixas com que entrou.');
        }
        if (composite.asksCommission) {
          blocks.push('Comissão: você começa com 10% de comissão e 10% de desconto no seu cupom, e esse percentual aumenta conforme você se mantém no programa.');
        }
        if (composite.asksShipping) {
          blocks.push('Envio: frete grátis nas 4 caixas; pedidos aprovados até 11h (horário de Brasília) são despachados no mesmo dia útil e o checkout calcula o prazo pelo seu CEP.');
        }
        blocks.push('Quer que eu te envie o link pra garantir? ✨');
        const stepName = conv.stage === 'OFFER_SENT' ? 'OFFER_MULTI_FAQ' : 'OFFER';
        const res = await this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName,
          campaignCode: conv.activeCampaign,
          offerVersion: offer.version,
          triggerRef: stepName === 'OFFER' ? this.commercialRef(conv) : (event.metaMid || event.eventKey),
          text: blocks.join('\n\n'),
          decisionSource: 'RULE',
          now,
        });
        if (res.status === 'PROCESSED') {
          conv.stage = 'OFFER_SENT';
          await this.repo.upsertConversation(conv);
        }
        return res;
      }
    }

    if (PRODUCT_COMPARE_REGEX.test(text) && !composite.asksOfferOrPrice && !composite.asksRefill && !composite.asksPayment && !composite.asksCommission) {
      const targetCampaign = isOrganicNonCreatorNew ? 'B2C_LOJA' : conv.activeCampaign;
      const res = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_PRODUCT',
        campaignCode: targetCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: OFFICIAL_COPIES.productExplain,
        decisionSource: 'RULE',
        now,
      });
      if (res.status === 'PROCESSED' && isOrganicNonCreatorNew) {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'WAIT_INTEREST';
        conv.entrySource = conv.entrySource ?? 'dm_organic';
        conv.metadata = { ...conv.metadata, b2cOrigin: 'organic_site' };
        await this.repo.upsertConversation(conv);
        if (res.metaMessageId) {
          await scheduleStrategic(this.repo, conv, 'INVITE', res.metaMessageId, now, 'B2C_LOJA');
        }
      }
      return res;
    }
    if (
      PRODUCT_EXPLORE_REGEX.test(text) &&
      !composite.asksOfferOrPrice &&
      !composite.asksRefill &&
      !composite.asksPayment &&
      !composite.asksCommission &&
      !CREATOR_ENTRY_REGEX.test(text) &&
      !CREATOR_SOFT_INTEREST_REGEX.test(text) &&
      !/\b(?:condi[çc][ãa]o|proposta|parceria|recebidos?|permuta)\b/i.test(text)
    ) {
      const exploreText = story14DiasAwaitingLink
        ? `${OFFICIAL_COPIES.productExplore}\n\nQuer que eu te mande o link da promo de 2 caixas por R$99,90 no Pix?`
        : ['OFFER_SENT', 'DOWNSELL_OFFERED'].includes(conv.stage)
          ? `${OFFICIAL_COPIES.productExplore}\n\nFicou alguma dúvida sobre ele ou já posso te enviar o link pra garantir?`
          : OFFICIAL_COPIES.productExplore;
      const targetCampaign = story14DiasAwaitingLink
        ? STORY_14DIAS_CAMPAIGN
        : isOrganicNonCreatorNew
          ? 'B2C_LOJA'
          : conv.activeCampaign;
      const res = await this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_EXPLORE',
        campaignCode: targetCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: exploreText,
        decisionSource: 'RULE',
        now,
      });
      if (res.status === 'PROCESSED' && isOrganicNonCreatorNew) {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'WAIT_INTEREST';
        conv.entrySource = conv.entrySource ?? 'dm_organic';
        conv.metadata = { ...conv.metadata, b2cOrigin: 'organic_site' };
        await this.repo.upsertConversation(conv);
        if (res.metaMessageId) {
          await scheduleStrategic(this.repo, conv, 'INVITE', res.metaMessageId, now, 'B2C_LOJA');
        }
      }
      return res;
    }
    const asksTwoBoxesPartnership =
      !isB2cCampaign &&
      (conv.stage === 'DOWNSELL_OFFERED' || conv.stage === 'DOWNSELL_LINK_SENT' || /\b(?:2|duas)\s*caixas?\b/i.test(text)) &&
      (/\b(?:parceir[ao]\s*oficial|tamb[eé]m\s+(?:entr[ao]|entr[ao]u|tem|ganha|recebe|participa|faz\s+parte)|entr[ao]u?\s+(?:como\s+parceir|no\s+#?team)|mesmo\s+acesso|d[aá]\s+acesso|diferen[çc]a\s+(?:entre|das?|de)|muda\s+o\s+qu[eê]|o\s+que\s+muda)\b/i.test(text) ||
        (/\b(?:2|duas)\s*caixas?\b/i.test(text) && /\b(?:parceir[ao]|oficial|team\s*follow|portal|cupom|comiss[aã]o|reposi[çc][aã]o)\b/i.test(text))) &&
      !/\b(?:como funciona(?:m)? (?:a reposi[çc][aã]o|os conte[uú]dos?)|quantos (?:v[ií]deos?|conte[uú]dos?|reels?))\b/i.test(text);
    if (asksTwoBoxesPartnership) {
      const twoBoxesReply = [
        'Sim! Tanto entrando com 2 caixas quanto com 4 caixas você tem o mesmo acesso normal à parceria oficial do #teamFollow (portal, cupom de 10%, link próprio, comissão, roteiro e grupo) 🧡',
        '',
        'O que muda é que no Ritual de 4 caixas vão a Garrafa Follow + Adesivos de brinde, e na primeira reposição gratuita (segundo envio) você recebe a mesma quantidade de caixas com que decidiu entrar de início (2 ou 4 caixas).',
        ...(conv.stage === 'DOWNSELL_OFFERED' ? ['', 'Quer que eu te mande o link das 2 caixas pra garantir?'] : []),
      ].join('\n');
      return this.executeSafeSend({
        conv,
        event,
        channel: 'DM',
        stepName: 'FAQ_DOWNSELL_PARTNERSHIP',
        campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: twoBoxesReply,
        decisionSource: 'RULE',
        now,
      });
    }

    if (!isB2cCampaign && !composite.isMultiQuestion && !composite.asksOfferOrPrice && COMMISSION_QUESTION_REGEX.test(text)) {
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

    if (!isB2cCampaign && !composite.isMultiQuestion && !composite.asksOfferOrPrice && /\b(?:como funciona(?:m)? (?:a reposicao|os conteudos?)|(?:qual|quais) (?:e|sao) (?:as |os )?(?:regras|criterios) (?:de|da|dos?) (?:reposicao|conteudos?|postagen?s?|videos?)|o que precisa postar|quantos (?:videos?|conteudos?|reels?) (?:precisa|tenho que|sao))\b/.test(plain)) {
      return this.executeSafeSend({
        conv,event,channel:'DM',stepName:'FAQ_CREATOR_REFILL',campaignCode:conv.activeCampaign,
        triggerRef:event.metaMid || event.eventKey,text:OFFICIAL_COPIES.objectionActions,decisionSource:'RULE',now,
      });
    }

    if (!composite.isMultiQuestion && !composite.asksOfferOrPrice && /\b(?:parcelamento|parcelar|quantas vezes no cartao|sem juros)\b/.test(plain)) {
      return this.executeSafeSend({
        conv,event,channel:'DM',stepName:'FAQ_PAYMENT_TERMS',campaignCode:conv.activeCampaign,
        triggerRef:event.metaMid || event.eventKey,
        text:RITUAL_PAYMENT_FAQ,
        decisionSource:'RULE',now,
      });
    }
    if (!isB2cCampaign && !composite.isMultiQuestion && !composite.asksOfferOrPrice && conv.stage !== 'NEW' && CREATOR_ENTRY_REGEX.test(text)) {
      return this.executeSafeSend({
        conv, event, channel: 'DM', stepName: 'FAQ_TEAMFOLLOW_ENTRY', campaignCode: conv.activeCampaign,
        triggerRef: event.metaMid || event.eventKey,
        text: 'Pra entrar no #teamFollow, o primeiro passo é adquirir o Ritual e conhecer o HydroGlow 🧡 Depois, você recebe as orientações para criar conteúdo e divulgar seu cupom e link, com comissão nas vendas indicadas.',
        decisionSource: 'RULE', now,
      });
    }
    if (!isB2cCampaign && FILTER_OBJECTION_REGEX.test(text)) {
      if (garrafaHook) {
        const garrafaCycleRef = `garrafa:${garrafaHook.metaMid || event.metaMid || event.eventKey}`;
        const res = await this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'OBJECTION_FILTER_GARRAFA',
          campaignCode: conv.activeCampaign,
          triggerRef: event.metaMid || event.eventKey,
          text: GARRAFA_HOOK_FILTER_REPLY,
          decisionSource: 'RULE',
          now,
        });
        if (res.status === 'PROCESSED') {
          conv.stage = 'WAIT_INTEREST';
          conv.metadata.reelCycleCampaign = conv.activeCampaign;
          conv.metadata.reelCycleRef = garrafaCycleRef;
          conv.metadata.reelCycleStartedAt = garrafaHook.occurredAt.toISOString();
          await this.repo.upsertConversation(conv);
        }
        return res;
      }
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

    // 9. Cérebro de IA (Gemini / Fallback): interpreta linguagem livre e avança etapas sob barreira validada
    const resolvedStage = !isB2cCampaign ? await this.commercialStage(conv, event, now) : conv.stage;
    const recent = await this.repo.getRecentLedger(conv.igUserId, 12);
    const radar = await checkCreatorRadar(this.repo, this.meta, conv, new Date(), { recheck: true });
    if (radar || conv.isExistingCreator) return { status: 'HELD', reason: radar || 'existing_creator_manual_only',
      retryable: radar === 'creator_radar_unavailable' };
    const aiDecision = await this.ai.decide({
      conversation: resolvedStage !== conv.stage ? { ...conv, stage: resolvedStage } : conv,
      recentMessages: recent,
      incomingText: text,
    });

    // Falha técnica transitória da IA (503/429/timeout/JSON) -> retry via BullMQ sem virar HUMAN_PAUSED zumbi!
    if (aiDecision.transientError) {
      conv.metadata = {
        ...conv.metadata,
        lastAiErrorAt: now.toISOString(),
        aiErrorCount: (typeof conv.metadata.aiErrorCount === 'number' ? conv.metadata.aiErrorCount : 0) + 1,
      };
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: 'ai_error_retryable', retryable: true };
    }

    if (aiDecision.action === 'NO_REPLY') {
      return { status: 'IGNORED', reason: 'ai_no_reply' };
    }

    if (aiDecision.action === 'PURCHASE_CONFIRMED') {
      if (!PURCHASE_CONFIRMED_REGEX.test(text) || PURCHASE_NOT_CONFIRMED.test(text)) {
        return { status: 'IGNORED', reason: 'purchase_message_unproven' };
      }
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
      const tagLower = aiDecision.intentTag.toLowerCase();
      if (['vazio', 'empty', 'sem_resposta'].includes(tagLower)) {
        return { status: 'IGNORED', reason: `ai_non_actionable_handoff:${tagLower}` };
      }
      // Objeção de orçamento/valor na etapa de oferta/link não deve travar em HUMAN_PAUSED: oferece downsell validado!
      if (
        !isB2cCampaign &&
        ['OFFER_SENT', 'LINK_SENT'].includes(resolvedStage) &&
        /(?:budget|financ|preco|preço|valor|orcamento|orçamento)/i.test(aiDecision.intentTag)
      ) {
        const dsRes = await this.sendValidatedDownsell(conv, event, 'AI_OBJECTION', now, resolvedStage, true);
        if (dsRes.status === 'PROCESSED') return dsRes;
      }
      if (SENSITIVE_AI_HANDOFF_REGEX.test(aiDecision.intentTag) || ORDER_SUPPORT.test(plain)) {
        if (conv.stage !== 'HUMAN_PAUSED') conv.metadata.stageBeforeHold = conv.stage;
        conv.metadata.heldAt = now.toISOString();
        conv.stage = 'HUMAN_PAUSED';
        conv.holdReason = 'ai_handoff:sensitive_review';
        await this.repo.upsertConversation(conv);
        return { status: 'HELD', reason: conv.holdReason };
      }
      aiDecision.action = 'REPLY_ONLY';
      aiDecision.replyText ??= tagLower === 'prazo_entrega' && SHIPPING_QUESTION.test(plain) ? SHIPPING_FAQ
        : tagLower === 'objection_price_downsell_refused' ? 'Entendo, sem problema! Se fizer sentido em outro momento, é só me chamar por aqui 🧡'
        : story14DiasAwaitingLink ? 'Quero te ajudar certinho com a promo de 2 caixas por R$99,90 no Pix 🧡 Qual dúvida ficou ou já posso te mandar o link?'
        : 'Quero te explicar certinho 🧡 É sobre como funciona o Ritual ou sobre a compra na loja?';
    }

    if (story14DiasAwaitingLink && ['SEND_LINK', 'SEND_OFFER', 'SEND_B2C_STORE'].includes(aiDecision.action)) {
      return this.handleStory14DiasReply(conv, event, now, 'AI_ROUTING');
    }

    if (isB2cCampaign && aiDecision.action !== 'REPLY_ONLY' && aiDecision.action !== 'SEND_B2C_STORE') {
      return { status: 'HELD', reason: 'b2c_creator_action_blocked' };
    }

    if (
      aiDecision.action === 'SEND_INVITE' &&
      conv.stage === 'NEW' &&
      !isB2cCampaign &&
      !wantsPublicStore &&
      !B2C_PERSONAL_INTENT_REGEX.test(text)
    ) {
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

    let commercialDecision: ProcessOutcome | undefined;
    if (aiDecision.action === 'SEND_OFFER') {
      commercialDecision = await this.sendValidatedOffer(conv, event, isNatalCampaign, 'AI_OBJECTION', now, resolvedStage, true);
    } else if (aiDecision.action === 'SEND_LINK') {
      if (resolvedStage === 'LINK_SENT') return { status: 'IGNORED', reason: 'link_already_sent' };
      commercialDecision = await this.sendValidatedLink(
        conv,
        event,
        isNatalCampaign ? 'NATAL229' : 'STANDARD229',
        'LINK',
        'AI_OBJECTION',
        now,
        resolvedStage,
        true,
      );
    } else if (aiDecision.action === 'SEND_DOWNSELL') {
      commercialDecision = await this.sendValidatedDownsell(conv, event, 'AI_OBJECTION', now, resolvedStage, true);
    } else if (aiDecision.action === 'SEND_DOWNSELL_LINK') {
      if (resolvedStage === 'DOWNSELL_LINK_SENT') return { status: 'IGNORED', reason: 'link_already_sent' };
      const dsRes = await this.sendValidatedLink(
        conv,
        event,
        'DOWNSELL119',
        'DOWNSELL_LINK',
        'AI_OBJECTION',
        now,
        resolvedStage,
        true,
      );
      if (dsRes.reason !== 'commercial_context_unproven') return dsRes;
      if (
        resolvedStage === 'DOWNSELL_OFFERED' &&
        !DEFERRED_OR_COMPETING_REQUEST.test(plain) &&
        (!text.includes('?') || ASK_LINK_REGEX.test(text)) &&
        (await this.hasCommercialContext(conv, event, 'DOWNSELL', true))
      ) {
        const confirmation = await this.executeSafeSend({
          conv,
          event,
          channel: 'DM',
          stepName: 'DOWNSELL_LINK_INVITE',
          campaignCode: conv.activeCampaign,
          triggerRef: this.commercialRef(conv),
          text: 'Quer que eu te envie o link da opção de 2 caixas? 🧡',
          decisionSource: 'AI_OBJECTION',
          now,
        });
        if (confirmation.status === 'PROCESSED') {
          conv.stage = 'DOWNSELL_OFFERED';
          await this.repo.upsertConversation(conv);
        }
        return confirmation;
      }
      commercialDecision = dsRes;
    }
    if (commercialDecision) {
      if (!event.p0RecoveryMid || commercialDecision.reason !== 'commercial_context_unproven') return commercialDecision;
      // A reviewed inbound can receive help even when its commercial next step is unproven.
      aiDecision.action = 'REPLY_ONLY';
      aiDecision.replyText = 'Você quer saber mais sobre o HydroGlow ou sobre a parceria? 🧡';
    }

    if (aiDecision.action === 'SEND_B2C_STORE') {
      if (
        !conv.isExistingCreator &&
        (isB2cCampaign || ['NEW', 'WAIT_INTEREST', 'OFFER_SENT', 'DOWNSELL_OFFERED'].includes(conv.stage))
      ) {
        return selectedB2cKit
          ? this.sendB2cKitLink(conv, event, selectedB2cKit, 'AI_ROUTING', now)
          : this.sendB2cStoreLink(conv, event, 'AI_ROUTING', now);
      }
      return { status: 'IGNORED', reason: 'store_intent_unproven' };
    }

    // REPLY_ONLY com resposta contextual gerada pela IA (filtro cirúrgico: nunca vaza link nem preço antes da oferta)
    const preOfferStage = ['NEW', 'WAIT_INTEREST'].includes(resolvedStage);
    const replyAllowed = Boolean(
      aiDecision.replyText &&
      ['SEND_INVITE', 'REPLY_ONLY'].includes(aiDecision.action) &&
      (isB2cCampaign ||
        (!UNAUTHORIZED_REPLY_SALES_TEXT.test(aiDecision.replyText) &&
          (!preOfferStage || !CREATOR_SALES_TEXT.test(aiDecision.replyText)))),
    );
    if (aiDecision.replyText && ['SEND_INVITE', 'REPLY_ONLY'].includes(aiDecision.action)) {
      const candidate = aiDecision.replyText.replace(GENERIC_DOUBT_PROMPT,'').trim();
      if (candidate !== aiDecision.replyText && onlyGreeting(candidate)) {
        return {status:'IGNORED',reason:'generic_doubt_prompt_removed'};
      }
      if (!validateOutboundSafety(candidate)) {
        return {status:'HELD',reason:'blocked_unsafe_ai_output'};
      }
      if (looksLikeLabelOutput(candidate)) {
        const verified = replyAllowed && officialLabelTopicForDraft(candidate);
        if (!verified) return {status:'HELD',reason:'unverified_product_reply'};
        const result = await this.executeSafeSend({
          conv,event,channel:'DM',stepName:'FAQ_LABEL_'+verified.toUpperCase(),campaignCode:conv.activeCampaign,
          triggerRef:event.metaMid || event.eventKey,text:LABEL_REPLIES[verified],decisionSource:'RULE',now,
        });
        if (result.status === 'PROCESSED') {
          conv.metadata.labelRepliedAt = event.occurredAt.toISOString();
          await this.repo.upsertConversation(conv);
        }
        return result;
      }
      if (/\b(?:indiquei|recomendei)\b/.test(plain) && /^obrigad[ao] pela indicacao[.!]?$/.test(plainMessage(candidate))) {
        return this.executeSafeSend({
          conv,event,channel:'DM',stepName:'FAQ_REFERRAL_ACK',campaignCode:conv.activeCampaign,
          triggerRef:event.metaMid || event.eventKey,text:'Obrigada pela indicação!',decisionSource:'RULE',now,
        });
      }
      if (replyAllowed && !isB2cCampaign && (conv.stage === 'NEW' || conv.stage === 'INVITED') &&
          isCreatorInviteQuestion(candidate)) {
        const result = await this.executeSafeSend({
          conv,event,channel:'DM',stepName:'INVITE',campaignCode:conv.activeCampaign,
          triggerRef:event.metaMid || event.eventKey,text:OFFICIAL_COPIES.inviteStandard,decisionSource:'AI_ROUTING',now,
        });
        if (result.status === 'PROCESSED') {
          conv.stage = 'WAIT_INTEREST';
          await this.repo.upsertConversation(conv);
        }
        return result;
      }
      let candidateWithoutOfficialPct = candidate.replace(/\b(?:10|3)\s*%/g, '');
      if (story14DiasActive) {
        candidateWithoutOfficialPct = candidateWithoutOfficialPct.replace(
          /r\$\s*(?:99(?:[,.]90)?|102[,.]99|160(?:[,.]00)?)\b/gi,
          '',
        );
      }
      if (!replyAllowed || !candidate || onlyGreeting(candidate) ||
          /https?:\/\/|www\.|\b[\w.-]+\.(?:com|br|net)(?:\b|\/)|r\$|\b\d+(?:[,.]\d+)?\s*(?:%|reais)\b/i.test(candidateWithoutOfficialPct) ||
          /\b(?:pedido|pagamento|envio|estorno) (?:ja )?(?:confirmado|aprovado|realizado|despachado|enviado|entregue)\b/.test(plainMessage(candidate))) {
        return {status:'HELD',reason:'unverified_free_reply'};
      }
      const promoteOrganicAiToB2c =
        isOrganicNonCreatorNew &&
        !isB2cCampaign &&
        !/creator|parceria|teamfollow|ritual|reclam|suporte|pedido|atras|cancel|estorn|opt_out|refused|saude|gestant|medic|human_paused|duvida_geral/i.test(
          aiDecision.intentTag ?? '',
        ) &&
        !/#teamfollow|parceria|criadora|ritual ou sobre a compra na loja|sem problema/i.test(candidate) &&
        /\b(?:hydro\s*glow|produto|colageno|eletrolito|sabor|morango|lichia|sache|caixa|kit|site|loja|comprar|preco|valor|frete|entrega|prazo|pix|cartao|parcela|pele|cabelo|unha|hidratacao|tomar|beber)\b/i.test(
          `${plain} ${plainMessage(candidate)}`,
        );
      const aiCampaign = promoteOrganicAiToB2c ? 'B2C_LOJA' : conv.activeCampaign;
      const res = await this.executeSafeSend({conv,event,channel:'DM',stepName:'AI_REPLY',campaignCode:aiCampaign,
        triggerRef:event.metaMid || event.eventKey,text:candidate,decisionSource:'AI_ROUTING',now});
      if (res.status === 'PROCESSED' && promoteOrganicAiToB2c) {
        conv.activeCampaign = 'B2C_LOJA';
        conv.stage = 'WAIT_INTEREST';
        conv.entrySource = conv.entrySource ?? 'dm_organic';
        conv.metadata = { ...conv.metadata, b2cOrigin: 'organic_site' };
        await this.repo.upsertConversation(conv);
        if (res.metaMessageId) {
          await scheduleStrategic(this.repo, conv, 'INVITE', res.metaMessageId, now, 'B2C_LOJA');
        }
      }
      return res;
    }

    return { status: 'IGNORED', reason: 'no_action_needed' };
  }

  private isLabelFollowup(conv: ConversationRecord,event: NormalizedEvent): boolean {
    const prior = typeof conv.metadata.labelRepliedAt === 'string' ? Date.parse(conv.metadata.labelRepliedAt) : NaN;
    return event.occurredAt.getTime() >= prior && event.occurredAt.getTime() - prior <= 30 * 60_000;
  }

  private async holdLabelReview(conv: ConversationRecord,now: Date): Promise<ProcessOutcome> {
    if (conv.stage !== 'HUMAN_PAUSED') conv.metadata.stageBeforeHold = conv.stage;
    conv.metadata.heldAt = now.toISOString();
    conv.stage = 'HUMAN_PAUSED';
    conv.holdReason = 'health_sensitive';
    await this.repo.cancelPendingFollowups(conv.igUserId,'health_sensitive');
    await this.repo.upsertConversation(conv);
    return {status:'HELD',reason:'health_sensitive'};
  }

  private async handleReelShare(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
    reviewedHistory?: NativeDirectMessage[],
  ): Promise<ProcessOutcome> {
    if (conv.isExistingCreator || conv.isBuyer || conv.holdReason || ['BOUGHT', 'HUMAN_PAUSED'].includes(conv.stage) ||
        conv.activeCampaign === 'B2C_LOJA' || blocksReelInvite(event.textBody)) {
      return { status: 'HELD', reason: 'reel_conversation_protected' };
    }
    if (!event.metaMid) {
      return { status: 'IGNORED', reason: 'reel_reference_unproven' };
    }
    const previousPromptAt = typeof conv.metadata.reelPromptAt === 'string' ? new Date(conv.metadata.reelPromptAt) : undefined;
    if (conv.metadata.reelPromptMid === event.metaMid ||
        (previousPromptAt && event.occurredAt.getTime() - previousPromptAt.getTime() < REEL_SHARE_COALESCE_MS)) {
      return { status: 'IGNORED', reason: 'reel_already_waiting_reply' };
    }
    if (typeof conv.metadata.reelPromptKey === 'string') {
      const receipt = await this.repo.getSendReceipt(conv.metadata.reelPromptKey);
      if (receipt?.status === 'RESERVED' || receipt?.status === 'UNCERTAIN' ||
          (receipt?.status === 'SENT' && !receipt.metaMessageId)) {
        return { status: 'HELD', reason: 'reel_previous_send_unconfirmed' };
      }
    }
    let shares = event.instagramShares;
    let proof = shares?.length ? await this.meta.verifyRitualReel?.(shares) : undefined;
    if (!shares?.length || proof === 'media_not_owned_or_not_reel') {
      const native = await this.meta.fetchDirectShareReferences?.(event.metaMid,event.igUserId);
      if (native?.length) {
        shares = native;
        proof = await this.meta.verifyRitualReel?.(native);
      }
    }
    if (!shares?.length) return { status: 'IGNORED', reason: 'reel_reference_unproven' };
    if (proof !== 'verified' && proof !== 'verified_store') {
      return { status: 'IGNORED', reason: `reel_${proof ?? 'media_source_unavailable'}` };
    }

    const messages = reviewedHistory ?? (this.meta.fetchDirectHistory
      ? await this.meta.fetchDirectHistory(conv.igUserId)
      : (await this.meta.fetchRecentMessagesOnce?.(conv.igUserId, 6))?.slice().reverse() ?? []);
    if (!messages) return { status: 'HELD', reason: 'reel_history_unavailable', retryable: true };
    const reelTime = event.occurredAt.getTime();
    const anchor = messages.findIndex((m) => m.id === event.metaMid);
    const newer = messages.filter((m, i) => m.id !== event.metaMid &&
      (m.createdAt.getTime() > reelTime || (anchor >= 0 && i < anchor)));
    const latestInbound = newer.find((m) => m.fromId === event.igUserId);
    // A leitura nativa arredonda a segundos. Só aceite essa diferença quando o MID já foi conferido.
    const timestampMargin = event.reviewedRecovery && anchor >= 0 ? 999 : 0;
    if ((conv.lastOutboundAt && conv.lastOutboundAt > event.occurredAt) ||
        (conv.lastInboundAt && conv.lastInboundAt.getTime() > reelTime + timestampMargin &&
          (!latestInbound || latestInbound.createdAt.getTime() + 999 < conv.lastInboundAt.getTime())) ||
        newer.some((m) => m.fromId !== event.igUserId || m.isStoryMention ||
          m.createdAt.getTime() - reelTime >= REEL_BURST_MS || blocksReelInvite(m.text))) {
      return { status: 'IGNORED', reason: 'reel_history_newer' };
    }
    if (messages.some((m) => m.fromId === event.igUserId && m.createdAt.getTime() >= reelTime - REEL_RECENT_PURCHASE_MS &&
        (confirmsPurchase(m.text) || m.isStoryMention))) {
      return { status: 'HELD', reason: 'reel_conversation_protected' };
    }
    const latestOwn = messages.find((m) => m.fromId === this.config.igUserId);
    if (latestOwn && now.getTime() - latestOwn.createdAt.getTime() < HUMAN_PAUSE_MINUTES * 60_000 &&
        !await this.isKnownBotMid(conv.igUserId, latestOwn.id)) {
      return { status: 'HELD', reason: 'reel_recent_human_reply_unresolved' };
    }
    if (conv.stage === 'NEW' && !conv.metadata.coldHydrated && messages.length) {
      await this.hydrateFromRecentMetaOnce(conv, messages.filter((m) => m.text).reverse());
      if (conv.isExistingCreator) {
        await this.repo.cancelPendingFollowups(conv.igUserId, 'existing_creator');
        return { status: 'HELD', reason: 'existing_creator_manual_only' };
      }
    }

    if (proof === 'verified_store') {
      return conv.stage === 'NEW' ? this.sendB2cStoreLink(conv, event, 'RULE', now)
        : { status: 'IGNORED', reason: 'store_reel_existing_funnel' };
    }

    const campaign = conv.activeCampaign === 'NATAL2026' ? 'NATAL2026' : 'RITUAL28';
    const recent = (await this.commercialLedger(conv)).filter((m) =>
      this.belongsToCampaign(m, campaign) && m.occurredAt < event.occurredAt &&
      this.isWithinNativeWindow({ ...event, occurredAt: m.occurredAt }, now));
    let step: ReelPrompt = 'REEL_INVITE';
    let stage: ConversationRecord['stage'] = 'WAIT_INTEREST';
    let text = campaign === 'NATAL2026' ? renderInviteNatal() : OFFICIAL_COPIES.inviteStandard;
    if (recent.length) {
      const mainCode = campaign === 'NATAL2026' ? 'NATAL229' : 'STANDARD229';
      const [mainOffer, smallOffer] = await Promise.all([this.repo.getOffer(mainCode), this.repo.getOffer('DOWNSELL119')]);
      for (const message of recent.reverse()) {
        if (this.matchesCommercialPrompt(message, campaign, 'INVITE')) break;
        const small = this.checkoutShown(message, 'DOWNSELL_LINK', smallOffer);
        if (small || this.checkoutShown(message, 'LINK', mainOffer)) {
          step = 'REEL_CHECKOUT_PROMPT';
          stage = small ? 'DOWNSELL_LINK_SENT' : 'LINK_SENT';
          text = small
            ? 'Conseguiu finalizar o pedido da opção de 2 caixas? Ficou alguma dúvida? 🧡'
            : 'Deu certo de fechar? Ficou alguma dúvida? 🧡';
          break;
        }
        if (this.matchesCommercialPrompt(message, campaign, 'DOWNSELL')) {
          step = 'REEL_DOWNSELL_PROMPT';
          stage = 'DOWNSELL_OFFERED';
          text = 'Quer que eu te envie o link da opção de 2 caixas? 🧡';
          break;
        }
        if (message.stepName !== 'REEL_OFFER_PROMPT' && this.matchesCommercialPrompt(message, campaign, 'OFFER')) {
          step = 'REEL_OFFER_PROMPT';
          stage = 'OFFER_SENT';
          text = 'Quer que eu te envie o link pra iniciar?';
          break;
        }
      }
    }

    if (step === 'REEL_INVITE' && recent.some(message =>
      message.metaMid && message.bodyText === text &&
      event.occurredAt.getTime() - message.occurredAt.getTime() < REEL_SHARE_COALESCE_MS
    )) return { status: 'IGNORED', reason: 'reel_already_waiting_reply' };

    // Persiste o prompt antes do transporte para barrar rajadas e verificar a intenção após uma interrupção.
    conv.metadata.reelPromptMid = event.metaMid;
    conv.metadata.reelPromptAt = now.toISOString();
    conv.metadata.reelPromptKey = `${conv.igUserId}:${campaign}:${step}:${event.metaMid}`;
    await this.repo.upsertConversation(conv);
    const outcome = await this.executeSafeSend({
      conv, event, channel: 'DM', stepName: step, campaignCode: campaign, triggerRef: event.metaMid,
      text, decisionSource: 'RULE', now,
    });
    if (outcome.status === 'PROCESSED') {
      conv.stage = stage;
      conv.activeCampaign = campaign;
      conv.entrySource = 'reel_share';
      if (step === 'REEL_INVITE') {
        conv.metadata.reelCycleRef = `reel:${event.metaMid}`;
        conv.metadata.reelCycleCampaign = campaign;
        conv.metadata.reelCycleStartedAt = now.toISOString();
        delete conv.metadata.confirmedOfferMid;
        delete conv.metadata.confirmedCheckoutMid;
      }
      await this.repo.upsertConversation(conv);
    } else if (outcome.reason?.startsWith('meta_error:')) {
      delete conv.metadata.reelPromptAt;
      await this.repo.upsertConversation(conv);
    }
    return outcome;
  }

  private commercialRef(conv: ConversationRecord): string {
    return conv.metadata.reelCycleCampaign === conv.activeCampaign && typeof conv.metadata.reelCycleRef === 'string'
      ? conv.metadata.reelCycleRef : conv.activeCampaign;
  }

  private async commercialLedger(conv: ConversationRecord): Promise<LedgerMessage[]> {
    const since = conv.metadata.reelCycleCampaign === conv.activeCampaign &&
      typeof conv.metadata.reelCycleStartedAt === 'string' ? new Date(conv.metadata.reelCycleStartedAt) : undefined;
    return (await this.repo.getRecentLedger(conv.igUserId, 20)).filter((m) =>
      (m.direction === 'OUTBOUND_BOT' || m.direction === 'OUTBOUND_HUMAN') && (!since || m.occurredAt >= since));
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

  private isCommercialAcceptance(text: string, step: 'INVITE' | 'OFFER' | 'DOWNSELL'): boolean {
    if (isExplicitOneBoxRequest(text)) return false;
    if (step === 'OFFER' && /\b(?:duas|2) caixas\b/i.test(text)) return false;
    if (step === 'DOWNSELL' && /\b(?:quatro|4) caixas\b/i.test(text)) return false;
    if (POSITIVE_EMOJI_ACCEPT.test(text.trim())) return true;
    const clean = stripLeadingGreeting(text);
    const plainClean = plainMessage(clean);
    if (DEFERRED_OR_COMPETING_REQUEST.test(plainClean)) return false;
    const words = plainClean.replace(/[\p{Extended_Pictographic}\uFE0F]/gu,'')
      .replace(/^(?:o+i+e*|ola+)[,.!]+\s*/,'')
      .replace(/\b(sim)m+\b/g,'$1').replace(/\b(clar|quer|bora)o+\b/g,'$1o')
      .replace(/\b(pode)e+\b/g,'$1').replace(/[.,!?]+/g,' ').replace(/\s+/g,' ').trim()
      .replace(/\b(sim|quero|bora)(?: \1)+\b/g,'$1');
    const canProceedQuestion = step === 'INVITE' && /^(?:(?:com certeza )?(?:podemos|vamos|pode) prosseguir|podemos continuar)$/.test(words);
    const contextual =
      /^(?:sim|quero|quero sim|claro|pode sim|pode mandar|sim (?:por favor|por gentileza|pfv)|bora|manda os detalhes|ok+|certo|beleza|blz|perfeito|show|combinado|ta bom|fechado|fechou|claro pode sim+|sim+ claro|sim+ sim+|sim+ eu quero|certo pode (?:passar|mandar|enviar)|pode (?:passar|mandar|enviar)(?: os detalhes| a condicao)? sim+(?: por favor| pfv)?|claro pode (?:passar|mandar|enviar)?|com certeza pode (?:passar|mandar|enviar)?|(?:manda|envia|passa) ai|quero ess[ae])$/.test(words) ||
      (step === 'INVITE' && /^(?:diga|tenho|tenho sim+|eu tenho|eu tenho sim+|tenho interesse|tenho interesse sim+|eu tenho interesse|eu quero|eu quero sim+|claro que sim+|sim+ claro pode (?:passar|mandar|enviar)|adoraria|quero conhecer|quero saber|me conta|me mostra|me mostra sim+|pode mostrar|pode me mostrar|pode falar|fala sim+|claro seria otimo|(?:com certeza )?(?:podemos|vamos|pode) prosseguir)$/.test(words)) ||
      (step === 'DOWNSELL' && /^(?:faz sim+|faz muito sentido|sim+ faz sentido|quero ess[ae] opcao|quero as (?:duas|2)(?: caixas)?|vamos de (?:duas|2)(?: caixas)?)$/.test(words));
    return canProceedQuestion || (!clean.includes('?') && (contextual || YES_ACCEPT_REGEX.test(clean) || /^j[aá] quero[.!]*$/i.test(clean))) ||
      DIRECT_CHECKOUT_REQUEST.test(clean) ||
      (step === 'INVITE' && (DIRECT_OFFER_REQUEST.test(clean) || INVITE_CONVERSATIONAL_ACCEPTANCE.test(plainMessage(clean))));
  }

  private belongsToCampaign(message: LedgerMessage, campaign: string): boolean {
    if (!message.metaMid) return false;
    if (this.isGarrafaHookMessage(message) && campaign === 'RITUAL28' && message.campaignCode !== 'B2C_LOJA') {
      return true;
    }
    if (message.campaignCode) return message.campaignCode === campaign;
    const natal = /\b(?:selecao de natal|condicao de natal|neste natal)\b/.test(plainMessage(message.bodyText));
    return !natal || campaign === 'NATAL2026';
  }

  private isGarrafaHookMessage(message: LedgerMessage): boolean {
    if (message.stepName === 'GARRAFA_FOLLOWUP_HOOK') return true;
    return (!message.stepName || message.stepName === 'REVIEWED_FOLLOWUP') && isGarrafaFollowupHook(message.bodyText);
  }

  private async activeGarrafaHook(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date = event.occurredAt,
  ): Promise<LedgerMessage | undefined> {
    if (
      event.eventType !== 'dm_inbound' ||
      event.isEcho ||
      !event.metaMid ||
      conv.isExistingCreator ||
      conv.isBuyer ||
      ['HUMAN_PAUSED', 'STOPPED', 'BOUGHT'].includes(conv.stage)
    ) {
      return undefined;
    }
    const own = (await this.repo.getRecentLedger(conv.igUserId, 20)).filter(
      (m) => (m.direction === 'OUTBOUND_BOT' || m.direction === 'OUTBOUND_HUMAN') && m.occurredAt < event.occurredAt,
    );
    const latest = own.at(-1);
    if (!latest) return undefined;
    const quoted = event.replyToMid ? own.find((m) => m.metaMid === event.replyToMid) : undefined;
    if (quoted && this.isGarrafaHookMessage(quoted)) return quoted;
    let i = own.length - 1;
    while (i >= 0 && own[i].stepName === 'GARRAFA_FOLLOWUP_MEDIA') i--;
    const candidate = own[i];
    if (candidate && this.isGarrafaHookMessage(candidate)) {
      if (event.replyToMid && !quoted) return undefined;
      if (Math.max(now.getTime(), event.occurredAt.getTime()) - candidate.occurredAt.getTime() <= 7 * 24 * 60 * 60_000) {
        return candidate;
      }
    }
    return undefined;
  }

  private matchesCommercialPrompt(
    message: LedgerMessage,
    campaign: string,
    step: CommercialPrompt,
  ): boolean {
    if (!this.belongsToCampaign(message, campaign)) return false;
    if (step === 'INVITE' && (this.isGarrafaHookMessage(message) || message.stepName === 'OBJECTION_FILTER_GARRAFA')) return true;
    if (message.stepName==='FAQ_GIFT_2112' && message.direction==='OUTBOUND_BOT') {
      return step==='OFFER' ? message.bodyText.endsWith(OFFICIAL_COPIES.offerLinkPrompt) :
        step==='INVITE' && message.bodyText.endsWith('Posso te passar a condição do Ritual de 28 dias?');
    }
    if (message.stepName === step || (step === 'INVITE' && message.stepName === 'REEL_INVITE') ||
        (step === 'OFFER' && ['REEL_OFFER_PROMPT','OFFER_LINK_PROMPT','YEAR_END_FOLLOWUP_OFFER','OFFER_MULTI_FAQ'].includes(message.stepName ?? '')) ||
        (step === 'DOWNSELL_LINK_INVITE' && (message.stepName === 'REEL_DOWNSELL_PROMPT' ||
          (message.stepName === 'FAQ_DOWNSELL_PARTNERSHIP' && message.bodyText.includes('Quer que eu te mande o link das 2 caixas'))))) return true;
    if (step === 'INVITE' && campaign === 'RITUAL28' && message.stepName === 'REVIEWED_REPLY') {
      return message.bodyText === OFFICIAL_COPIES.inviteStandard;
    }
    if (step === 'INVITE' && message.stepName === 'FOLLOWUP_INVITE' && message.direction==='OUTBOUND_BOT') return true;
    if (message.stepName && !(step === 'INVITE' && /^(?:AI_|FAQ_)/.test(message.stepName))) return false;
    const plain = plainMessage(message.bodyText);
    const asksLink = /\b(?:quer (?:que eu (?:te )?(?:envie|mande|passe)|receber)|posso (?:te )?(?:enviar|mandar|passar)) (?:o )?link\b[^?]*\?/.test(plain);
    if (/https?:\/\//i.test(message.bodyText)) return false;
    if (step === 'INVITE') {
      return isCreatorInviteQuestion(message.bodyText);
    }
    if (step === 'OFFER') return asksLink && /\b(?:4|quatro) caixas\b/.test(plain) && /r\$\s*(?:233[,.]92|229[,.]90)\b/.test(plain);
    const twoBoxes = /\b(?:2|duas) caixas\b/.test(plain);
    if (step === 'DOWNSELL_LINK_INVITE') return twoBoxes && asksLink;
    return twoBoxes && /r\$\s*119(?:[,.]00)?\b/.test(plain);
  }

  private async commercialHistory(conv: ConversationRecord, event: NormalizedEvent, now: Date = event.occurredAt) {
    if (event.eventType !== 'dm_inbound' || event.isEcho || !event.metaMid || conv.isExistingCreator ||
        !['RITUAL28', 'NATAL2026'].includes(conv.activeCampaign) ||
        ['HUMAN_PAUSED', 'STOPPED', 'BOUGHT'].includes(conv.stage) ||
        (conv.lastInboundAt && event.occurredAt < conv.lastInboundAt)) return;
    const own = await this.commercialLedger(conv);
    const latest = own.at(-1);
    if (!latest || !this.belongsToCampaign(latest, conv.activeCampaign) || latest.occurredAt >= event.occurredAt) return;
    // Linhas sem classificação podem ser envios manuais; a pausa de 20 min é medida até o instante atual de avaliação.
    const evalTime = Math.max(now.getTime(), event.occurredAt.getTime());
    if (!latest.stepName && !isGarrafaFollowupHook(latest.bodyText) && !isYearEndRitualFollowupEcho(latest.bodyText) && evalTime - latest.occurredAt.getTime() < HUMAN_PAUSE_MINUTES * 60_000) return;
    const quoted = event.replyToMid ? own.find((m) => m.metaMid === event.replyToMid) : undefined;
    if (event.replyToMid && (!quoted || !this.belongsToCampaign(quoted, conv.activeCampaign))) return;
    return { own, latest, quoted };
  }

  private async commercialStage(conv: ConversationRecord, event: NormalizedEvent, now: Date = event.occurredAt): Promise<ConversationRecord['stage']> {
    const history = await this.commercialHistory(conv, event, now);
    if (history) {
      const anchor = this.previousCommercialAnchor(history.own, conv.activeCampaign);
      if (
        anchor &&
        this.isGarrafaHookMessage(anchor) &&
        (!history.quoted || history.quoted === history.latest || history.quoted === anchor)
      ) {
        return 'WAIT_INTEREST';
      }
    }
    if (conv.stage === 'DOWNSELL_LINK_SENT' || conv.stage === 'DOWNSELL_OFFERED') return conv.stage;
    if (!history || (history.quoted && history.quoted !== history.latest)) return conv.stage;
    if (conv.stage === 'LINK_SENT') return conv.stage;
    const anchor = this.previousCommercialAnchor(history.own, conv.activeCampaign);
    if (anchor && (this.matchesCommercialPrompt(anchor, conv.activeCampaign, 'DOWNSELL_LINK_INVITE') ||
        this.matchesCommercialPrompt(anchor, conv.activeCampaign, 'DOWNSELL'))) return 'DOWNSELL_OFFERED';
    if (anchor && this.matchesCommercialPrompt(anchor, conv.activeCampaign, 'OFFER')) return 'OFFER_SENT';
    if (anchor && ['NEW','INVITED','WAIT_INTEREST'].includes(conv.stage) &&
        this.matchesCommercialPrompt(anchor, conv.activeCampaign, 'INVITE')) return 'WAIT_INTEREST';
    return conv.stage;
  }

  private sameStageContinuation(message: LedgerMessage, campaign: string): boolean {
    if (!this.belongsToCampaign(message,campaign) || message.direction !== 'OUTBOUND_BOT') return false;
    return ['FOLLOWUP_OFFER','FAQ_SHIPPING','FAQ_PAYMENT_TERMS','FAQ_EXPLORE','FAQ_PRODUCT','FAQ_DOWNSELL_PARTNERSHIP','GARRAFA_FOLLOWUP_MEDIA'].includes(message.stepName ?? '') ||
      Boolean(message.stepName?.startsWith('FAQ_LABEL_')) ||
      (message.stepName === 'AI_REPLY' && !message.bodyText.includes('?'));
  }

  private previousCommercialAnchor(own: LedgerMessage[], campaign: string): LedgerMessage | undefined {
    const latest = own.at(-1);
    if (!latest) return;
    // Only skip known answers about the same purchase. Any human or later funnel step stops the lookup.
    let i = own.length - 1;
    while (i >= 0 && this.sameStageContinuation(own[i],campaign)) i--;
    const anchor = own[i];
    if (anchor && latest.occurredAt.getTime() - anchor.occurredAt.getTime() < 24 * 60 * 60_000 &&
        this.belongsToCampaign(anchor,campaign)) return anchor;
  }

  private async hasOfferReminderContext(conv:ConversationRecord,event:NormalizedEvent,now:Date): Promise<boolean> {
    const history = await this.commercialHistory(conv,event,now);
    if (!history || history.latest.stepName !== 'FOLLOWUP_OFFER' ||
        (history.quoted && history.quoted !== history.latest) || !/\britual\b/.test(plainMessage(history.latest.bodyText))) return false;
    const previous = this.previousCommercialAnchor(history.own,conv.activeCampaign);
    return Boolean(previous && this.matchesCommercialPrompt(previous,conv.activeCampaign,'OFFER'));
  }

  private async hasCommercialContext(
    conv: ConversationRecord,
    event: NormalizedEvent,
    step: CommercialPrompt,
    explicit: boolean,
    allowOfferReminderQuote = false,
    now: Date = event.occurredAt,
  ): Promise<boolean> {
    const history = await this.commercialHistory(conv, event, now);
    if (!history) return false;
    const { own, latest, quoted } = history;
    const anchor = this.previousCommercialAnchor(own,conv.activeCampaign);
    const followupAsksLink =
      latest.stepName === 'FOLLOWUP_OFFER' &&
      /\b(?:quer (?:que eu (?:te )?(?:envie|mande|passe)|receber)|posso (?:te )?(?:enviar|mandar|passar)) (?:o )?link\b[^?]*\?/.test(
        plainMessage(latest.bodyText),
      );
    if (anchor && latest !== anchor && (!quoted || quoted === latest || quoted === anchor) &&
        (this.matchesCommercialPrompt(anchor,conv.activeCampaign,step) ||
          (step === 'DOWNSELL_LINK_INVITE' && followupAsksLink &&
            this.matchesCommercialPrompt(anchor,conv.activeCampaign,'DOWNSELL'))) &&
        !offersSmallerOption(latest.bodyText) &&
        (latest.stepName !== 'FOLLOWUP_OFFER' ||
          (step === 'OFFER' && (explicit || followupAsksLink ||
            latest.bodyText.includes('https://follownutrition.com.br/ritual28/'))) ||
          ((step === 'DOWNSELL' || step === 'DOWNSELL_LINK_INVITE') && (explicit || followupAsksLink)))) return true;
    if (quoted && !this.matchesCommercialPrompt(quoted, conv.activeCampaign, step)) {
      if (!allowOfferReminderQuote || quoted !== latest ||
          (quoted.stepName !== 'FOLLOWUP_OFFER' && !offersSmallerOption(quoted.bodyText))) return false;
    }
    if (this.matchesCommercialPrompt(latest, conv.activeCampaign, step)) return true;
    // Se a lead citou explicitamente o prompt desta etapa e a última mensagem própria não foi outra etapa comercial (ex.: pausa humana expirada), permite avançar.
    if (quoted && this.matchesCommercialPrompt(quoted, conv.activeCampaign, step) &&
        !latest.stepName && latest.direction === 'OUTBOUND_HUMAN') {
      return true;
    }
    if (!explicit && quoted && quoted !== latest) return false;
    if (step === 'OFFER' && (this.matchesCommercialPrompt(latest, conv.activeCampaign, 'DOWNSELL') ||
        this.matchesCommercialPrompt(latest, conv.activeCampaign, 'DOWNSELL_LINK_INVITE'))) return false;
    // A clear request can follow an FAQ or a reminder. A bare "sim" needs the exact preceding prompt.
    return explicit && own.some((m) => m.occurredAt < event.occurredAt && this.matchesCommercialPrompt(m, conv.activeCampaign, step));
  }

  private async sendValidatedOffer(
    conv: ConversationRecord,
    event: NormalizedEvent,
    isNatal: boolean,
    source: DecisionSource,
    now: Date,
    stage = conv.stage,
    aiConfirmed = false,
  ): Promise<ProcessOutcome> {
    const text = event.textBody.trim();
    const clean = stripLeadingGreeting(text);
    const plain = plainMessage(clean);
    const garrafaHook = await this.activeGarrafaHook(conv, event, now);
    const garrafaContinuation = Boolean(garrafaHook && isGarrafaHookContinuation(text));
    const requestsOffer =
      garrafaContinuation ||
      (/\b(?:proposta|condi[çc][ãa]o|detalhes|valor|pre[çc]o)\b/i.test(clean) && DIRECT_OFFER_REQUEST.test(clean)) ||
      (aiConfirmed && AI_EXPLICIT_OFFER_INTENT.test(plain));
    const accepted = garrafaContinuation
      ? true
      : aiConfirmed
        ? !isExplicitOneBoxRequest(text) &&
          !DEFERRED_OR_COMPETING_REQUEST.test(plain) &&
          (!clean.includes('?') || DIRECT_OFFER_REQUEST.test(clean) || AI_EXPLICIT_OFFER_INTENT.test(plain))
        : this.isCommercialAcceptance(text, 'INVITE');
    if (stage !== 'WAIT_INTEREST' || !accepted ||
        !(await this.hasCommercialContext(conv, event, 'INVITE', requestsOffer, false, now))) {
      return { status: 'IGNORED', reason: 'commercial_context_unproven' };
    }
    const offerCode = isNatal ? 'NATAL229' : 'STANDARD229';
    const currentCode = offerCode === 'NATAL229' && now >= NATAL_BONUS_END ? 'STANDARD229' : offerCode;
    const check = await this.validateCommercialOffer(currentCode, now);
    if (!check.ok) {
      conv.holdReason = check.reason;
      await this.repo.upsertConversation(conv);
      return { status: 'HELD', reason: check.reason };
    }

    const garrafaCycleRef = garrafaHook
      ? `garrafa:${garrafaHook.metaMid || event.metaMid || event.eventKey}`
      : undefined;
    const baseOffer = renderOfferMessage(check.offer, isNatal);
    const rendered =
      garrafaHook && check.offer.boxes === 4 && check.offer.includesGlass
        ? baseOffer.replace(
            /^Seu primeiro Ritual do #teamFollow com 4 caixas para 28 dias 🧡/,
            'Você ganha a Garrafa Follow 600 ml + Adesivos de brinde no seu primeiro Ritual do #teamFollow (4 caixas para 28 dias) 🧡',
          )
        : baseOffer;
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: 'DM',
      stepName: 'OFFER',
      campaignCode: conv.activeCampaign,
      offerVersion: check.offer.version,
      triggerRef: garrafaCycleRef ?? this.commercialRef(conv),
      text: rendered,
      decisionSource: source,
      now,
    });

    if (res.status === 'PROCESSED') {
      conv.stage = 'OFFER_SENT';
      conv.metadata.confirmedOfferMid = res.metaMessageId;
      if (garrafaHook && garrafaCycleRef) {
        conv.metadata.reelCycleCampaign = conv.activeCampaign;
        conv.metadata.reelCycleRef = garrafaCycleRef;
        conv.metadata.reelCycleStartedAt = garrafaHook.occurredAt.toISOString();
      }
      conv.holdReason = undefined;
      await this.repo.upsertConversation(conv);

    }
    return res;
  }

  private async sendValidatedDownsell(
    conv: ConversationRecord,
    event: NormalizedEvent,
    source: DecisionSource,
    now: Date,
    stage = conv.stage,
    aiConfirmed = false,
  ): Promise<ProcessOutcome> {
    const clean = stripLeadingGreeting(event.textBody);
    const plain = plainMessage(clean);
    const dependsOnReminder = asksAboutSmallerOption(event.textBody);
    const eligibleByText = aiConfirmed
      ? !isExplicitOneBoxRequest(event.textBody) &&
        !VAGUE_UNDECIDED_REGEX.test(plain) &&
        (PRICE_OBJECTION_REGEX.test(clean) || !DEFERRED_OR_COMPETING_REQUEST.test(plain))
      : (requestsSmallerOffer(event.textBody) || dependsOnReminder);
    if (!['OFFER_SENT', 'LINK_SENT'].includes(stage) ||
        !eligibleByText ||
        !(await this.hasCommercialContext(conv, event, 'OFFER', true, true, now))) {
      return { status: 'IGNORED', reason: 'commercial_context_unproven' };
    }
    if (dependsOnReminder && !requestsSmallerOffer(event.textBody)) {
      const history = await this.commercialHistory(conv, event, now);
      if (!history || (history.quoted && history.quoted !== history.latest) || !offersSmallerOption(history.latest.bodyText)) {
        return { status: 'IGNORED', reason: 'smaller_option_reminder_unproven' };
      }
    }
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
      triggerRef: this.commercialRef(conv),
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

  private async sendB2cKitLink(
    conv: ConversationRecord,
    event: NormalizedEvent,
    kit: B2cKitChoice,
    source: DecisionSource,
    now: Date,
  ): Promise<ProcessOutcome> {
    const rendered = renderB2cKitLinkMessage(kit);
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: event.eventType === 'comment' ? 'COMMENT_PRIVATE_REPLY' : 'DM',
      stepName: 'B2C_STORE_LINK',
      campaignCode: 'B2C_LOJA',
      offerVersion: `B2C-KIT-${kit}-2026-12-23`,
      triggerRef: `${event.metaMid || event.eventKey}:kit:${kit}`,
      text: rendered,
      decisionSource: source,
      now,
    });
    if (res.status === 'PROCESSED') {
      conv.activeCampaign = 'B2C_LOJA';
      conv.entrySource = event.eventType === 'comment' ? 'comment_store' : event.eventType === 'reel_share' ? 'reel_store'
        : this.inboundEntrySource(event) ?? conv.entrySource ?? 'dm_organic';
      conv.stage = 'LINK_SENT';
      conv.holdReason = undefined;
      conv.metadata = { ...conv.metadata, b2cKit: kit };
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
    campaignTriggerRef?: string,
  ): Promise<ProcessOutcome> {
    const isDirectLink = Boolean(explicitRequestRef);
    const prevKit = typeof conv.metadata.b2cKit === 'string' && ['4', '8', '2', '1', 'cup'].includes(conv.metadata.b2cKit)
      ? (conv.metadata.b2cKit as B2cKitChoice)
      : undefined;
    const rendered = isDirectLink
      ? prevKit
        ? renderB2cKitLinkMessage(prevKit)
        : conv.metadata.b2cOrigin === 'organic_site'
          ? [
              'Aqui está o link do nosso site oficial pra você escolher seu kit de HydroGlow 🧡',
              B2C_STORE_URL,
              '',
              'Lá tem frete grátis a partir de 2 caixas, até 2x sem juros ou 3% off no Pix. E no kit de 4 caixas ainda vai a Garrafa Follow + Adesivos de brinde ✨',
            ].join('\n')
          : [
              'Aqui está o link das 4 caixas + Garrafa Follow e Adesivos de brinde (R$241,71 no Pix):',
              BRINDE_GARRAFA28_URL,
              '',
              'Se preferir escolher outro kit na loja oficial:',
              B2C_STORE_URL,
            ].join('\n')
      : renderB2cStoreMessage(now);
    const res = await this.executeSafeSend({
      conv,
      event,
      channel: event.eventType === 'comment' ? 'COMMENT_PRIVATE_REPLY' : 'DM',
      stepName: isDirectLink ? 'B2C_STORE_LINK' : 'B2C_OPTIONS',
      campaignCode: 'B2C_LOJA',
      offerVersion: 'B2C-2026-12-23',
      triggerRef: explicitRequestRef || campaignTriggerRef || 'B2C_LOJA',
      text: rendered,
      decisionSource: source,
      now,
    });
    if (res.status === 'PROCESSED') {
      conv.activeCampaign = 'B2C_LOJA';
      conv.entrySource = event.eventType === 'comment' ? 'comment_store' : event.eventType === 'reel_share' ? 'reel_store'
        : this.inboundEntrySource(event) ?? conv.entrySource ?? 'dm_organic';
      conv.stage = isDirectLink ? 'LINK_SENT' : 'WAIT_INTEREST';
      if (isDirectLink && !prevKit) conv.metadata = { ...conv.metadata, b2cKit: '4' };
      conv.holdReason = undefined;
      await this.repo.upsertConversation(conv);
    }
    return res;
  }

  private async sendValidatedLink(
    conv: ConversationRecord,
    event: NormalizedEvent,
    offerCode: string,
    stepName: CheckoutStep,
    source: DecisionSource,
    now: Date,
    stage = conv.stage,
    aiConfirmed = false,
  ): Promise<ProcessOutcome> {
    const main = stepName === 'LINK';
    const expectedStage = main ? 'OFFER_SENT' : 'DOWNSELL_OFFERED';
    const text = event.textBody.trim();
    const clean = stripLeadingGreeting(text);
    const plain = plainMessage(clean);
    const boxConflict =
      isExplicitOneBoxRequest(text) ||
      (main && /\b(?:duas|2) caixas\b/i.test(text)) ||
      (!main && /\b(?:quatro|4) caixas\b/i.test(text));
    const accepted = aiConfirmed
      ? !boxConflict &&
        !DEFERRED_OR_COMPETING_REQUEST.test(plain) &&
        (!clean.includes('?') || DIRECT_CHECKOUT_REQUEST.test(clean) || ASK_LINK_REGEX.test(clean))
      : this.isCommercialAcceptance(text, main ? 'OFFER' : 'DOWNSELL');
    const explicit = main
      ? DIRECT_CHECKOUT_REQUEST.test(clean) || (aiConfirmed && AI_EXPLICIT_LINK_INTENT.test(plain))
      : DIRECT_CHECKOUT_REQUEST.test(clean) || ASK_LINK_REGEX.test(clean) || (aiConfirmed && /\b(?:link|duas caixas|2 caixas|fechar|comprar)\b/.test(plain));
    const contextOk = !main && explicit
      ? (await this.hasCommercialContext(conv, event, 'DOWNSELL_LINK_INVITE', true, false, now)) ||
        (await this.hasCommercialContext(conv, event, 'DOWNSELL', true, false, now))
      : await this.hasCommercialContext(conv, event, main ? 'OFFER' : 'DOWNSELL_LINK_INVITE', explicit, false, now);
    if (stage !== expectedStage || !accepted || !contextOk) {
      return { status: 'IGNORED', reason: 'commercial_context_unproven' };
    }
    return this.sendCheckout(conv, event, offerCode, stepName, source, now);
  }

  private checkoutShown(message: LedgerMessage, step: CheckoutStep, offer: OfferConfig | null): boolean {
    if (message.stepName === step || message.stepName === `${step}_RESEND`) return true;
    if (message.stepName || !offer) return false;
    return (message.bodyText.match(/https:\/\/[^\s<>]+/g) ?? []).some((raw) => {
      try {
        const actual = new URL(raw.replace(/[).,]+$/, ''));
        const expected = new URL(offer.checkoutUrl);
        return actual.origin === expected.origin && actual.pathname === expected.pathname &&
          (!expected.searchParams.has('promocode') || actual.searchParams.get('promocode') === offer.couponCode);
      } catch {
        return false;
      }
    });
  }

  private async handleMissingCheckoutLink(
    conv: ConversationRecord,
    event: NormalizedEvent,
    now: Date,
  ): Promise<ProcessOutcome> {
    if (conv.holdReason) return { status: 'HELD', reason: conv.holdReason };
    const history = await this.commercialHistory(conv, event, now);
    const held = { status: 'HELD', reason: 'missing_link_context_unproven' } as const;
    if (!history) return held;
    const mainCode = conv.activeCampaign === 'NATAL2026' ? 'NATAL229' : 'STANDARD229';
    const [mainOffer, smallOffer] = await Promise.all([this.repo.getOffer(mainCode), this.repo.getOffer('DOWNSELL119')]);
    const identify = (message: LedgerMessage): CheckoutStep | undefined => {
      if (!this.belongsToCampaign(message, conv.activeCampaign) || message.occurredAt >= event.occurredAt) return;
      const small = this.checkoutShown(message, 'DOWNSELL_LINK', smallOffer) ||
          this.matchesCommercialPrompt(message, conv.activeCampaign, 'DOWNSELL') ||
          this.matchesCommercialPrompt(message, conv.activeCampaign, 'DOWNSELL_LINK_INVITE');
      const main = this.checkoutShown(message, 'LINK', mainOffer) || this.matchesCommercialPrompt(message, conv.activeCampaign, 'OFFER');
      if (small !== main) return small ? 'DOWNSELL_LINK' : 'LINK';
    };
    const previousText = plainMessage(history.latest.bodyText);
    const refersToFullRitual =
      /(?:^|[.!?:]\s*)como (?:eu )?te (?:mandei|enviei) o link do ritual completo(?: com os beneficios do #teamfollow)?[,\s]+deu tudo certo na hora de finalizar (?:o )?(?:seu )?pedido(?: por la)?\?$/.test(previousText);
    const isReminder = ['FOLLOWUP_CHECKOUT', 'FOLLOWUP_OFFER', 'REEL_CHECKOUT_PROMPT'].includes(history.latest.stepName ?? '') ||
      previousText === plainMessage(OFFICIAL_COPIES.followupCheckout) || refersToFullRitual ||
      /\bdeu certo de fechar\b.{0,20}\bficou alguma duvida\?/.test(previousText) ||
      /\bconseguiu (?:abrir|ver|acessar|receber) (?:o )?link (?:que (?:eu )?(?:te )?(?:enviei|mandei))\?/.test(previousText);
    const step = identify(history.latest) ?? (isReminder ? history.own.map(identify).filter(Boolean).at(-1) : undefined);
    if (!step || (history.quoted && history.quoted !== history.latest && identify(history.quoted) !== step)) return held;
    if (refersToFullRitual && step !== 'LINK') return held;
    const explicitBoxes = plainMessage(event.textBody);
    if ((step === 'LINK' && /\b(?:duas|2) caixas\b/.test(explicitBoxes)) ||
        (step === 'DOWNSELL_LINK' && /\b(?:quatro|4) caixas\b/.test(explicitBoxes))) return held;
    if ((conv.stage === 'DOWNSELL_OFFERED' || conv.stage === 'DOWNSELL_LINK_SENT') && step === 'LINK') return held;

    const cycle = this.commercialRef(conv);
    const normalKey = `${conv.igUserId}:${conv.activeCampaign}:${step}:${cycle}`;
    const firstReceipt = await this.repo.getSendReceipt(normalKey);
    const retryRef = `${cycle}:explicit-missing-link`;
    const retryRejected = firstReceipt && ['FAILED', 'DRY_RUN', 'BLOCKED'].includes(firstReceipt.status);
    const receipt = retryRejected
      ? await this.repo.getSendReceipt(`${conv.igUserId}:${conv.activeCampaign}:${step}:${retryRef}`)
      : firstReceipt;
    if (receipt?.status === 'UNCERTAIN' || receipt?.status === 'RESERVED' ||
        (receipt?.status === 'SENT' && !receipt.metaMessageId)) {
      return { status: 'HELD', reason: 'previous_link_send_uncertain' };
    }
    const offer = step === 'LINK' ? mainOffer : smallOffer;
    const repeat = receipt?.status === 'SENT' || history.own.some((message) =>
      this.belongsToCampaign(message, conv.activeCampaign) && message.occurredAt < event.occurredAt && this.checkoutShown(message, step, offer));
    return this.sendCheckout(conv, event, step === 'LINK' ? mainCode : 'DOWNSELL119', step, 'RULE', now,
      { resend: repeat, triggerRef: retryRejected && !repeat ? retryRef : cycle });
  }

  private async sendCheckout(
    conv: ConversationRecord,
    event: NormalizedEvent,
    offerCode: string,
    stepName: CheckoutStep,
    source: DecisionSource,
    now: Date,
    { resend = false, triggerRef = this.commercialRef(conv) } = {},
  ): Promise<ProcessOutcome> {
    const currentCode = offerCode === 'NATAL229' && now >= NATAL_BONUS_END ? 'STANDARD229' : offerCode;
    const check = await this.validateCommercialOffer(currentCode, now);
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
      stepName: resend ? `${stepName}_RESEND` : stepName,
      campaignCode: conv.activeCampaign,
      offerVersion: check.offer.version,
      triggerRef,
      text: rendered,
      decisionSource: source,
      now,
    });

    if (res.status === 'PROCESSED') {
      conv.stage = stepName === 'LINK' ? 'LINK_SENT' : 'DOWNSELL_LINK_SENT';
      conv.metadata.confirmedCheckoutMid = res.metaMessageId;
      await this.repo.upsertConversation(conv);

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
    beforeTransport?: () => Promise<string | undefined>;
    allowExplicitLiveOffer?: boolean;
  }): Promise<ProcessOutcome> {
    if (params.allowExplicitLiveOffer) {
      if (
        params.campaignCode !== LIVE1212_OFFER_CAMPAIGN ||
        params.stepName !== LIVE1212_OFFER_STEP ||
        params.decisionSource !== 'RULE' ||
        params.text !== LIVE1212_OFFER_COPY
      ) {
        return { status: 'HELD', reason: 'unverified_live_offer_copy' };
      }
    }
    if (params.channel==='COMMENT_PUBLIC_REPLY' && params.campaignCode===LIVE21 && !LIVE21_PUBLIC_ENABLED)
      return {status:'HELD',reason:'private_only'};
    const radar = await checkCreatorRadar(this.repo, this.meta, params.conv,
      params.allowExplicitLiveOffer ? this.clock() : new Date(), { recheck: true });
    const requestedNotice=params.campaignCode===LIVE21 && params.decisionSource==='RULE' &&
      (params.channel==='COMMENT_PUBLIC_REPLY'
        ? LIVE21_PUBLIC_ENABLED && params.stepName===LIVE21_REMINDER && params.text===LIVE21_PUBLIC_TEXT && !!params.event.commentId && liveRequest(params.event.textBody)
        : (
        (params.stepName===LIVE21_INVITE && params.text===liveInvite(params.now,params.channel==='COMMENT_PRIVATE_REPLY')) ||
        (params.stepName===LIVE21_REMINDER && params.text===LIVE21_REMINDER_TEXT) ||
        (params.stepName==='LIVE2112_CONFIRMED' && params.text===LIVE21_CONFIRM_TEXT)));
    const storyEmojiWinnerNotice =
      params.campaignCode === STORY_EMOJI_2312_CAMPAIGN &&
      params.decisionSource === 'RULE' &&
      params.channel === 'DM' &&
      params.conv.igUserId === STORY_EMOJI_2312_WINNER_UID &&
      params.stepName === STORY_EMOJI_2312_WINNER_STEP &&
      params.text === STORY_EMOJI_2312_WINNER_DETAILS_COPY;
    const storyEmojiNotice =
      storyEmojiWinnerNotice ||
      (params.campaignCode === STORY_EMOJI_2312_CAMPAIGN &&
        params.decisionSource === 'RULE' &&
        params.channel === 'DM' &&
        ((params.stepName === STORY_EMOJI_2312_HOOK_STEP && params.text === STORY_EMOJI_2312_HOOK_COPY) ||
          (params.stepName === STORY_EMOJI_2312_LINK_STEP && params.text === STORY_EMOJI_2312_LINK_COPY)));
    const story14DiasNotice =
      params.campaignCode === STORY_14DIAS_CAMPAIGN &&
      params.channel === 'DM' &&
      ((params.decisionSource === 'RULE' &&
        ((params.stepName === STORY_14DIAS_HOOK_STEP && params.text === STORY_14DIAS_HOOK_COPY) ||
          (params.stepName === STORY_14DIAS_LINK_STEP && params.text === STORY_14DIAS_LINK_COPY) ||
          ['STORY_14DIAS_FAQ_PAYMENT', 'STORY_14DIAS_FAQ_GIFT', 'STORY_14DIAS_GREETING', 'FAQ_SHIPPING'].includes(params.stepName))) ||
        (params.decisionSource === 'AI_ROUTING' &&
          params.stepName === STORY_14DIAS_LINK_STEP &&
          params.text === STORY_14DIAS_LINK_COPY));
    const radarBlocked = storyEmojiWinnerNotice
      ? (radar === 'opt_out' ? radar : undefined)
      : radar;
    if (radarBlocked || (params.conv.isExistingCreator && !params.allowExplicitLiveOffer && !requestedNotice && !storyEmojiNotice && !story14DiasNotice)) {
      return { status: 'HELD', reason: radarBlocked || 'existing_creator_manual_only',
        retryable: radarBlocked === 'creator_radar_unavailable' };
    }
    const alsoInvite=inviteWindow(params.now) && inviteWindow(params.event.occurredAt) &&
      params.event.signedMetaWebhook && params.event.igAccountId===this.config.igUserId && !params.event.reviewedRecovery &&
      params.channel==='DM' && !params.conv.metadata.live21Mentioned && !params.conv.holdReason &&
      ['FAQ_SHIPPING','FAQ_PAYMENT_TERMS','FAQ_TEAMFOLLOW_ENTRY'].includes(params.stepName) &&
      !liveNegative(params.event.textBody) && !ORDER_SUPPORT.test(plainMessage(params.event.textBody)) &&
      !confirmsPurchase(params.event.textBody) && !await this.repo.live1212SharedPurchase?.(params.conv.igUserId);
    const text = params.text.replace(GENERIC_DOUBT_PROMPT, '').trim() + (alsoInvite?'\n\n'+liveExtra(params.now):'');
    if (params.now >= NATAL_BONUS_END && /sele[cç][aã]o de natal|b[oô]nus de natal|[+][ ]?5 (pontos|pp)/iu.test(text)) {
      return {status:'HELD',reason:'expired_natal_terms'};
    }
    if (!validateOutboundSafety(text,['B2C_STORE_LINK','B2C_OPTIONS','BRINDE_OFFER'].includes(params.stepName))) return {status:'HELD',reason:'blocked_unsafe_ai_output'};
    if ((inviteWindow(params.now)||reminderWindow(params.now)) && params.stepName === 'AI_REPLY' && /\b(?:live|19h50|brinde (?:novo|reservado)|novo brinde|reservar.{0,25}brinde)\b/i.test(text)) {
      return {status:'HELD',reason:'unverified_live_or_gift'};
    }
    if (params.stepName === 'AI_REPLY' && (params.channel !== 'DM' ||
        params.decisionSource !== 'AI_ROUTING' || looksLikeLabelOutput(text))) {
      return {status:'HELD',reason:'unverified_free_reply'};
    }
    if (params.stepName.startsWith('FAQ_LABEL_')) {
      const topic = params.stepName.slice('FAQ_LABEL_'.length).toLowerCase();
      if (!Object.hasOwn(LABEL_REPLIES,topic) || LABEL_REPLIES[topic as keyof typeof LABEL_REPLIES] !== text ||
          params.decisionSource !== 'RULE') return {status:'HELD',reason:'unverified_label_reply'};
    }
    if (text !== params.text && onlyGreeting(text)) {
      return { status: 'IGNORED', reason: 'generic_doubt_prompt_removed' };
    }
    const idempotencyKey = `${params.conv.igUserId}:${params.campaignCode}:${params.stepName}:${params.triggerRef}`;

    if (params.event.p0RecoveryMid && params.event.p0RecoveryAt) {
      const latest = (await this.meta.fetchDirectHistory?.(params.conv.igUserId,1))?.[0];
      const now = this.clock();
      if (latest?.id !== params.event.p0RecoveryMid || latest.fromId !== params.conv.igUserId ||
          latest.createdAt > now || now.getTime()-latest.createdAt.getTime() >= P0_RECOVERY_WINDOW_MS ||
          !this.repo.hasP0RecoveryConflict ||
          await this.repo.hasP0RecoveryConflict(params.conv.igUserId,params.event.p0RecoveryAt,idempotencyKey) ||
          await this.repo.isConfirmedBuyer(params.conv.igUserId) ||
          await this.repo.live1212SharedPurchase?.(params.conv.igUserId)) {
        return {status:'HELD',reason:'p0_send_preflight_unproven'};
      }
    }

    const reservation = await this.repo.reserveSendIntent({
      idempotencyKey,
      igUserId: params.conv.igUserId,
      channel: params.channel,
      stepName: params.stepName,
      campaignCode: params.campaignCode,
      offerVersion: params.offerVersion,
      status: 'RESERVED',
      renderedText: text,
      decisionSource: params.event.reviewedRecovery ? 'REVIEWED_RECOVERY' : params.decisionSource,
    });

    if (!reservation.reserved) {
      // Falha anterior definitiva (FAILED, nunca UNCERTAIN/SENT/RESERVED) pode ser reaberta com segurança.
      if (!params.beforeTransport && reservation.existing?.status === 'FAILED' && this.repo.reopenFailedSendIntent) {
        const reopened = await this.repo.reopenFailedSendIntent(idempotencyKey, text,
          params.allowExplicitLiveOffer ? params.channel : undefined);
        if (!reopened) {
          return { status: 'IGNORED', reason: 'duplicate_intent:FAILED' };
        }
      } else {
        return {
          status: 'IGNORED',
          reason: `duplicate_intent:${reservation.existing?.status || 'exists'}`,
        };
      }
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
        bodyText: text,
        occurredAt: params.now,
      });
      return { status: 'PROCESSED', action: `DRY_RUN_${params.stepName}` };
    }

    if (params.beforeTransport) {
      const reason = await params.beforeTransport();
      if (reason) {
        await this.repo.completeSendIntent(idempotencyKey, 'BLOCKED', { blockReason: reason });
        return { status: 'HELD', reason };
      }
    }
    if (params.allowExplicitLiveOffer && !isLive1212OfferActive(this.clock())) {
      await this.repo.completeSendIntent(idempotencyKey, 'BLOCKED', { blockReason: 'live1212_offer_closed' });
      return { status: 'HELD', reason: 'live1212_offer_closed' };
    }

    let sendRes;
    if (params.channel === 'COMMENT_PRIVATE_REPLY' && params.event.commentId) {
      sendRes = await this.meta.sendPrivateReplyToComment(params.event.commentId, text);
    } else if (params.channel === 'COMMENT_PUBLIC_REPLY' && params.event.commentId) {
      sendRes = await this.meta.sendPublicCommentReply(params.event.commentId, text);
    } else {
      sendRes = await this.meta.sendDirectMessage(params.conv.igUserId, text);
    }

    if (sendRes.ok && sendRes.messageId) {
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
        bodyText: text,
        occurredAt: params.now,
      });
      if (params.channel === 'DM' && !params.conv.isExistingCreator) {
        const stage = ['INVITE','REEL_INVITE','B2C_OPTIONS'].includes(params.stepName) ? 'INVITE'
          : ['OFFER','DOWNSELL'].includes(params.stepName) ? 'OFFER'
          : ['LINK','DOWNSELL_LINK','B2C_STORE_LINK','BRINDE_OFFER'].includes(params.stepName) ? 'CHECKOUT' : undefined;
        if (stage) await scheduleStrategic(this.repo,params.conv,stage,sendRes.messageId,params.now,params.campaignCode);
      }
      if (alsoInvite) params.conv.metadata.live21Mentioned=true;
      params.conv.lastOutboundAt = params.now;
      if (params.channel === 'DM') {
        params.conv.metadata = {
          ...params.conv.metadata,
          lastRespondedInboundAt: params.event.occurredAt.toISOString(),
        };
        if (params.conv.holdReason === 'media_attachment_in_checkout_stage') {
          params.conv.holdReason = undefined;
        }
        await this.repo.upsertConversation(params.conv);
      }
      return {
        status: 'PROCESSED',
        action: `SENT_${params.stepName}`,
        metaMessageId: sendRes.messageId,
      };
    }

    if (sendRes.uncertain || sendRes.ok) {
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
    if (sendRes.errorCode && META_RETRYABLE_ERROR_CODES.has(sendRes.errorCode)) {
      return { status: 'HELD', reason: `meta_rate_limit_retryable:${sendRes.errorCode}`, retryable: true };
    }
    return { status: 'HELD', reason: `meta_error:${sendRes.errorCode}` };
  }
}
