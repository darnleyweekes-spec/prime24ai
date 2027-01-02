import test from 'node:test';
import assert from 'node:assert/strict';
import { privatePeerBucket } from './d1-store.mjs';
import worker from './worker.mjs';

const origin = 'https://prime24ai.com';
const data = () => ({ name:'Synthetic', email:'test@example.test', business:'Fictional', message:'A synthetic workflow inquiry for testing only.', _gotcha:'', idempotency_key:crypto.randomUUID() });
const request = (url = 'https://api.example.test/api/inquiries', options = {}) => new Request(url, {
  method:'POST', headers:{ Origin:origin, 'Content-Type':'application/json', 'CF-Connecting-IP':'192.0.2.1' },
  body:JSON.stringify(data()), ...options,
});
const env = { INTAKE_MODE:'production', ALLOWED_ORIGIN:origin, RATE_KEY_SECRET:'synthetic-local-test-not-a-secret-at-all' };

test('missing or invalid configuration and disallowed origins fail closed', async () => {
  for (const configuration of [{}, {...env, ALLOWED_ORIGIN:'https://other.example'}, {...env, INTAKE_MODE:'preview'}]) {
    const response = await worker.fetch(request(), configuration);
    assert.equal(response.status, 503); assert.equal((await response.json()).ok, false);
  }
  const response = await worker.fetch(request(undefined, {headers:{Origin:'https://other.example','Content-Type':'application/json'}}), env);
  assert.equal(response.status, 403); assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});

test('missing edge identity or missing secret never reaches database', async () => {
  const db = { prepare() { assert.fail('DB must not be called'); } };
  const headerMissing = await worker.fetch(request(undefined, {headers:{Origin:origin, 'Content-Type':'application/json'}}), {...env, DB:db});
  assert.equal(headerMissing.status, 503);
  const secretMissing = await worker.fetch(request(), {...env, DB:db, RATE_KEY_SECRET:undefined});
  assert.equal(secretMissing.status, 503);
});

test('D1 malformed rate or commit receipt cannot become success', async () => {
  function dbWith(rate, batch) {
    return { prepare() { return { bind() { return this; }, async all() { return rate; } }; },
      async batch() { return batch; } };
  }
  const invalidRate = await worker.fetch(request(), {...env, DB:dbWith({success:true, results:[{hits:0}]}, [])});
  assert.equal(invalidRate.status, 503);
  const rateOk = {success:true, results:[{hits:1}]};
  for (const malformed of [[], [{success:true},{success:false},{success:true,results:[]}],
    [{success:true},{success:true},{success:true,results:[]}],
    [{success:true},{success:true},{success:true,results:[{fingerprint:'incorrect',receipt_id:'fake'}]}]]) {
    const response = await worker.fetch(request(), {...env, DB:dbWith(rateOk, malformed)});
    assert.ok([409,503].includes(response.status));
    assert.equal((await response.json()).ok, false);
  }
});

test('HMAC bucket contains no raw IP and changes for different secrets', async () => {
  const one = await privatePeerBucket('192.0.2.1', env.RATE_KEY_SECRET);
  assert.match(one, /^peer:[a-f0-9]{64}$/);
  assert.equal(one, await privatePeerBucket('192.0.2.1', env.RATE_KEY_SECRET));
  assert.notEqual(one, await privatePeerBucket('192.0.2.1', env.RATE_KEY_SECRET + 'different'));
});
