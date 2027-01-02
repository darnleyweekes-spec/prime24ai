# Prime24AI Cloudflare Worker + D1 direct intake

This is an alternative backend for the already tested GitHub Pages intake
candidate. The Node + private SQLite preview remains unchanged as the
development fallback. The Worker exposes only `POST /api/inquiries` and its
CORS preflight. It uses the same field validation and accepted-receipt contract.
The approved dedicated backend was configured and tested on Cloudflare’s Free
plan on 2 January 2027 UTC. The website configuration uses the verified HTTPS
endpoint. The following checklist is retained for future deployments and rollback.
The example configuration remains intentionally nondeployable; do not use it as-is.

## Why Cloudflare

The account already uses Cloudflare for Prime24AI-related domains. A dedicated
Worker and D1 database, **if the existing account is on the free plans and has
capacity**, may avoid paying for a separate persistent Node host. Review the
account's actual entitlements and remaining usage before provisioning:
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).
Do not upgrade, enable paid add-ons, or provision resources without approval.
The published free allowances are limits, not a guarantee of indefinite zero
cost or availability.

## Validation and durable acceptance

- The shared contract in `intake-server/contract.mjs` enforces six known string
  fields, length and formatting, empty honeypot, and an opaque UUID request key.
  The Worker checks Content-Type, bounds streamed UTF-8 JSON at 20 KiB,
  allows the exact production Origin and HTTPS, and denies arbitrary paths.
- D1 `batch()` executes the conditional inquiry insertion, alias insertion and
  receipt read together. It is one atomic transaction according to
  [D1's Workers API](https://developers.cloudflare.com/d1/worker-api/d1-database/).
  No manual BEGIN/COMMIT or cross-request read/modify/write is used. A conflicting
  request key, exact-content duplicate within 24 hours, and retry after a lost
  response are handled by the same SQL transaction. The receipt is returned
  only after the batch resolves and the result is checked. Storage errors or
  ambiguous responses return 503 and preserve the client's entries/retry key.
  No email, payment, or other external action is executed.
- Persistent, atomic D1 rate buckets enforce at most 250 valid submission
  attempts per UTC day globally, and six per minute per pseudonymous peer.
  The daily reservation occurs first; a denied peer still consumes the global
  attempt. This intentionally caps inquiry insert/update volume far below a
  high-volume workload. Other D1/Workers activity, indexes, retries, rejected
  requests, and malicious traffic still use quota. Do not claim guaranteed
  free usage.
- Production derives the peer key from the Cloudflare-delivered
  `CF-Connecting-IP` header, HMAC'd with a private 32+ character secret.
  Never use arbitrary forwarded headers or expose/store the raw IP.
  Missing identity or secret fails closed. Cloudflare documents trust
  nuances for Worker subrequests:
  [HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/).
  Release only on a reviewed direct edge route; do not permit untrusted Worker
  proxy paths, transformed/missing client IP, or arbitrary request routing.

CORS and the honeypot are not bot authentication. Distributed abuse can deplete
the shared attempt cap or platform quota and deny legitimate submissions. The
existing email fallback is a necessary availability path. Before enabling
production, configure and test an account-supported edge abuse rule/appropriate
challenge or equivalent **on the existing free tier** (if available), confirm
scope and rate budget, monitor platform quota and keep the fallback. If this
cannot be configured at no additional cost, hold the direct form rather than
upgrade automatically. No hidden CAPTCHA or challenge is included here.

## Run local integration tests (never touch the account)

Use Node 24. At the site root:

```sh
npm test
npm run build
```

For real local Miniflare/workerd D1 testing, install the reviewed emulator
into a temporary separate directory, not the production site's dependencies:

```sh
D1_TEST_DIR="$(mktemp -d)"
npm install --prefix "$D1_TEST_DIR" --no-save --ignore-scripts --no-audit --no-fund miniflare@5.20261217.1
PRIME24_MINIFLARE_MODULE="$D1_TEST_DIR/node_modules/miniflare/dist/src/index.js" \
  node intake-worker/verify-local.mjs
```

The local synthetic database is created inside a temporary directory and
disposed after testing. Its randomly generated namespace is not a Cloudflare
database ID. No account credentials, remote bindings or `--remote` commands
are used. The test executes actual D1 SQL in workerd, including concurrent
transactional dedupe, persisted emulator restart, conflict, forced rollback
after an insertion, malformed/oversized inputs, rate concurrency and caps,
retention cascade, and closed public read routes.

Optionally install Playwright  in the temporary test directory and use a
reviewed installed Chromium executable to drive both built site forms through
the local Worker and D1 emulator:

```sh
# Set PRIME24_PLAYWRIGHT_MODULE to the installed Playwright JS module path
# if it is not resolvable normally; set PRIME24_CHROMIUM to Chromium's path.
PRIME24_MINIFLARE_MODULE="$D1_TEST_DIR/node_modules/miniflare/dist/src/index.js" \
PRIME24_PLAYWRIGHT_MODULE=/approved/local/playwright/index.mjs \
PRIME24_CHROMIUM=/approved/local/chromium \
PRIME24_QA_ARTIFACTS=/private/synthetic-test-artifacts \
  node intake-worker/verify-local.mjs
```

The browser proxy binds only to loopback, disables external browser traffic,
uses synthetic evidence and shares the actual local D1 queue. The Worker
preview mode is rejected outside loopback and reports preview receipts only.
None of this exercises a remote Cloudflare account.

## Production release checklist — all items required

**NO-GO until every check is verified:**

1. Confirm the correct account and zone, Workers/D1 free plan, quota and a
   free-tier edge protection option suitable for a public inquiry endpoint.
   Confirm no charges, unwanted upgrade, or changes to existing resources.
2. Choose an approved dedicated database and Worker route on the existing
   domain. Confirm data retention, deletion, privacy notice, transport and
   operator-access policies. Review account permissions. Never put a D1
   database ID, actual secret, customer data, or private export in a public
   source repository unless the owner specifically approves that metadata;
   keep actual deployment config outside this static Pages repository.
3. Only after scoped provisioning approval, create the dedicated database
   through the Cloudflare UI/CLI, apply `schema.sql` to that database with
   the reviewed D1 migration process, and verify schema and foreign keys.
   Do not reuse unrelated existing databases or run migrations against a
   guessed ID. See [official local development guidance](https://developers.cloudflare.com/d1/best-practices/local-development/)
   and [Wrangler D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/).
4. Use `wrangler.toml.example` as a non-deployable template. Fill the
   confirmed D1 name/UUID, approved Worker name and approved route/custom
   domain. Keep `workers_dev=false` and `preview_urls=false` unless separately
   authorized. Set `RATE_KEY_SECRET` through the authenticated secret manager
   (e.g. Wrangler's interactive secret input). Never commit or email the
   secret. Set up the verified direct Cloudflare route and edge protection.
   Use a provider-supported deploy process with a separate private config;
   verify the exact bundle, bindings and plan before any deployment action.
5. With the static website still disabled, test the deployed HTTPS Worker
   using dummy records only: correct/incorrect origins, both form sizes,
   bad input/duplicate/retry/failure, actual persisted row and receipt,
   rate cap, response mode, no public list route, plan usage and fallback.
   Confirm Darnley, not just an automated test, can access the queue through
   the authenticated account.
6. Confirm a named owner (Darnley or authorized operator), daily/in-hours
   review cadence and failure escalation. There is no automated email
   notification in this candidate; a storage receipt is not an inbox
   receipt. Confirm the owner can maintain the queue and respond by email.
7. Only after actual endpoint verification and explicit approval for the exact
   production revision, set the existing static `intake-config.js` endpoint
   to the verified HTTPS route with mode `production`. Publish via the
   existing Pages workflow, test real live routes using approved dummy data,
   and monitor both the exact account's usage and accepted inquiry records.
   Keep email-only fallback if any gate fails.

## Private operations

Use only the D1 dashboard or authenticated CLI for the dedicated database;
there are no public list, read-by-reference, export or delete endpoints.
Example read-only query for the authorized owner to review privately:

```sql
SELECT receipt_id, accepted_at, payload_json
FROM inquiries
ORDER BY accepted_ms DESC
LIMIT 50;
```

The results contain personal data. Restrict account access, do not paste
records into public logs, repo files, shared chats or an unapproved agent.
Monitor Workers errors/429s and D1 read/write usage through the account's
native dashboards. Review queue records daily (or the agreed SLA), record
handling privately, and reconcile unknown outcomes by reference before
contacting a user. No external monitoring integration was provisioned.

Rate peer pseudonyms are operational metadata, not anonymous data. After an
approved retention period, the owner can remove expired peer buckets via an
authenticated database operation such as:

```sql
DELETE FROM rate_windows
WHERE bucket LIKE 'peer:%' AND started_ms < (unixepoch() * 1000 - 86400000);
```

Never purge the global-day bucket mid-window. For inquiries, use an explicitly
approved retention cutoff or receipt deletion against the dedicated database;
deleting an inquiry cascades its request aliases. Review backup/restore and
retention of platform backups separately. Do not schedule deletion without
owner approval.

Rollback: disable static direct intake first and verify email/Gmail/copy, stop
new traffic to the exact reviewed Worker route, preserve and reconcile already
accepted private records, then restore the prior approved revision. Do not
delete the database as a rollback. No live deployment or irreversible operation
is performed by these files.
