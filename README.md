# DocCraft Studio

A free, browser-based generator for invoices, quotes, and simple freelance contracts. Documents are drafted and stored locally in the browser, previewed live, and exported as clean HTML or PDF.

- **Live site:** https://doccraft-studio-3ta.pages.dev/
- **Legal:** [Privacy Policy](https://doccraft-studio-3ta.pages.dev/privacy-policy) · [Terms of Use](https://doccraft-studio-3ta.pages.dev/terms-of-use)

## Features

- Three document types — invoice, quote, and simple freelance contract — with live preview.
- Multiple currencies (including zero-decimal currencies), tax and discount calculations, payment notes, and line items.
- Free document style plus optional **Pro** features: the Executive Pro style and reusable saved issuer/client profiles.
- Exports: standalone HTML download, Print / Save as PDF through the browser dialog, and copy-summary.
- No sign-up, no analytics, and no document data sent to a server. Local storage keeps documents and profiles on the device.
- Pro passes (24 hours, 7 days, lifetime) are paid through QvaPay and activated with a server-verified license code.

## How it works

| Layer | Responsibility |
| --- | --- |
| `index.html`, `src/`, `styles/`, `data/`, `utils/` | Browser app. No build step: native ES modules and plain CSS. |
| `functions/api/create-checkout.js` | Creates a pending order in Cloudflare KV and a QvaPay invoice. |
| `functions/api/qvapay-webhook.js` | Verifies paid transactions with QvaPay and issues license codes. |
| `functions/api/verify-license.js` | Checks a license code's validity, plan, and expiry for activation. |
| Cloudflare KV (`LICENSES_KV`) | Stores pending orders (7-day TTL), license records, and transaction mappings. |

Security notes:

- Strict Content Security Policy and security headers are defined in `_headers` (no inline scripts or styles, no external fonts or scripts).
- Checkout prices and currency come from server environment variables, not the browser.
- Webhook requests are verified against QvaPay's API and checked for merchant, currency, amount, and order match; issuance is idempotent per transaction.
- The in-Worker rate limiter is a first layer only; configure WAF rate limiting rules for the API routes in production.

See `SECURITY.md` for the full security model and `DEPLOY_QVAPAY.md` for the QvaPay/Cloudflare setup.

## Project structure

```text
index.html                  App page and Pro dialog
privacy-policy.html         Privacy Policy (served at /privacy-policy)
terms-of-use.html           Terms of Use (served at /terms-of-use)
styles/                     App, document template, and legal page styles
src/main.js                 App UI logic and Pro activation flow
src/state/store.js          State persistence
data/                       Example document, migrations, Pro config
utils/                      Rendering, validation, money, dates, storage helpers
functions/                  Cloudflare Pages Functions (API)
tests/                      Node test suite (renderer, state, functions, license flow)
assets/, favicon.ico        Icons and web manifest assets
assets/og-image.png         Social sharing image (1200×630)
robots.txt, sitemap.xml     Crawler metadata
_headers                    Cache and security headers
wrangler.toml               Pages project and KV binding configuration
```

## Local development

Requirements: Node.js 20+ (for tests) and any static file server for the frontend.

```shell
# Run the test suite
npm test
```

To preview the site locally with the same routing and Functions runtime as production, use Wrangler Pages Dev:

```shell
npx wrangler pages dev .
# open http://127.0.0.1:8788/
```

A plain static server (for example `python -m http.server 8000`) can preview the app at `/`, but it does not resolve the clean legal URLs (`/privacy-policy`, `/terms-of-use`), so use the `.html` files directly in that case.

> The API routes (`/api/*`) are Cloudflare Pages Functions and need the Wrangler runtime or a deployment. Follow `DEPLOY_QVAPAY.md` for the Cloudflare setup and secrets.

## Configuration (Cloudflare Pages)

Configure these in **Pages project → Settings → Variables and Secrets** for Production (never commit secrets):

| Variable | Purpose |
| --- | --- |
| `QVAPAY_APP_ID` | QvaPay merchant application ID (secret) |
| `QVAPAY_APP_SECRET` | QvaPay merchant secret (secret); also signs license codes |
| `QVAPAY_WEBHOOK_URL` | `https://doccraft-studio-3ta.pages.dev/api/qvapay-webhook` — must match the URL registered in QvaPay |
| `QVAPAY_PRICE_24H` | Price in USD for the 24-hour pass |
| `QVAPAY_PRICE_7D` | Price in USD for the 7-day pass |
| `QVAPAY_PRICE_LIFETIME` | Price in USD for the lifetime pass |

Prices must be decimal strings between `0.01` and `100000`; a `0.00` price is rejected and makes checkout return HTTP 503. Bind the KV namespace as `LICENSES_KV` (see `wrangler.toml`). All prices are treated as USD.

## Testing

`npm test` runs the Node test suite with no external dependencies:

- `tests/document-renderer.test.js` — document rendering, escaping, and export output.
- `tests/state.test.js` — storage limits, migrations, profiles, and Pro gating.
- `tests/functions.test.js` — API validation, security checks, and rate limiting.
- `tests/license-flow.test.js` — end-to-end flow with a mocked QvaPay: checkout → paid webhook → license code → verification for every pass, plus the `0.00` price rejection.

## Deployment

The site is deployed with **Cloudflare Pages** from the `main` branch. Every push to `main` triggers a new deployment. Before going live or after changing payment settings, follow the checklist in `SHORT_SMOKE_TEST.md` and verify the webhook URL matches the QvaPay merchant panel.

## License and legal

DocCraft Studio is operated by **Dario Mora Hernández** (Cuba). For questions about these documents or the service, see the [Terms of Use](https://doccraft-studio-3ta.pages.dev/terms-of-use) or contact `dario5045a@gmail.com`.
