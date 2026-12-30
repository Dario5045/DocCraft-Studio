import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { onRequestPost as createCheckout } from "../functions/api/create-checkout.js";
import { onRequestPost as qvapayWebhook } from "../functions/api/qvapay-webhook.js";
import { onRequestPost as verifyLicense } from "../functions/api/verify-license.js";
import { resetRateLimitState } from "../functions/_lib/rate-limit.js";

const realFetch = globalThis.fetch;
const ORIGIN = "https://doccraft-studio-3ta.pages.dev";
const APP_ID = "app-e2e";
const APP_SECRET = "secret-e2e";

function makeKv() {
  const values = new Map();
  return {
    values,
    async get(key, options) {
      const value = values.get(key);
      if (value === undefined) return null;
      return options?.type === "json" ? JSON.parse(value) : value;
    },
    async put(key, value) {
      values.set(key, value);
    }
  };
}

function makeEnv(kv, overrides = {}) {
  return {
    LICENSES_KV: kv,
    QVAPAY_APP_ID: APP_ID,
    QVAPAY_APP_SECRET: APP_SECRET,
    QVAPAY_WEBHOOK_URL: `${ORIGIN}/api/qvapay-webhook`,
    QVAPAY_PRICE_24H: "9.99",
    QVAPAY_PRICE_7D: "19.99",
    QVAPAY_PRICE_LIFETIME: "49.99",
    ...overrides
  };
}

function post(path, body) {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" },
    body: JSON.stringify(body)
  });
}

// Minimal stateful QvaPay double: invoices created through create-checkout can
// then be looked up as paid transactions by the webhook handler.
function installMockQvapay() {
  const invoices = new Map();
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    calls.push(href);
    if (href === "https://api.qvapay.com/v2/create_invoice") {
      const body = JSON.parse(init.body);
      const uuid = crypto.randomUUID();
      invoices.set(uuid, {
        uuid,
        remote_id: body.remote_id,
        amount: body.amount,
        currency: "USD",
        status: "paid",
        updated_at: new Date().toISOString(),
        app_id: APP_ID
      });
      return Response.json({ url: `https://www.qvapay.com/pay/${uuid}` });
    }
    const prefix = "https://api.qvapay.com/v2/transactions/";
    if (href.startsWith(prefix)) {
      const uuid = decodeURIComponent(href.slice(prefix.length));
      const transaction = invoices.get(uuid);
      if (!transaction) return Response.json({ error: "Not found" }, { status: 404 });
      return Response.json({ transaction });
    }
    throw new Error(`Unexpected fetch in test: ${href}`);
  };
  return { invoices, calls };
}

beforeEach(() => {
  resetRateLimitState();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  resetRateLimitState();
});

test("full license flow issues and verifies a working code for every pass", async () => {
  const cases = [
    { plan: "24h", price: 9.99, label: "24H", ttlMs: 24 * 60 * 60 * 1000 },
    { plan: "7d", price: 19.99, label: "7D", ttlMs: 7 * 24 * 60 * 60 * 1000 },
    { plan: "lifetime", price: 49.99, label: "LIFE", ttlMs: null }
  ];

  for (const { plan, price, label, ttlMs } of cases) {
    resetRateLimitState();
    const kv = makeKv();
    const env = makeEnv(kv);
    const mock = installMockQvapay();

    // 1. The frontend requests a checkout for the chosen pass.
    const checkoutResponse = await createCheckout({ request: post("/api/create-checkout", { plan }), env });
    assert.equal(checkoutResponse.status, 200, plan);
    const { checkoutUrl } = await checkoutResponse.json();
    assert.match(checkoutUrl, /^https:\/\/www\.qvapay\.com\/pay\//);

    const invoice = [...mock.invoices.values()][0];
    assert.ok(invoice, plan);
    assert.equal(invoice.amount, price, plan);

    // Pending order is stored with the plan and USD currency under the invoice remote_id.
    const order = await kv.get(`order:${invoice.remote_id}`, { type: "json" });
    assert.deepEqual(
      { plan: order.plan, amount: order.amount, currency: order.currency },
      { plan, amount: price, currency: "USD" }
    );
    assert.ok(kv.values.has(`order:${invoice.remote_id}`));

    // 2. QvaPay confirms the payment by calling the webhook with the transaction UUID.
    const webhookResponse = await qvapayWebhook({
      request: post("/api/qvapay-webhook", { transaction_uuid: invoice.uuid }),
      env
    });
    assert.equal(webhookResponse.status, 200, plan);
    assert.deepEqual(await webhookResponse.json(), { received: true });

    // 3. A license code is issued and mapped to the transaction.
    const licenseKeys = [...kv.values.keys()].filter((key) => key.startsWith("license:"));
    assert.equal(licenseKeys.length, 1, plan);
    const code = licenseKeys[0].slice("license:".length);
    assert.match(code, new RegExp(`^DCS-${label}-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){2}$`));
    assert.deepEqual(await kv.get(`transaction:${invoice.uuid}`, { type: "json" }), { code });

    // 4. The frontend activates the code and receives the matching plan and expiry.
    const verifyResponse = await verifyLicense({ request: post("/api/verify-license", { code }), env });
    assert.equal(verifyResponse.status, 200, plan);
    const verification = await verifyResponse.json();
    assert.equal(verification.valid, true, plan);
    assert.equal(verification.plan, plan);
    if (ttlMs === null) {
      assert.equal(verification.expiresAt, null);
    } else {
      const expectedExpiry = Date.parse(invoice.updated_at) + ttlMs;
      assert.equal(Date.parse(verification.expiresAt), expectedExpiry);
      assert.ok(Date.parse(verification.expiresAt) > Date.now());
    }

    // 5. Re-delivering the webhook does not create a second license or call QvaPay again.
    const callsBeforeRetry = mock.calls.length;
    const retryResponse = await qvapayWebhook({
      request: post("/api/qvapay-webhook", { transaction_uuid: invoice.uuid }),
      env
    });
    assert.equal(retryResponse.status, 200, plan);
    assert.equal(mock.calls.length, callsBeforeRetry);
    assert.equal([...kv.values.keys()].filter((key) => key.startsWith("license:")).length, 1, plan);
  }
});

test("checkout rejects a 0.00 price and accepts the 0.01 minimum", async () => {
  // A zero price is rejected before QvaPay is ever contacted.
  const zeroKv = makeKv();
  let checkoutCalls = 0;
  globalThis.fetch = async () => {
    checkoutCalls += 1;
    return Response.json({ url: "https://www.qvapay.com/pay/should-not-happen" });
  };
  const zeroResponse = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }),
    env: makeEnv(zeroKv, { QVAPAY_PRICE_24H: "0.00" })
  });
  assert.equal(zeroResponse.status, 503);
  assert.deepEqual(await zeroResponse.json(), { error: "Checkout is not configured for this pass." });
  assert.equal(checkoutCalls, 0);
  assert.equal(zeroKv.values.size, 0);

  // The lowest accepted price is 0.01.
  resetRateLimitState();
  const kv = makeKv();
  const mock = installMockQvapay();
  const minResponse = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }),
    env: makeEnv(kv, { QVAPAY_PRICE_24H: "0.01" })
  });
  assert.equal(minResponse.status, 200);
  assert.equal([...mock.invoices.values()][0].amount, 0.01);
});
