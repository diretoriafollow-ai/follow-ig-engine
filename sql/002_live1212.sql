CREATE TABLE IF NOT EXISTS ig_live1212_recipients (
  ig_user_id TEXT PRIMARY KEY,
  invite_mid TEXT NOT NULL UNIQUE,
  invite_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'finished')),
  reason TEXT NOT NULL DEFAULT 'awaiting_opening',
  checked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ig_live1212_signal (
  singleton BOOLEAN PRIMARY KEY CHECK (singleton),
  observed_at TIMESTAMPTZ
);

INSERT INTO schema_migrations (version) VALUES ('002_live1212') ON CONFLICT DO NOTHING;
