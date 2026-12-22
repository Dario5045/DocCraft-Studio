# Security and deployment notes

## Local storage and Pro mode

The app stores document data, saved party profiles, and a local Pro-preview preference in `localStorage`. Browser storage is controlled by the user and same-origin JavaScript; it is not an authentication or entitlement system. The `pro_unlocked` mode can be changed through developer tools or by editing local storage. In this static build, Pro is a UI convenience for local preview and is not evidence that a QvaPay purchase occurred.

Reads check the serialized size before JSON parsing, then validate schema, field types, string lengths, and collection counts. Invalid or corrupt saved data is reported and the in-memory app falls back to its example document. The storage limit is 1,000,000 serialized JavaScript characters; the current model limits line items to 500, clauses and payment milestones to 100 each, deliverables to 100, and profiles to 50.

## QvaPay integration boundary

`data/pro-config.js` is public frontend configuration. It may contain a public checkout URL and its expected host, but must never contain a private API key, merchant secret, webhook secret, or other credential. Checkout URLs must use HTTPS, include no URL credentials, and match the explicitly configured host. The browser return parameter is informational only and never grants Pro.

For production paid access, a trusted server component must create or associate a checkout order with an internal order/account, receive the QvaPay webhook/callback, verify its signature using a secret kept only on the server, and confirm the transaction with QvaPay's trusted API where available. It must validate the merchant, order/transaction identifiers, amount, currency, final paid status, and that the transaction has not already been consumed. Process webhook retries idempotently and persist the entitlement server-side. The client should request entitlement from that trusted service; never accept `localStorage`, a URL return parameter, or a frontend-supplied "paid" flag as proof. Follow QvaPay's current API documentation for the exact signature and transaction verification procedure.

## Static hosting response headers

The root `_headers` file uses the static-hosting header format supported by Cloudflare Pages (and Netlify). Its CSP allows the app's same-origin JavaScript modules, stylesheets, and stylesheet fetch used to create the standalone HTML download. The `data:` image source is for the minimal inline favicon. No external scripts, fonts, or embedded checkout frames are used; QvaPay is opened as a top-level link, and printing uses the browser's print dialog. The CSP therefore does not allow inline scripts or styles.

After deploying, check the response headers on the homepage and legal pages with `curl.exe -sSI https://YOUR-DOMAIN/` and `curl.exe -sSI https://YOUR-DOMAIN/privacy-policy.html`. Confirm that `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy` are present. You can also inspect the document response in browser developer tools under Network. Then smoke-test loading the editor, downloading HTML, and opening Print / Save PDF; the CSP should not report blocked local resources in the Console.

For other hosts, translate the same policies to that provider's header configuration. Serve the site over HTTPS before using HSTS; keep `includeSubDomains` disabled unless every subdomain is HTTPS-only.
