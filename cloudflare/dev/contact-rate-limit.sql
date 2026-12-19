CREATE TABLE IF NOT EXISTS contact_rate_limits (
  visitor TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS contact_rate_limits_expiry ON contact_rate_limits (expires_at);
