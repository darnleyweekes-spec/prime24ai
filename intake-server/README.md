# Prime24AI direct intake — local Node preview

The public site uses the approved Cloudflare Worker and D1 destination; this
Node server is a local preview and alternative implementation. The direct-intake path accepts a short inquiry, stores
it in a private queue, and returns an opaque receipt. It does **not** send an
email, charge the visitor, arrange a call or perform a customer workflow.
The existing email/Gmail/copy options remain available both before activation
and after any uncertain direct submission.

## Run a local synthetic preview

Use Node 24. From the website checkout:

```sh
npm test
npm run build
node intake-server/server.mjs --preview
```

Open http://127.0.0.1:4173/ or http://127.0.0.1:4173/contact/ and enter
fictional names, addresses under example.test, and dummy workflow descriptions.
The loopback-only preview replaces the static configuration for that
server request only; the button and confirmation explicitly say test only.
No actual email is sent. The default preview database is a new private
temporary directory; set `PRIME24_TEST_DB` to an absolute file in a dedicated
private directory if you want to inspect or delete it yourself.

Optional browser regression (requires Python Playwright and Chromium):

```sh
PRIME24_QA_ARTIFACTS=/private/test-artifacts python3 scripts/test-intake-browser.py
# If needed, set PRIME24_CHROMIUM to the absolute path of an installed Chromium binary.
```

The script tests the real built homepage and contact page against a temporary
local queue. It blocks external requests, simulates a response lost after
storage, exercises email/copy fallbacks without sending mail, and verifies real
database records. Screenshots use synthetic details only. No test artifact
belongs in the site repository.

## Live setup: hold for exact owner approval

Deploy the Node 24 API on a reviewed HTTPS-capable host with **persistent**
private storage; not GitHub Pages, browser storage, a temporary serverless
filesystem, or a public directory. Hosting and owner monitoring must be
confirmed before release; no separate Node service has been provisioned.

1. Establish a restricted API service account, a persistent private volume
   and encrypted backups, and a dedicated directory outside the site tree,
   with mode 0700. Run e.g. the following on that host, after selecting an
   approved location (the path and port below are examples for that host):

   ```sh
   umask 077
   mkdir -p /private/prime24-intake
   chmod 700 /private/prime24-intake
   PRIME24_INTAKE_DB=/private/prime24-intake/inquiries.sqlite \
   PRIME24_ALLOWED_ORIGIN=https://prime24ai.com \
   HOST=127.0.0.1 PORT=8080 node intake-server/server.mjs
   ```

   Terminate TLS at the host's approved reverse proxy and route only
   `/api/inquiries` to the service. Maintain the data volume across restarts.
   HTTPS, monitoring, patching, backup/restore and incident response are host
   responsibilities. Never expose the SQLite files, queue operator CLI or
   an unauthenticated read route publicly. The in-process limiter uses the
   socket peer, not an untrusted forwarded-IP header. For a reverse proxy
   it may conservatively limit the shared peer. Configure documented, trusted
   edge rate limits and monitor abuse before accepting real data. Exact Origin
   checks and honeypots mitigate casual abuse but do not authenticate bots.

2. Confirm how Darnley will review the queue on the private API host. For
   example, an authenticated operator can execute:

   ```sh
   node intake-server/queue.mjs list /private/prime24-intake/inquiries.sqlite
   ```

   This prints private contact data. Do not paste it into a public log, site
   repo, or unapproved automation. There is no email notification or admin
   login in this candidate. Schedule a named review owner and escalation
   procedure before enabling the form; otherwise keep the email-only behavior.

3. Define a retention/access/deletion policy. The operator can apply an
   approved retention period using `node intake-server/queue.mjs purge
   /private/prime24-intake/inquiries.sqlite DAYS`. Review and back up before
   deletion. Restrict local OS access and protect database/WAL backups.
   No automatic deletion to avoid unintended data loss.

4. Test the HTTPS endpoint and queue with dummy data. Verify whether accepted
   records survive restart, repeated submissions stay deduplicated, simulated
   unavailable storage returns 503, and a fake HTTP success without a valid
   receipt never clears form values. Confirm both homepage and contact page
   from mobile and desktop and verify the owner actually finds the test
   reference. Review privacy language and operating capacity.

5. Only after the endpoint and destination are approved and verified, change
   `intake-config.js` from disabled to `{endpoint: "actual approved HTTPS URL",
   mode: "production"}` using the exact confirmed URL of the deployed
   `/api/inquiries` endpoint. Do not use a guessed domain or any secret in the
   browser configuration. The production receipt is explicitly labeled stored
   for human review, not an email delivery receipt.

6. Require version-specific release approval, test the actual revision and
   deploy the static configuration through the existing GitHub Pages process.
   Check the live pages and real receipt destination with agreed dummy data.
   Do not infer customer interest or conversion results from tests.

## Contracts and failure handling

Server accepts only six known string fields as bounded UTF-8 JSON: name,
email, business, message, the empty honeypot, and UUID idempotency key. No
attachment or payment data. Field length, email shape, request size, supported
content type, origin, honeypot and per-peer rate are checked before storage.
The private queue uses a full-synchronous SQLite transaction with a unique
request key, a content fingerprint and 24-hour exact-content deduplication to
handle an uncertain retry (even after refreshing the page). A changed request
with a reused key is rejected. The returned receipt is issued only after
commit. The UI requires matching state, mode, reference and timestamp; an
uncertain or failed result leaves all entries and the same retry key available.
The UI does not claim that an email was sent; analytics counts only verified
production references without including submitted personal data.

Rate limits and validation are baseline protections; do not treat them as a
complete production spam, security, or compliance assessment. Infrastructure
hardening, TLS, multi-instance traffic architecture (this is a single writable
SQLite instance), load testing, monitoring, authenticated queue access and
backup restore are release gates. No production secret belongs in these files.

## Rollback

Set the public config back to disabled and verify the email fallback before
stopping intake traffic. Preserve and privately reconcile any accepted
inquiries until the owner confirms handling and retention obligations. Do not
discard the queue or delete records as part of a code rollback. Restore the
prior approved site revision/patch through reviewed version control.

## Cloudflare option (review candidate)

For an existing Cloudflare Free account and verified capacity, see
[the Worker + D1 candidate](../intake-worker/README.md). The same form receipt
contract is used; any future production configuration change requires an
approved service and owner-reviewed destination have passed all release gates.
