import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIntakeServer, openIntakeStore } from './server.mjs';

const origin = 'https://prime24ai.com';
const sample = () => ({ name: 'Synthetic User', email: 'test@example.test', business: 'Example',
  message: 'We need a test workflow to route incoming requests.', _gotcha: '', idempotency_key: randomUUID() });
async function harness(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'prime24-intake-test-'));
  const path = join(directory, 'test.sqlite');
  const store = options.store || openIntakeStore(path);
  const server = createIntakeServer({ store, origin, rateOptions: options.rateOptions });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close?.();
    await rm(directory, { recursive: true, force: true });
  });
  const endpoint = `http://127.0.0.1:${server.address().port}/api/inquiries`;
  async function post(payload, headers = {}) {
    return fetch(endpoint, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload) });
  }
  return { store, post, endpoint, path };
}

test('accepted receipt is present after SQLite reopen; duplicates and retries keep one record', async t => {
  const { store, post, path } = await harness(t);
  const payload = sample();
  const firstResponse = await post(payload); assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  assert.equal(first.ok, true); assert.equal(first.state, 'stored'); assert.equal(first.mode, 'production');
  assert.match(first.receipt_id, /^P24-[a-f0-9-]{36}$/);
  const reopened = openIntakeStore(path);
  try { assert.equal(reopened.list()[0].receipt_id, first.receipt_id); assert.equal(reopened.list()[0].email, payload.email); }
  finally { reopened.close(); }
  const replies = await Promise.all([post(payload), post({ ...payload, idempotency_key: randomUUID() })]);
  for (const reply of replies) { assert.equal(reply.status, 200); assert.deepEqual(await reply.json(), first); }
  assert.equal(store.list().length, 1);
});

test('changed data using same request key is rejected; a new distinct inquiry is stored', async t => {
  const { store, post } = await harness(t);
  const payload = sample();
  await post(payload);
  const changed = { ...payload, message: 'A different test message with more detail.' };
  const conflict = await post(changed); assert.equal(conflict.status, 409); assert.equal((await conflict.json()).ok, false);
  assert.equal(store.list().length, 1);
  const accepted = await post({ ...changed, idempotency_key: randomUUID() }); assert.equal(accepted.status, 200);
  assert.equal(store.list().length, 2);
});

test('server rejects empty, malformed, oversized, spam, and unexpected input before storage', async t => {
  const { store, post } = await harness(t);
  const payload = sample();
  const cases = [
    [{...payload, name: '  '},400], [{...payload, email:'broken'},400], [{...payload, message:'short'},400],
    [{...payload, name:'a'.repeat(101)},400], [{...payload, message:'a'.repeat(3001)},400],
    [{...payload, message:'x'.repeat(22*1024)},413], [{...payload,_gotcha:'spam'},400],
    [{...payload, idempotency_key:'bad'},400], [{...payload, unrelated:'x'},400],
    ['{bad JSON',400], [{...payload, name:'Bad\nName'},400],
  ];
  for (const [value, code] of cases) {
    const response = await post(value); assert.equal(response.status, code); assert.equal((await response.json()).ok, false);
  }
  assert.equal(store.list().length, 0);
});

test('CORS, content type, and private queue access are restricted', async t => {
  const { store, post, endpoint } = await harness(t);
  let response = await post(sample(), { Origin: 'https://other.example' });
  assert.equal(response.status, 403); assert.equal(response.headers.get('access-control-allow-origin'), null);
  response = await post(sample(), { 'Content-Type': 'text/plain' });
  assert.equal(response.status, 415);
  response = await fetch(endpoint, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method':'POST' } });
  assert.equal(response.status, 204); assert.equal(response.headers.get('access-control-allow-origin'), origin);
  response = await fetch(endpoint, { headers: { Origin: origin } }); assert.equal(response.status, 405);
  response = await fetch(new URL('/queue', endpoint)); assert.equal(response.status, 404);
  assert.equal(store.list().length, 0);
});

test('failed or invalid storage response never acknowledges receipt', async t => {
  for (const store of [{ accept(){throw new Error('disk failure');} },{ accept(){return {ok:true};} }]) {
    const { post } = await harness(t, { store });
    const response = await post(sample()); assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { ok: false, error:'receipt_unconfirmed' });
  }
});

test('rate limit fails closed and does not insert extra inquiries', async t => {
  const { store, post } = await harness(t, { rateOptions: { limit: 1 } });
  assert.equal((await post(sample())).status, 200);
  assert.equal((await post(sample())).status, 429);
  assert.equal(store.list().length, 1);
});

test('purging expired inquiries cascades receipt key aliases', async t => {
  const { store } = await harness(t);
  const { idempotency_key, ...data } = sample(); delete data._gotcha;
  const old = store.accept(idempotency_key, data, Date.now() - 100000);
  assert.equal(store.removeBefore(Date.now()), 1);
  assert.equal(store.list().length, 0);
  const fresh = store.accept(idempotency_key, data);
  assert.notEqual(fresh.receipt_id, old.receipt_id);
});
