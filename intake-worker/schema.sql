-- Review this migration before applying to a dedicated inquiry database.
CREATE TABLE IF NOT EXISTS inquiries (
  receipt_id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  accepted_ms INTEGER NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS inquiries_fingerprint ON inquiries(fingerprint, accepted_ms);

CREATE TABLE IF NOT EXISTS inquiry_keys (
  idempotency_key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  receipt_id TEXT NOT NULL REFERENCES inquiries(receipt_id) ON DELETE CASCADE
);

-- Keys contain only a global bucket or an HMAC of Cloudflare's client IP.
CREATE TABLE IF NOT EXISTS rate_windows (
  bucket TEXT PRIMARY KEY,
  started_ms INTEGER NOT NULL,
  hits INTEGER NOT NULL CHECK(hits >= 1)
);
