import type { EngineMode } from '../types.ts';

export interface AppConfig {
  engineMode: EngineMode;
  canaryAllowlist: string[];
  port: number;
  host: string;
  runWorkerInProcess: boolean;
  databaseUrl: string;
  redisUrl: string;
  dashboardApiKey: string;
  metaGraphVersion: string;
  metaAppSecret: string;
  metaVerifyToken: string;
  igAccessToken: string;
  igUserId: string;
  metaCommentPrivateReplyMaxPerHour: number;
  metaDmConcurrency: number;
  dmDebounceMs: number;
  oneBoxNewToB2c: boolean;
  yampiAlias: string;
  yampiToken: string;
  yampiSecretKey: string;
  aiProvider: 'gemini' | 'anthropic' | 'disabled';
  geminiApiKey: string;
  geminiModel: string;
  anthropicApiKey: string;
  anthropicModel: string;
  aiMonthlyBudgetBrl: number;
  aiBudgetAlertBrl: number;
  usdToBrl: number;
  opsAlertWebhookUrl: string;
  zapiInstanceId: string;
  zapiToken: string;
  zapiClientToken: string;
  ownerWhatsappPhone: string;
}

const VALID_MODES = new Set<EngineMode>(['SHADOW', 'DRY_RUN', 'CANARY', 'LIVE']);

function parseNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const modeRaw = (env.ENGINE_MODE || 'DRY_RUN').toUpperCase() as EngineMode;
  const engineMode: EngineMode = VALID_MODES.has(modeRaw) ? modeRaw : 'DRY_RUN';

  const providerRaw = (env.AI_PROVIDER || 'gemini').toLowerCase();
  const aiProvider: AppConfig['aiProvider'] =
    providerRaw === 'anthropic' || providerRaw === 'disabled' ? providerRaw : 'gemini';

  const canaryAllowlist = (env.CANARY_ALLOWLIST || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    engineMode,
    canaryAllowlist,
    port: parseNumber(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',
    runWorkerInProcess: (env.RUN_WORKER_IN_PROCESS || 'true').toLowerCase() === 'true',
    databaseUrl: env.DATABASE_URL || '',
    redisUrl: env.REDIS_URL || '',
    dashboardApiKey: env.DASHBOARD_API_KEY || '',
    metaGraphVersion: env.META_GRAPH_VERSION || 'v22.0',
    metaAppSecret: env.META_APP_SECRET || '',
    metaVerifyToken: env.META_VERIFY_TOKEN || '',
    igAccessToken: env.IG_ACCESS_TOKEN || '',
    igUserId: env.IG_USER_ID || '',
    metaCommentPrivateReplyMaxPerHour: parseNumber(
      env.META_COMMENT_PRIVATE_REPLY_MAX_PER_HOUR,
      500,
    ),
    metaDmConcurrency: parseNumber(env.META_DM_CONCURRENCY, 10),
    dmDebounceMs: parseNumber(env.DM_DEBOUNCE_MS, 2000),
    oneBoxNewToB2c: (env.ONE_BOX_NEW_TO_B2C || 'false').toLowerCase() === 'true',
    yampiAlias: env.YAMPI_ALIAS || '',
    yampiToken: env.YAMPI_TOKEN || '',
    yampiSecretKey: env.YAMPI_SECRET_KEY || '',
    aiProvider,
    geminiApiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.1-flash-lite-preview',
    anthropicApiKey: env.ANTHROPIC_API_KEY || '',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-4-5',
    aiMonthlyBudgetBrl: parseNumber(env.AI_MONTHLY_BUDGET_BRL, 150),
    aiBudgetAlertBrl: parseNumber(env.AI_BUDGET_ALERT_BRL, 120),
    usdToBrl: parseNumber(env.USD_TO_BRL, 5.8),
    opsAlertWebhookUrl: env.OPS_ALERT_WEBHOOK_URL || '',
    zapiInstanceId: env.ZAPI_INSTANCE_ID || '',
    zapiToken: env.ZAPI_TOKEN || '',
    zapiClientToken: env.ZAPI_CLIENT_TOKEN || '',
    ownerWhatsappPhone: env.OWNER_WHATSAPP_PHONE || '',
  };
}
