# Prime24AI

Production source for https://prime24ai.com/. GitHub Pages serves the root of the `main` branch.

## Inquiry delivery and booking

The homepage and contact page share `app.js`. The approved direct-intake configuration
uses the dedicated Cloudflare Worker at `https://intake.prime24ai.com/api/inquiries`
and a private D1 queue. A successful receipt means the inquiry was stored, not
that an email was sent. Visitors can still open a prefilled email draft, Gmail
draft or copy the message if direct receipt is unconfirmed. No call is required.

The Node/private SQLite service in `intake-server/` is for local preview.
See [Cloudflare setup, operations and rollback](intake-worker/README.md).
Account identifiers, credentials, private records and deployment secrets stay
outside the public repository. Review the private queue daily and review
inactive inquiries for removal after 90 days.

Run `npm test` and `npm run build` with Node 24. For a local test-only preview:

    npm run build
    node intake-server/server.mjs --preview

Open `http://127.0.0.1:4173/contact/` with fictional inputs only. The local
receipt explicitly says nothing was emailed. The `/intake-config.js` preview
override is served only by the loopback test server and never written to the
public build. The optional Chromium browser test is documented in the service
README.

## Product reviews

See [founder standards](AGENTS.md), [Prime24 Mondays and private reporting](docs/product.md) and [Builds and Evaluation](builds/index.html).
