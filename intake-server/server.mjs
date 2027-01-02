import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, chmodSync, realpathSync, statSync, lstatSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, relative, extname, join, sep } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';
import { MAX_BODY, DEDUPE_MS, IntakeError, validatePayload, storedReceipt } from './contract.mjs';
export { validatePayload } from './contract.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function inside(path, directory) {
  const rel = relative(directory, path);
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel));
}

// Production queue must be outside the public site/deployment source tree.
export function openIntakeStore(path) {
  if (!isAbsolute(path)) throw new Error('A private absolute database path is required');
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const actualDirectory = realpathSync(directory);
  if (inside(resolve(actualDirectory, path.split(sep).at(-1)), realpathSync(PROJECT_ROOT)))
    throw new Error('Do not store inquiries in the website source or build directory');
  // The directory is intended to be dedicated to this queue. Never broaden permissions.
  if (statSync(actualDirectory).mode & 0o077) throw new Error('Use a dedicated private directory (mode 0700)');
  const databasePath = resolve(actualDirectory, path.split(sep).at(-1));
  try { if (!lstatSync(databasePath).isFile()) throw new Error('Use a regular private database file'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const db = new DatabaseSync(databasePath);
  chmodSync(databasePath, 0o600);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS inquiries (
      receipt_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
      accepted_at TEXT NOT NULL, accepted_ms INTEGER NOT NULL, payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS inquiries_fingerprint ON inquiries(fingerprint, accepted_ms);
    CREATE TABLE IF NOT EXISTS inquiry_keys (
      idempotency_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,
      receipt_id TEXT NOT NULL REFERENCES inquiries(receipt_id) ON DELETE CASCADE
    );
  `);
  return {
    accept(key, payload, now = Date.now()) {
      const payload_json = JSON.stringify(payload);
      const fingerprint = createHash('sha256').update(payload_json).digest('hex');
      db.exec('BEGIN IMMEDIATE');
      try {
        const prior = db.prepare('SELECT k.fingerprint, i.receipt_id, i.accepted_at FROM inquiry_keys k JOIN inquiries i ON i.receipt_id=k.receipt_id WHERE k.idempotency_key=?').get(key);
        if (prior && prior.fingerprint !== fingerprint) throw new IntakeError(409, 'request_key_conflict');
        let receipt = prior;
        if (!receipt) {
          receipt = db.prepare('SELECT receipt_id, accepted_at FROM inquiries WHERE fingerprint=? AND accepted_ms>=? ORDER BY accepted_ms DESC LIMIT 1').get(fingerprint, now - DEDUPE_MS);
          if (!receipt) {
            receipt = { receipt_id: 'P24-' + randomUUID(), accepted_at: new Date(now).toISOString() };
            db.prepare('INSERT INTO inquiries VALUES (?, ?, ?, ?, ?)').run(receipt.receipt_id, fingerprint, receipt.accepted_at, now, payload_json);
          }
          db.prepare('INSERT INTO inquiry_keys VALUES (?, ?, ?)').run(key, fingerprint, receipt.receipt_id);
        }
        db.exec('COMMIT');
        return { receipt_id: receipt.receipt_id, accepted_at: receipt.accepted_at };
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    // Private operator CLI only; never expose via HTTP.
    list() {
      return db.prepare('SELECT receipt_id, accepted_at, payload_json FROM inquiries ORDER BY accepted_ms DESC').all()
        .map(row => ({ receipt_id: row.receipt_id, accepted_at: row.accepted_at, ...JSON.parse(row.payload_json) }));
    },
    removeBefore(epochMs) {
      return db.prepare('DELETE FROM inquiries WHERE accepted_ms<?').run(epochMs).changes;
    },
    close() { db.close(); },
  };
}

function rateLimiter({ limit = 20, windowMs = 60_000, maxKeys = 2000 } = {}) {
  const buckets = new Map();
  return key => {
    const now = Date.now();
    for (const [k, bucket] of buckets) if (bucket.expires <= now) buckets.delete(k);
    const bucket = buckets.get(key);
    if (!bucket) {
      if (buckets.size >= maxKeys) return false;
      buckets.set(key, { count: 1, expires: now + windowMs });
      return true;
    }
    return ++bucket.count <= limit;
  };
}
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(body));
}
async function readJson(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
    throw new IntakeError(415, 'unsupported_content_type');
  const length = Number(req.headers['content-length']);
  if (Number.isFinite(length) && length > MAX_BODY) throw new IntakeError(413, 'body_too_large');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new IntakeError(413, 'body_too_large');
    chunks.push(chunk);
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new IntakeError(400, 'invalid_json'); }
}

export function createInquiryHandler({ store, origin, mode = 'production', rateOptions }) {
  if (!['preview', 'production'].includes(mode)) throw new Error('Invalid API mode');
  if (typeof origin !== 'string' || new URL(origin).origin !== origin ||
    (mode === 'production' && origin !== 'https://prime24ai.com')) throw new Error('Configure the exact approved site origin');
  const allowed = rateLimiter(rateOptions);
  return async (req, res) => {
    const sendError = (code, error) => json(res, code, { ok: false, error });
    // CORS is not bot authentication. The rate limit and honeypot remain mandatory.
    res.setHeader('Vary', 'Origin');
    if (req.headers.origin !== origin) return sendError(403, 'origin_denied');
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      if (req.headers['access-control-request-method'] !== 'POST') return sendError(405, 'method_not_allowed');
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Max-Age': '300' });
      return res.end();
    }
    if (req.method !== 'POST') return sendError(405, 'method_not_allowed');
    if (!allowed(req.socket.remoteAddress || 'unknown')) {
      res.setHeader('Retry-After', '60');
      return sendError(429, 'try_later');
    }
    try {
      const { idempotency_key, payload } = validatePayload(await readJson(req));
      // accept() returns only after committing the durable transaction; no fake acknowledgement.
      const receipt = store.accept(idempotency_key, payload);
      return json(res, 200, storedReceipt(receipt, mode));
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      if (error instanceof IntakeError) return sendError(error.status, error.code);
      // Never log request data or return internal error/SQL details.
      console.error('Intake storage unavailable');
      return sendError(503, 'receipt_unconfirmed');
    }
  };
}

const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.mp4':'video/mp4',
  '.txt':'text/plain; charset=utf-8', '.md':'text/plain; charset=utf-8' };
export function createIntakeServer({ store, origin, mode = 'production', previewDir, rateOptions, previewApiHandler }) {
  if ((previewDir || previewApiHandler) && mode !== 'preview') throw new Error('Production API must not serve site files or override the handler');
  const intake = previewApiHandler || createInquiryHandler({ store, origin, mode, rateOptions });
  const server = createServer(async (req, res) => {
    if (req.url === '/api/inquiries') return intake(req, res);
    if (!previewDir || req.method !== 'GET') return json(res, 404, { ok: false, error: 'not_found' });
    try {
      const pathname = decodeURIComponent(new URL(req.url, origin).pathname);
      if (pathname === '/intake-config.js') {
        res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
        return res.end("window.Prime24IntakeConfig = Object.freeze({endpoint:'/api/inquiries',mode:'preview'});");
      }
      const root = await realpath(previewDir);
      const file = await realpath(resolve(root, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : '')));
      if (!inside(file, root) || !MIME[extname(file)]) return json(res, 404, { ok: false, error: 'not_found' });
      res.writeHead(200, { 'Content-Type': MIME[extname(file)], 'Cache-Control': 'no-store' });
      res.end(await readFile(file));
    } catch {
      if (!res.headersSent) json(res, 404, { ok: false, error: 'not_found' });
      else res.end();
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.umask(0o077);
  const preview = process.argv.includes('--preview');
  const port = Number(process.env.PORT || (preview ? 4173 : 8080));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  const origin = preview ? `http://127.0.0.1:${port}` : process.env.PRIME24_ALLOWED_ORIGIN;
  const path = preview
    ? process.env.PRIME24_TEST_DB || join(mkdtempSync(join(tmpdir(), 'prime24-intake-preview-')), 'inquiries.sqlite')
    : process.env.PRIME24_INTAKE_DB;
  if (!path) throw new Error('Configure a private persistent PRIME24_INTAKE_DB before startup');
  const store = openIntakeStore(path);
  const server = createIntakeServer({ store, origin, mode: preview ? 'preview' : 'production',
    previewDir: preview ? resolve(PROJECT_ROOT, 'dist') : undefined });
  server.listen(port, preview ? '127.0.0.1' : (process.env.HOST || '127.0.0.1'), () => {
    console.log(preview ? `Preview ready: ${origin}/contact/ (synthetic test data only)` : 'Inquiry API listening');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => store.close()));
}
