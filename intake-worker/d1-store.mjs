import { DEDUPE_MS, IntakeError } from '../intake-server/contract.mjs';

const encoder = new TextEncoder();
const hex = buffer => Array.from(new Uint8Array(buffer), x => x.toString(16).padStart(2, '0')).join('');
export async function fingerprintPayload(payload) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(payload))));
}
export async function privatePeerBucket(ip, secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Rate key secret is not configured');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return 'peer:' + hex(await crypto.subtle.sign('HMAC', key, encoder.encode(ip)));
}

// D1 does not allow manual BEGIN/COMMIT from Workers. Its batch API is one
// transaction; these conditional statements must remain in that exact batch.
export async function acceptInquiry(db, key, payload, now = Date.now()) {
  const payloadJson = JSON.stringify(payload);
  const fingerprint = await fingerprintPayload(payload);
  const receiptId = 'P24-' + crypto.randomUUID();
  const cutoff = now - DEDUPE_MS;
  const acceptedAt = new Date(now).toISOString();
  const result = await db.batch([
    db.prepare(`
      INSERT INTO inquiries(receipt_id, fingerprint, accepted_at, accepted_ms, payload_json)
      SELECT ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM inquiry_keys WHERE idempotency_key = ?)
        AND NOT EXISTS (SELECT 1 FROM inquiries WHERE fingerprint = ? AND accepted_ms >= ?)
    `).bind(receiptId, fingerprint, acceptedAt, now, payloadJson, key, fingerprint, cutoff),
    db.prepare(`
      INSERT INTO inquiry_keys(idempotency_key, fingerprint, receipt_id)
      SELECT ?, ?, receipt_id FROM inquiries
      WHERE fingerprint = ? AND accepted_ms >= ?
        AND NOT EXISTS (SELECT 1 FROM inquiry_keys WHERE idempotency_key = ?)
      ORDER BY accepted_ms DESC, receipt_id ASC LIMIT 1
    `).bind(key, fingerprint, fingerprint, cutoff, key),
    db.prepare(`
      SELECT k.fingerprint, i.receipt_id, i.accepted_at
      FROM inquiry_keys k JOIN inquiries i ON i.receipt_id = k.receipt_id
      WHERE k.idempotency_key = ?
    `).bind(key),
  ]);
  // A failed query, rejected transaction, partial/malformed response or missing
  // row is not an accepted inquiry. Return only after the batch has fulfilled.
  if (!Array.isArray(result) || result.length !== 3 || result.some(item => item?.success !== true)
    || !Array.isArray(result[2].results) || result[2].results.length !== 1) {
    throw new Error('Intake batch receipt unavailable');
  }
  const receipt = result[2].results[0];
  if (receipt.fingerprint !== fingerprint) throw new IntakeError(409, 'request_key_conflict');
  return { receipt_id: receipt.receipt_id, accepted_at: receipt.accepted_at };
}

// A single guarded UPSERT is atomic per window, including across Worker isolates.
// No database read/modify/write race; no new writes when a bucket is exhausted.
export async function consumeWindow(db, bucket, durationMs, limit, now = Date.now()) {
  const start = Math.floor(now / durationMs) * durationMs;
  const result = await db.prepare(`
    INSERT INTO rate_windows(bucket, started_ms, hits) VALUES (?, ?, 1)
    ON CONFLICT(bucket) DO UPDATE SET
      hits = CASE WHEN rate_windows.started_ms = excluded.started_ms THEN rate_windows.hits + 1 ELSE 1 END,
      started_ms = excluded.started_ms
    WHERE rate_windows.started_ms < excluded.started_ms
      OR (rate_windows.started_ms = excluded.started_ms AND rate_windows.hits < ?)
    RETURNING hits
  `).bind(bucket, start, limit).all();
  if (result?.success !== true || !Array.isArray(result.results) || result.results.length > 1)
    throw new Error('Rate reservation unavailable');
  if (!result.results.length) return false;
  if (!Number.isInteger(result.results[0].hits) || result.results[0].hits < 1 || result.results[0].hits > limit)
    throw new Error('Invalid rate reservation');
  return true;
}

export const DAILY_LIMIT = 250; // conservative finite budget; denies rather than paying for extra capacity.
export const PEER_MINUTE_LIMIT = 6;
export async function reserveIntake(db, peer, now = Date.now()) {
  // At most DAILY_LIMIT validated attempts get past the durable global gate.
  // A later peer-limit denial still consumes its global attempt; intentional.
  if (!await consumeWindow(db, 'global-day', 86400000, DAILY_LIMIT, now))
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((86400000 - now % 86400000) / 1000)) };
  if (!await consumeWindow(db, peer, 60000, PEER_MINUTE_LIMIT, now))
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((60000 - now % 60000) / 1000)) };
  return { allowed: true };
}
