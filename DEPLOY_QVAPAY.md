# Deploy DocCraft Studio with QvaPay

1. **Create and bind the license KV namespace.** In Cloudflare, open **Workers & Pages → KV** and create a namespace for production. Copy its namespace ID into `wrangler.toml` as `LICENSES_KV`. In your Pages project, open **Settings → Functions → KV namespace bindings**, add the binding named `LICENSES_KV`, select that namespace, and save. For Preview deployments, use a separate namespace and set `preview_id` in `wrangler.toml`; bind it to `LICENSES_KV` in the Preview environment too.

2. **Configure Pages environment variables.** In the Pages project, open **Settings → Variables and Secrets** and add these for Production:
   - `QVAPAY_APP_ID` — secret
   - `QVAPAY_APP_SECRET` — secret
   - `QVAPAY_WEBHOOK_URL` — `https://doccraft-studio-3ta.pages.dev/api/qvapay-webhook`
   - `QVAPAY_PRICE_24H`, `QVAPAY_PRICE_7D`, `QVAPAY_PRICE_LIFETIME` — the numeric prices for each pass, using decimal strings such as `9.99`

   Add equivalent values to Preview only if you intend to test checkout there. Never put the QvaPay credentials in frontend files or commit them to `wrangler.toml`.

3. **Register the webhook in QvaPay.** In the QvaPay merchant panel, register `https://doccraft-studio-3ta.pages.dev/api/qvapay-webhook` as the webhook URL. If you later connect a custom domain, update this URL and `QVAPAY_WEBHOOK_URL` together so they keep matching. The registered URL must match `QVAPAY_WEBHOOK_URL`.

4. **Deploy the Pages site.** Connect the repository to Cloudflare Pages, select no framework/build command, and set the output directory to `.` (the project serves `index.html` and static assets from its root). Save the settings and deploy or redeploy after adding the KV binding and environment variables.

   All prices are treated as USD; do not change the store currency without updating `functions/_lib/qvapay.js` and the checkout request accordingly. For production, also configure Cloudflare WAF rate limiting rules for `/api/create-checkout`, `/api/verify-license` and `/api/qvapay-webhook`; the in-Worker limiter is only a best-effort first layer.

5. **Verify the deployment.** Confirm checkout creation returns a QvaPay URL, complete a test payment, and verify that the webhook writes the license to KV and `/api/verify-license` accepts the issued code. Do not treat a return from QvaPay alone as proof of payment. Also confirm that a transaction in another currency or with a different `app_id` is rejected by the webhook (the automated tests in `tests/functions.test.js` cover these cases locally).
