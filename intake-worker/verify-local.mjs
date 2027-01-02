// Explicit, offline integration rehearsal. Requires Miniflare 5.20261217.1 locally.
// Set PRIME24_MINIFLARE_MODULE to an absolute module path if installed outside the repo.
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { Readable } from 'node:stream';
import { consumeWindow, DAILY_LIMIT } from './d1-store.mjs';
import { createIntakeServer } from '../intake-server/server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await mkdtemp(join(tmpdir(), 'prime24-d1-emulator-'));
const load = (name, variable) => import(process.env[variable] ? pathToFileURL(resolve(process.env[variable])).href : name);
const { Miniflare, convertV4MiniflareOptions } = await load('miniflare', 'PRIME24_MINIFLARE_MODULE');
const modules = await Promise.all(['intake-worker/worker.mjs','intake-worker/d1-store.mjs','intake-server/contract.mjs']
  .map(async path => ({ type:'ESModule', path, contents:await readFile(resolve(root,path),'utf8') })));
const dbId = crypto.randomUUID(); // Ephemeral emulator namespace only; never a Cloudflare resource ID.
const localPort = await new Promise((resolve,reject) => {
  const listener = createServer();
  listener.on('error',reject);
  listener.listen(0,'127.0.0.1',() => {
    const port = listener.address().port;
    listener.close(() => resolve(port));
  });
});
const origin = `http://127.0.0.1:${localPort}`;
const url = origin + '/api/inquiries';
let mf, db, server;
function sample(suffix = 'same') {
  return { name:'Synthetic ' + suffix,email:suffix+'@example.test',business:'Fictional business',
    message:'Our synthetic intake workflow needs a clear owner and next step.',_gotcha:'',idempotency_key:crypto.randomUUID() };
}
async function start() {
  mf = new Miniflare({ ...convertV4MiniflareOptions({
    modulesRoot:root,modules,compatibilityDate:'2026-12-01',
    bindings:{INTAKE_MODE:'preview',ALLOWED_ORIGIN:origin},d1Databases:{DB:dbId},
  }), resourcePersistencePath:temporary });
  db = await mf.getD1Database('DB');
}
async function count() { return (await db.prepare('SELECT COUNT(*) AS count FROM inquiries').first()).count; }
async function resetRates() { await db.prepare('DELETE FROM rate_windows').run(); }
async function post(payload, headers = {}) {
  const response = await mf.dispatchFetch(url, { method:'POST', headers:{Origin:origin,'Content-Type':'application/json',...headers},
    body:typeof payload==='string'?payload:JSON.stringify(payload) });
  return { status:response.status, body:await response.json(), headers:response.headers };
}
try {
  await start();
  const schema = await readFile(resolve(root,'intake-worker/schema.sql'),'utf8');
  await db.batch(schema.split(';').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
  const original = sample();
  const duplicates = await Promise.all([post(original), post(original),
    post({...original,idempotency_key:crypto.randomUUID()}), post({...original,idempotency_key:crypto.randomUUID()})]);
  assert.equal(await count(),1);
  for(const item of duplicates) { assert.equal(item.status,200); assert.deepEqual(item.body,duplicates[0].body); }
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM inquiry_keys').first()).count,3);
  const saved=duplicates[0].body;
  assert.equal(saved.mode,'preview');
  assert.equal((await post({...original,message:'A different synthetic request for the same key.'})).status,409);
  assert.equal(await count(),1);
  assert.equal((await post(sample('distinct'))).status,200);
  assert.equal(await count(),2);
  const rate=(await post(sample('blocked')));
  assert.equal(rate.status,429); assert.equal(rate.body.ok,false);
  assert.equal(await count(),2);
  console.log('PASS real D1 concurrent same-key/same-content dedupe, key conflict, distinct receipt and peer cap');

  await mf.dispose(); mf=undefined;
  await start();
  assert.equal(await count(),2);
  // The restart retains the accepted row, alias and persistent rate window.
  assert.equal((await db.prepare('SELECT receipt_id FROM inquiry_keys WHERE idempotency_key=?').bind(original.idempotency_key).first()).receipt_id,saved.receipt_id);
  assert.equal((await db.prepare("SELECT hits FROM rate_windows WHERE bucket='peer:local-preview'").first()).hits,6);
  await resetRates();
  assert.deepEqual((await post(original)).body,saved);
  assert.equal(await count(),2);
  console.log('PASS emulator restart retains D1 rows and rate state; retry returns original receipt');

  await resetRates();
  for (const [payload,expected] of [
    [{...sample(),name:' '},400],[{...sample(),email:'broken'},400],[{...sample(),_gotcha:'bot'},400],
    [{...sample(),message:'x'.repeat(3001)},400],[{...sample(),message:'x'.repeat(22*1024)},413],['{fake',400],
  ]) assert.equal((await post(payload)).status,expected);
  assert.equal((await post(sample(),{Origin:'https://other.example'})).status,403);
  assert.equal((await post(sample(),{'Content-Type':'text/plain'})).status,415);
  const options=await mf.dispatchFetch(url,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST'}});
  assert.equal(options.status,204); assert.equal(options.headers.get('Access-Control-Allow-Origin'),origin);
  assert.equal((await mf.dispatchFetch(url,{headers:{Origin:origin}})).status,405);
  assert.equal((await mf.dispatchFetch(origin+'/queue')).status,404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM rate_windows').first()).count,0);
  assert.equal(await count(),2);
  console.log('PASS real Worker validation, size/honeypot/origin/method/preflight and no public queue route');

  // Force the second statement of the real D1 batch to fail after its first insertion.
  await db.prepare("CREATE TRIGGER synthetic_abort BEFORE INSERT ON inquiry_keys BEGIN SELECT RAISE(ABORT,'synthetic test only'); END").run();
  const failed=sample('transaction-failure');
  const failure=await post(failed);
  assert.equal(failure.status,503); assert.equal(failure.body.ok,false);
  assert.equal(await count(),2,'Failed alias insertion must roll back intake insertion');
  await db.prepare('DROP TRIGGER synthetic_abort').run();
  const recovered=await post(failed);
  assert.equal(recovered.status,200); assert.equal(await count(),3);
  console.log('PASS genuine D1 batch rollback: forced second-statement failure yields 503 and no orphan; retry recovers');

  const now=Date.now();
  const reservations=await Promise.all(Array.from({length:20},()=>consumeWindow(db,'synthetic-concurrency',60000,3,now)));
  assert.equal(reservations.filter(Boolean).length,3);
  assert.equal(await consumeWindow(db,'synthetic-concurrency',60000,3,now+60000),true);
  assert.equal(await consumeWindow(db,'synthetic-concurrency',60000,3,now),false);
  await resetRates();
  await db.prepare('INSERT INTO rate_windows VALUES (?, ?, ?)').bind('global-day',Math.floor(now/86400000)*86400000,DAILY_LIMIT).run();
  const daily=await post(sample('daily-denied'));
  assert.equal(daily.status,429); assert.ok(Number(daily.headers.get('Retry-After'))>0);
  assert.equal(await count(),3);
  assert.equal((await db.prepare("SELECT COUNT(*) AS count FROM rate_windows WHERE bucket LIKE 'peer:%'").first()).count,0);
  console.log('PASS real D1 concurrent atomic counter/reset and configured daily hard cap');

  const prePurge=await count();
  const purge=await db.prepare('DELETE FROM inquiries WHERE receipt_id=?').bind(saved.receipt_id).run();
  assert.equal(purge.success,true); assert.equal(await count(),prePurge-1);
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM inquiry_keys WHERE receipt_id=?').bind(saved.receipt_id).first()).count,0);
  console.log('PASS D1 deletion cascades idempotency aliases; no public read/delete API');

  if (process.env.PRIME24_CHROMIUM) {
    await resetRates();
    const before=await count();
    server=createIntakeServer({origin,mode:'preview',previewDir:resolve(root,'dist'),
      previewApiHandler:async (req,res) => {
        try {
          const reply=await mf.dispatchFetch(url,{method:req.method,headers:req.headers,
            ...(req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{})});
          res.writeHead(reply.status,Object.fromEntries(reply.headers));
          res.end(Buffer.from(await reply.arrayBuffer()));
        }catch { res.writeHead(502,{'Content-Type':'application/json'});res.end('{"ok":false}'); }
      }});
    await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(localPort,'127.0.0.1',resolve);});
    const {chromium}=await load('playwright','PRIME24_PLAYWRIGHT_MODULE');
    const browser=await chromium.launch({executablePath:process.env.PRIME24_CHROMIUM,headless:true,args:['--no-sandbox']});
    try {
      for(const [pagePath,viewport,suffix] of [['/',{width:1440,height:900},'browser-desktop'],['/contact/',{width:390,height:844},'browser-mobile']]) {
        const context=await browser.newContext({viewport,isMobile:suffix.endsWith('mobile')});
        await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
        const page=await context.newPage(); const errors=[];
        page.on('pageerror',e=>errors.push(String(e)));
        await page.goto(origin+pagePath);
        const form=page.locator('#inquiry-form');
        const button=form.getByRole('button',{name:'Submit test inquiry'});
        const values=sample(suffix);
        for(const key of ['name','email','business','message']) await form.locator(`[name="${key}"]`).fill(values[key]);
        await button.click();
        await form.locator('#form-status').filter({hasText:'Test inquiry stored locally. Nothing was emailed.'}).waitFor();
        assert.equal(await form.locator('[name=name]').inputValue(),'');
        assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
        assert.deepEqual(errors,[]);
        if(process.env.PRIME24_QA_ARTIFACTS) {
          const { mkdir }=await import('node:fs/promises');await mkdir(process.env.PRIME24_QA_ARTIFACTS,{recursive:true});
          await form.screenshot({path:join(process.env.PRIME24_QA_ARTIFACTS,`Cloudflare-D1-${suffix}.png`)});
        }
        await context.close();
      }
      assert.equal(await count(),before+2);
      console.log('PASS real built desktop/homepage and mobile/contact → local Worker → D1 stored receipt; no external traffic');
    } finally { await browser.close(); }
  } else console.log('SKIP browser: set PRIME24_CHROMIUM and install Playwright to run built-site local Worker path');
} finally {
  if(server) await new Promise(resolve=>server.close(resolve));
  if(mf) await mf.dispose();
  await rm(temporary,{recursive:true,force:true});
}
