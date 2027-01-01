# Prime24AI

Production source for https://prime24ai.com/. GitHub Pages serves the root of the `main` branch.

## Inquiry delivery and booking

The homepage and contact page share the contact behavior in `app.js`. The contact flow uses the existing email draft until an intake endpoint is configured.

- Set `inquiryEndpoint` to an approved HTTPS form endpoint after confirming where submissions go. It must accept multipart POST requests from the site, validate inputs server-side, reject spam including the `_gotcha` field, and return a successful HTTP status with JSON `{"ok":true}` only after accepting the inquiry. Use a public endpoint URL and keep any credentials on the server.
- Set `bookingUrl` to the verified public scheduling link for pilot fit calls. The link appears beside the form once configured.
- Before activation, submit a test request through both pages and verify receipt at the destination, the on-page confirmation, and the booking link. Failed requests should leave the original entries available and show the email fallback.

Run `npm run build` to check the static build.

## Product reviews

See [founder standards](AGENTS.md), [Prime24 Mondays and private reporting](docs/product.md) and [Builds and Evaluation](builds/index.html).
