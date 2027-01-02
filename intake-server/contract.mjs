export const MAX_BODY = 20 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FIELDS = ['name', 'email', 'business', 'message', '_gotcha', 'idempotency_key'];
export const DEDUPE_MS = 24 * 60 * 60 * 1000;
export class IntakeError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
export function validatePayload(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== FIELDS.length || FIELDS.some(key => typeof input[key] !== 'string'))
    throw new IntakeError(400, 'invalid_fields');
  const { name, email, business, message, _gotcha, idempotency_key } = Object.fromEntries(
    FIELDS.map(key => [key, input[key].trim()])
  );
  if (_gotcha) throw new IntakeError(400, 'intake_rejected');
  if (!UUID.test(idempotency_key)) throw new IntakeError(400, 'invalid_request_key');
  if (!name || name.length > 100 || business.length > 120 || email.length > 254
    || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)
    || message.length < 20 || message.length > 3000
    || /[\x00-\x1f\x7f]/.test(name + email + business)
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message))
    throw new IntakeError(400, 'invalid_fields');
  return { idempotency_key, payload: { name, email: email.toLowerCase(), business, message } };
}

// Both storage backends must return the same minimal receipt, and never an unchecked success.
export function storedReceipt(receipt, mode) {
  if (!receipt || typeof receipt.receipt_id !== 'string' || !receipt.receipt_id.startsWith('P24-')
    || !UUID.test(receipt.receipt_id.slice(4)) || typeof receipt.accepted_at !== 'string'
    || Number.isNaN(Date.parse(receipt.accepted_at))) throw new Error('Invalid storage receipt');
  return { ok: true, state: 'stored', mode, receipt_id: receipt.receipt_id, accepted_at: receipt.accepted_at };
}
