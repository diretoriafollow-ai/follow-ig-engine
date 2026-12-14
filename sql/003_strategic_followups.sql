ALTER TABLE followups_scheduled
  ADD COLUMN IF NOT EXISTS slot SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS anchor_mid TEXT,
  ADD COLUMN IF NOT EXISTS inbound_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS campaign_code TEXT;

ALTER TABLE followups_scheduled DROP CONSTRAINT IF EXISTS followups_scheduled_ig_user_id_stage_key;
CREATE UNIQUE INDEX IF NOT EXISTS followups_stage_slot ON followups_scheduled(ig_user_id,stage,slot);
INSERT INTO schema_migrations(version) VALUES ('003_strategic_followups') ON CONFLICT DO NOTHING;
