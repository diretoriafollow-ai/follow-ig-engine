-- ==============================================================================
-- Follow Nutrition — Instagram Engine (PostgreSQL Schema v1)
-- Substitui Google Sheets + Apps Script como motor transacional 24/7
-- ==============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Eventos brutos do webhook da Meta (deduplicados por event_key)
CREATE TABLE IF NOT EXISTS events_raw (
  id BIGSERIAL PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL, -- 'dm_inbound' | 'dm_echo' | 'dm_read' | 'comment' | 'reel_share' | 'story_reply'
  ig_account_id TEXT NOT NULL,
  ig_user_id TEXT NOT NULL,
  conversation_id TEXT,
  meta_mid TEXT,
  comment_id TEXT,
  media_id TEXT,
  text_body TEXT,
  is_echo BOOLEAN NOT NULL DEFAULT FALSE,
  occurred_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payload_json JSONB NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'QUEUED', -- 'QUEUED' | 'PROCESSED' | 'IGNORED' | 'FAILED'
  outcome_status TEXT,
  outcome_reason TEXT,
  outcome_action TEXT,
  processed_at TIMESTAMPTZ
);

ALTER TABLE events_raw ADD COLUMN IF NOT EXISTS outcome_status TEXT;
ALTER TABLE events_raw ADD COLUMN IF NOT EXISTS outcome_reason TEXT;
ALTER TABLE events_raw ADD COLUMN IF NOT EXISTS outcome_action TEXT;

CREATE INDEX IF NOT EXISTS idx_events_raw_user_time ON events_raw (ig_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_raw_status ON events_raw (processing_status, received_at);
CREATE INDEX IF NOT EXISTS idx_events_raw_outcome ON events_raw (outcome_status, received_at DESC);

-- 2. Estado canônico de cada conversa / lead no Instagram
CREATE TABLE IF NOT EXISTS conversations (
  ig_user_id TEXT PRIMARY KEY,
  conversation_id TEXT,
  username TEXT,
  stage TEXT NOT NULL DEFAULT 'NEW',
  -- Etapas: NEW | INVITED | WAIT_INTEREST | OFFER_SENT | LINK_SENT | DOWNSELL_OFFERED | DOWNSELL_LINK_SENT | BOUGHT | HUMAN_PAUSED | STOPPED
  active_campaign TEXT NOT NULL DEFAULT 'RITUAL28',
  entry_source TEXT, -- 'comment_ritual' | 'comment_natal' | 'dm_ritual' | 'reel_share' | 'dm_organic'
  last_inbound_at TIMESTAMPTZ,
  last_outbound_at TIMESTAMPTZ,
  last_human_outbound_at TIMESTAMPTZ,
  last_read_mid TEXT,
  last_read_at TIMESTAMPTZ,
  human_paused_until TIMESTAMPTZ,
  hold_reason TEXT, -- ex: 'health_sensitive' | 'complaint' | 'opt_out' | 'uncertain_send' | 'buyer_confirmed' | 'ambiguous_identity'
  is_buyer BOOLEAN NOT NULL DEFAULT FALSE,
  is_existing_creator BOOLEAN NOT NULL DEFAULT FALSE,
  opt_out BOOLEAN NOT NULL DEFAULT FALSE,
  reentry_campaigns JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_stage ON conversations (stage, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_hold ON conversations (hold_reason) WHERE hold_reason IS NOT NULL;

-- 3. Histórico local de mensagens (elimina dependência de paginação/cursor da Meta)
CREATE TABLE IF NOT EXISTS messages_ledger (
  id BIGSERIAL PRIMARY KEY,
  ig_user_id TEXT NOT NULL REFERENCES conversations(ig_user_id) ON DELETE CASCADE,
  direction TEXT NOT NULL, -- 'INBOUND' | 'OUTBOUND_BOT' | 'OUTBOUND_HUMAN' | 'OUTBOUND_PUBLIC_REPLY'
  meta_mid TEXT UNIQUE,
  comment_id TEXT,
  step_name TEXT, -- 'INVITE' | 'OFFER' | 'LINK' | 'DOWNSELL' | 'DOWNSELL_LINK' | 'FAQ' | 'OBJECTION' | 'PUBLIC_ACK' | 'FOLLOWUP'
  campaign_code TEXT,
  body_text TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_ledger_user_time ON messages_ledger (ig_user_id, occurred_at DESC);

-- 4. Intenções de envio e recibos por etapa (proteção absoluta anti-duplicação e anti-Natal)
CREATE TABLE IF NOT EXISTS send_intents (
  id BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE, -- ex: "{ig_user_id}:{campaign}:{step}:{trigger_ref}"
  ig_user_id TEXT NOT NULL REFERENCES conversations(ig_user_id) ON DELETE CASCADE,
  channel TEXT NOT NULL, -- 'DM' | 'COMMENT_PRIVATE_REPLY' | 'COMMENT_PUBLIC_REPLY'
  step_name TEXT NOT NULL,
  campaign_code TEXT NOT NULL,
  offer_version TEXT,
  status TEXT NOT NULL DEFAULT 'RESERVED', -- 'RESERVED' | 'SENT' | 'DRY_RUN' | 'UNCERTAIN' | 'FAILED' | 'BLOCKED'
  meta_message_id TEXT,
  rendered_text TEXT NOT NULL,
  decision_source TEXT NOT NULL, -- 'RULE' | 'AI_OBJECTION' | 'AI_FAQ' | 'AI_ROUTING'
  block_reason TEXT,
  error_detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_send_intents_user ON send_intents (ig_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_send_intents_status ON send_intents (status, created_at DESC);

-- 5. Configuração versionada das ofertas comerciais (barreira antes de enviar preço/link)
CREATE TABLE IF NOT EXISTS offers_config (
  offer_code TEXT PRIMARY KEY, -- 'STANDARD229' | 'NATAL229' | 'DOWNSELL119'
  version TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  boxes INTEGER NOT NULL,
  sachets INTEGER NOT NULL,
  list_price_brl NUMERIC(10, 2) NOT NULL,
  price_brl NUMERIC(10, 2) NOT NULL,
  coupon_code TEXT NOT NULL,
  includes_glass BOOLEAN NOT NULL DEFAULT FALSE,
  free_shipping BOOLEAN NOT NULL DEFAULT TRUE,
  checkout_url TEXT NOT NULL,
  valid_until_utc TIMESTAMPTZ NOT NULL,
  last_yampi_verified_at TIMESTAMPTZ,
  last_yampi_ok BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed inicial alinhado às decisões vigentes de 01/12/2026 BRT
INSERT INTO offers_config (
  offer_code, version, active, boxes, sachets, list_price_brl, price_brl,
  coupon_code, includes_glass, free_shipping, checkout_url, valid_until_utc, last_yampi_ok
) VALUES
  (
    'STANDARD229', '2026-12-01-V1', TRUE, 4, 28, 319.60, 229.90,
    'CREATOR28', TRUE, TRUE, 'https://follownutrition.com.br/ritual28/',
    '2027-01-01T02:59:59Z', TRUE
  ),
  (
    'NATAL229', '2026-12-03-V2', TRUE, 4, 28, 319.60, 229.90,
    'CREATOR28', TRUE, TRUE, 'https://follownutrition.com.br/ritual28/',
    '2027-01-01T02:59:59Z', TRUE
  ),
  (
    'DOWNSELL119', '2026-12-03-V2', TRUE, 2, 14, 159.80, 119.00,
    'RITUAL2', FALSE, TRUE,
    'https://seguro.follownutrition.com.br/r/SW9QMOVU5N:2?promocode=RITUAL2&utm_source=instagram&utm_medium=organic_social&utm_campaign=teamfollow_ritual28_20261019&utm_content=direct_downsell_2caixas',
    '2027-01-01T02:59:59Z', TRUE
  )
ON CONFLICT (offer_code) DO NOTHING;

-- Atualiza âncora de preço do Natal para R$319,60 conforme edição oficial de 03/12/2026
UPDATE offers_config
SET list_price_brl = 319.60, version = '2026-12-03-V2', updated_at = NOW()
WHERE offer_code = 'NATAL229' AND list_price_brl <> 319.60;

-- Sincroniza versão vigente do downsell 2 caixas
UPDATE offers_config
SET version = '2026-12-03-V2', updated_at = NOW()
WHERE offer_code = 'DOWNSELL119' AND version = '2026-11-19-V1';

-- 6. Cache local de compradores confirmados na Yampi (evita chamada lenta por mensagem)
CREATE TABLE IF NOT EXISTS yampi_buyers (
  id BIGSERIAL PRIMARY KEY,
  yampi_order_id TEXT NOT NULL UNIQUE,
  ig_user_id TEXT,
  identity_hash TEXT NOT NULL, -- SHA-256 normalizado (sem expor PII crua em logs)
  paid_at TIMESTAMPTZ NOT NULL,
  boxes_count INTEGER NOT NULL DEFAULT 1,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yampi_buyers_ig ON yampi_buyers (ig_user_id) WHERE ig_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_yampi_buyers_hash ON yampi_buyers (identity_hash);

-- 7. Follow-ups agendados (máximo 2 por lead: 1 OFFER + 1 CHECKOUT)
CREATE TABLE IF NOT EXISTS followups_scheduled (
  id BIGSERIAL PRIMARY KEY,
  ig_user_id TEXT NOT NULL REFERENCES conversations(ig_user_id) ON DELETE CASCADE,
  stage TEXT NOT NULL, -- 'OFFER' | 'CHECKOUT'
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'SENT' | 'CANCELLED' | 'HELD'
  cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ig_user_id, stage)
);

CREATE INDEX IF NOT EXISTS idx_followups_due ON followups_scheduled (status, scheduled_for) WHERE status = 'PENDING';

-- 8. Controle de orçamento mensal de IA
CREATE TABLE IF NOT EXISTS ai_budget_usage (
  month_brt TEXT PRIMARY KEY, -- 'YYYY-MM'
  spent_brl NUMERIC(10, 4) NOT NULL DEFAULT 0,
  calls_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Proteção retroativa: creators que mencionaram (ou foram mencionadas pela) Follow no Story
--    ou receberam CREATOR_SUPPORT ficam 100% sob atendimento humano manual (zero IA/automação).
UPDATE conversations
SET is_existing_creator = TRUE, updated_at = NOW()
WHERE is_existing_creator = FALSE
  AND (
    ig_user_id IN (
      SELECT DISTINCT ig_user_id
      FROM events_raw
      WHERE event_type = 'story_mention'
         OR payload_json::text ILIKE '%story_mention%'
         OR payload_json::text ILIKE '%instagram.com/stories/%'
    )
    OR ig_user_id IN (SELECT DISTINCT ig_user_id FROM send_intents WHERE step_name = 'CREATOR_SUPPORT')
    OR ig_user_id IN (SELECT DISTINCT ig_user_id FROM messages_ledger WHERE step_name = 'CREATOR_SUPPORT')
  );

UPDATE followups_scheduled
SET status = 'CANCELLED', cancel_reason = 'existing_creator', updated_at = NOW()
WHERE status = 'PENDING'
  AND ig_user_id IN (SELECT ig_user_id FROM conversations WHERE is_existing_creator = TRUE);
