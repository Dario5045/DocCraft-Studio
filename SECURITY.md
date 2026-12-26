# Security and deployment notes

## Local storage and Pro mode

The app stores document data, saved party profiles, and a local Pro-preview preference in `localStorage`. Browser storage is controlled by the user and same-origin JavaScript; it is not an authentication or entitlement system. The `pro_unlocked` mode can be changed through developer tools or by editing local storage. In this static build, Pro is a UI convenience for local preview and is not evidence that a QvaPay purchase occurred.

Reads check the serialized size before JSON parsing, then validate schema, field types, string lengths, and collection counts. Invalid or corrupt saved data is reported and the in-memory app falls back to its example document. The storage limit is 1,000,000 serialized JavaScript characters; the current model limits line items to 500, clauses and payment milestones to 100 each, deliverables to 100, and profiles to 50.

## QvaPay integration boundary

`data/pro-config.js` is public frontend configuration. It may contain a public checkout URL and its expected host, but must never contain a private API key, merchant secret, webhook secret, or other credential. Checkout URLs must use HTTPS, include no URL credentials, and match the explicitly configured host. The browser return parameter is informational only and never grants Pro.

For production paid access, a trusted server component must create or associate a checkout order with an internal order/account, receive the QvaPay webhook/callback, verify its signature using a secret kept only on the server, and confirm the transaction with QvaPay's trusted API where available. It must validate the merchant, order/transaction identifiers, amount, currency, final paid status, and that the transaction has not already been consumed. Process webhook retries idempotently and persist the entitlement server-side. The client should request entitlement from that trusted service; never accept `localStorage`, a URL return parameter, or a frontend-supplied "paid" flag as proof. Follow QvaPay's current API documentation for the exact signature and transaction verification procedure.

## API hardening (Pages Functions)

- **Webhook verification** (`functions/api/qvapay-webhook.js`): the webhook body is untrusted; every notification is verified against QvaPay's transaction API using the server-only app credentials. The handler requires a valid transaction UUID, `status: "paid"`, a matching UUID (case-insensitive), a matching pending order (`remote_id`), the exact amount and **currency** (orders store `currency: "USD"`, matching `functions/_lib/qvapay.js`), and rejects transactions whose `app_id`/`appId` is present and differs from `QVAPAY_APP_ID`. Retries are idempotent and short-circuit before calling QvaPay once the license and `transaction:*` record exist. Pending orders created before the currency field existed are rejected (fail closed); ask the buyer to start a new checkout.
- **Checkout** (`functions/api/create-checkout.js`): plan prices come only from server environment variables, cross-site browser requests (`Origin`/`Sec-Fetch-Site`) are rejected, and the returned QvaPay URL must be HTTPS on `qvapay.com`/`www.qvapay.com` with no credentials and no custom port.
- **Rate limiting** (`functions/_lib/rate-limit.js`): per-IP fixed-window limits are applied to `create-checkout` (10/min), `verify-license` (30/min) and `qvapay-webhook` (60/min), returning HTTP 429 with `Retry-After`. This limiter is best-effort per Worker isolate; for production, also add Cloudflare WAF rate limiting rules (or a Durable Object/KV-backed limiter) for the `/api/*` paths.
- **Request bodies** (`functions/_lib/http.js`): all API routes require `application/json`, reject negative/non-integer `Content-Length`, and enforce the 16 KiB limit while streaming the body, so a missing or dishonest `Content-Length` cannot bypass it.
- **Automated tests**: `tests/functions.test.js` covers these controls with mocked KV and QvaPay `fetch` responses (`npm test`).

## Static hosting response headers

The root `_headers` file uses the static-hosting header format supported by Cloudflare Pages (and Netlify). Its CSP allows only same-origin scripts, stylesheets, stylesheet fetch used to create the standalone HTML download, images (the app logo and icons under `assets/icons/`, plus `favicon.ico`), and the web app manifest (`site.webmanifest`). No `data:` images or external scripts, fonts, or embedded checkout frames are used; QvaPay is opened as a top-level link, and printing uses the browser's print dialog. The CSP therefore does not allow inline scripts or styles.

After deploying, check the response headers on the homepage and legal pages with `curl.exe -sSI https://YOUR-DOMAIN/` and `curl.exe -sSI https://YOUR-DOMAIN/privacy-policy.html`. Confirm that `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` are present. You can also inspect the document response in browser developer tools under Network. Then smoke-test loading the editor, downloading HTML, and opening Print / Save PDF; the CSP should not report blocked local resources in the Console.

For other hosts, translate the same policies to that provider's header configuration. Serve the site over HTTPS before using HSTS; keep `includeSubDomains` disabled unless every subdomain is HTTPS-only.
