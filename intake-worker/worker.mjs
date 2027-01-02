import { MAX_BODY, IntakeError, validatePayload, storedReceipt } from '../intake-server/contract.mjs';
import { acceptInquiry, privatePeerBucket, reserveIntake } from './d1-store.mjs';

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Vary': 'Origin', 'Content-Type': 'application/json; charset=utf-8',
};
const LOCAL = new Set(['127.0.0.1', 'localhost', '[::1]']);
function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...headers } });
}
async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
    throw new IntakeError(415, 'unsupported_content_type');
  const length = request.headers.get('Content-Length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BODY))
    throw new IntakeError(413, 'body_too_large');
  if (!request.body) throw new IntakeError(400, 'invalid_json');
  const reader = request.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) {
        await reader.cancel();
        throw new IntakeError(413, 'body_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)); }
  catch { throw new IntakeError(400, 'invalid_json'); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/inquiries' || url.search)
      return json(404, { ok: false, error: 'not_found' });
    const mode = env.INTAKE_MODE;
    const origin = env.ALLOWED_ORIGIN;
    let originUrl;
    try { originUrl = new URL(origin); } catch { return json(503, { ok: false, error: 'receipt_unconfirmed' }); }
    const modeAllowed = mode === 'production'
      ? url.protocol === 'https:' && origin === 'https://prime24ai.com'
      : mode === 'preview' && LOCAL.has(url.hostname) && LOCAL.has(originUrl.hostname) && originUrl.origin === origin;
    if (!modeAllowed)
      return json(503, { ok: false, error: 'receipt_unconfirmed' });
    if (request.headers.get('Origin') !== origin)
      return json(403, { ok: false, error: 'origin_denied' });
    const cors = { 'Access-Control-Allow-Origin': origin };
    const failure = (status, error, extra = {}) => json(status, { ok: false, error }, { ...cors, ...extra });
    if (request.method === 'OPTIONS') {
      if (request.headers.get('Access-Control-Request-Method') !== 'POST') return failure(405, 'method_not_allowed');
      return new Response(null, { status: 204, headers: {
        ...SECURITY_HEADERS, ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Max-Age': '300',
      } });
    }
    if (request.method !== 'POST') return failure(405, 'method_not_allowed');
    try {
      const { idempotency_key, payload } = validatePayload(await readBody(request));
      // Trust only the Cloudflare-provided header on the reviewed direct edge route.
      // Local-only preview has a fixed synthetic peer and never requires a real secret.
      const ip = request.headers.get('CF-Connecting-IP');
      if (mode === 'production' && (!ip || !/^[0-9a-f:.]{3,45}$/i.test(ip))) throw new Error('Edge client identity unavailable');
      const peer = mode === 'preview' ? 'peer:local-preview' : await privatePeerBucket(ip, env.RATE_KEY_SECRET);
      const rate = await reserveIntake(env.DB, peer);
      if (!rate.allowed) return failure(429, 'try_later', { 'Retry-After': String(rate.retryAfter) });
      const receipt = await acceptInquiry(env.DB, idempotency_key, payload);
      return json(200, storedReceipt(receipt, mode), cors);
    } catch (error) {
      if (error instanceof IntakeError) return failure(error.status, error.code);
      // Never log personal payloads, raw IP, database errors or credentials.
      console.error('Intake receipt unconfirmed');
      return failure(503, 'receipt_unconfirmed');
    }
  },
};
