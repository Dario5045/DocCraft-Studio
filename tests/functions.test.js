import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { onRequest as verifyLicenseRequest, onRequestPost as verifyLicense } from "../functions/api/verify-license.js";
import { onRequestPost as createCheckout } from "../functions/api/create-checkout.js";
import { onRequest as webhookRequest, onRequestPost as qvapayWebhook } from "../functions/api/qvapay-webhook.js";
import { resetRateLimitState } from "../functions/_lib/rate-limit.js";

const realFetch = globalThis.fetch;
const TX = "11111111-1111-4111-8111-111111111111";
const REMOTE = "22222222-2222-4222-8222-222222222222";
const CLIENT_IP = "203.0.113.10";

function makeKV(seed = {}) {
  const values = new Map(Object.entries(seed));
  const putCalls = [];
  return {
    values,
    putCalls,
    async get(key, options) {
      const value = values.get(key);
      if (value === undefined) return null;
      return options?.type === "json" ? JSON.parse(value) : value;
    },
    async put(key, value, options) {
      putCalls.push({ key, value, options });
      values.set(key, value);
    }
  };
}

function envWith(kv, overrides = {}) {
  return {
    LICENSES_KV: kv,
    QVAPAY_APP_ID: "app-123",
    QVAPAY_APP_SECRET: "test-secret",
    QVAPAY_WEBHOOK_URL: "https://doccraft-studio-3ta.pages.dev/api/qvapay-webhook",
    QVAPAY_PRICE_24H: "9.99",
    QVAPAY_PRICE_7D: "19.99",
    QVAPAY_PRICE_LIFETIME: "49.99",
    ...overrides
  };
}

function post(path, body, { ip = CLIENT_IP, headers = {}, raw = false } = {}) {
  return new Request(`https://doccraft-studio-3ta.pages.dev${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...headers },
    body: raw ? body : JSON.stringify(body)
  });
}

function stubFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  };
  return calls;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function paidTransaction(overrides = {}) {
  return jsonResponse({
    transaction: {
      uuid: TX,
      status: "paid",
      remote_id: REMOTE,
      amount: 9.99,
      currency: "USD",
      updated_at: "2026-12-26T12:00:00.000Z",
      app_id: "app-123",
      ...overrides
    }
  });
}

function pendingOrder(overrides = {}) {
  return JSON.stringify({
    plan: "lifetime",
    amount: 9.99,
    currency: "USD",
    createdAt: "2026-12-26T11:00:00.000Z",
    ...overrides
  });
}

function licenseKeys(kv) {
  return [...kv.values.keys()].filter((key) => key.startsWith("license:"));
}

beforeEach(() => {
  resetRateLimitState();
});

afterEach(() => {
  globalThis.fetch = realFetch;
  resetRateLimitState();
});

// --- verify-license -------------------------------------------------------

test("verify-license accepts an active license and rejects an expired one", async () => {
  const active = {
    plan: "24h",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    transactionId: TX
  };
  const expired = { ...active, plan: "7d", expiresAt: new Date(Date.now() - 1000).toISOString() };
  const kv = makeKV({
    "license:DCS-24H-AAAA-BBBB-CCCC": JSON.stringify(active),
    "license:DCS-7D-DDDD-EEEE-FFFF": JSON.stringify(expired)
  });
  const env = envWith(kv);

  const ok = await verifyLicense({ request: post("/api/verify-license", { code: "dcs-24h-aaaa-bbbb-cccc" }), env });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).valid, true);

  const stale = await verifyLicense({ request: post("/api/verify-license", { code: "DCS-7D-DDDD-EEEE-FFFF" }), env });
  assert.equal(stale.status, 200);
  assert.deepEqual(await stale.json(), { valid: false, expiresAt: expired.expiresAt, plan: "7d" });

  const unknown = await verifyLicense({ request: post("/api/verify-license", { code: "DCS-LIFE-ZZZZ-ZZZZ-ZZZZ" }), env });
  assert.equal((await unknown.json()).valid, false);
});

test("verify-license enforces method, content type, and request body limits", async () => {
  const env = envWith(makeKV());
  const get = await verifyLicenseRequest({
    request: new Request("https://doccraft-studio-3ta.pages.dev/api/verify-license", { method: "GET", headers: { "cf-connecting-ip": CLIENT_IP } }),
    env
  });
  assert.equal(get.status, 405);

  const wrongType = await verifyLicense({
    request: post("/api/verify-license", { code: "x" }, { headers: { "content-type": "text/plain" } }),
    env
  });
  assert.equal(wrongType.status, 415);

  const oversized = await verifyLicense({
    request: post("/api/verify-license", { code: "x", pad: "a".repeat(17_000) }),
    env
  });
  assert.equal(oversized.status, 413);

  const negativeLength = await verifyLicense({
    request: post("/api/verify-license", { code: "x" }, { headers: { "content-length": "-1" } }),
    env
  });
  assert.equal(negativeLength.status, 400);
});

test("verify-license rate limits per client IP", async () => {
  const env = envWith(makeKV());
  for (let i = 0; i < 30; i += 1) {
    const response = await verifyLicense({ request: post("/api/verify-license", { code: "bad" }), env });
    assert.equal(response.status, 200);
  }
  const blocked = await verifyLicense({ request: post("/api/verify-license", { code: "bad" }), env });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);

  const otherClient = await verifyLicense({
    request: post("/api/verify-license", { code: "bad" }, { ip: "198.51.100.7" }),
    env
  });
  assert.equal(otherClient.status, 200);
});

// --- create-checkout ------------------------------------------------------

test("create-checkout rejects cross-origin browser requests before calling QvaPay", async () => {
  const calls = stubFetch(() => jsonResponse({ url: "https://qvapay.com/pay/abc" }));
  const env = envWith(makeKV());

  const badOrigin = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }, { headers: { origin: "https://evil.example" } }),
    env
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(calls.length, 0);

  const crossSite = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }, { headers: { "sec-fetch-site": "cross-site" } }),
    env
  });
  assert.equal(crossSite.status, 403);
  assert.equal(calls.length, 0);

  const sameOrigin = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }, { headers: { origin: "https://doccraft-studio-3ta.pages.dev", "sec-fetch-site": "same-origin" } }),
    env
  });
  assert.equal(sameOrigin.status, 200);
  assert.equal(calls.length, 1);
});

test("create-checkout uses server prices and stores the order currency", async () => {
  const kv = makeKV();
  const calls = stubFetch(() => jsonResponse({ url: "https://qvapay.com/pay/invoice-1" }));
  const env = envWith(kv);

  const response = await createCheckout({ request: post("/api/create-checkout", { plan: "7d", amount: 0.01 }), env });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { checkoutUrl: "https://qvapay.com/pay/invoice-1" });

  assert.equal(calls.length, 1);
  const upstreamBody = JSON.parse(calls[0].init.body);
  assert.equal(upstreamBody.amount, 19.99);
  assert.equal(calls[0].init.headers["app-secret"], "test-secret");

  const orderKey = [...kv.values.keys()].find((key) => key.startsWith("order:"));
  assert.ok(orderKey.endsWith(upstreamBody.remote_id));
  const order = JSON.parse(kv.values.get(orderKey));
  assert.equal(order.plan, "7d");
  assert.equal(order.amount, 19.99);
  assert.equal(order.currency, "USD");
  assert.equal(kv.putCalls[0].options.expirationTtl, 604_800);
});

test("create-checkout rejects untrusted, credentialed, or non-standard-port checkout URLs", async () => {
  const cases = [
    "https://evil.example/pay",
    "https://user:pass@qvapay.com/pay",
    "https://qvapay.com:8443/pay",
    "http://qvapay.com/pay"
  ];
  for (const url of cases) {
    resetRateLimitState();
    stubFetch(() => jsonResponse({ url }));
    const response = await createCheckout({ request: post("/api/create-checkout", { plan: "24h" }), env: envWith(makeKV()) });
    assert.equal(response.status, 502, url);
  }
});

test("create-checkout validates plan and enforces streamed body limits", async () => {
  const calls = stubFetch(() => jsonResponse({ url: "https://qvapay.com/pay/abc" }));
  const env = envWith(makeKV());

  const badPlan = await createCheckout({ request: post("/api/create-checkout", { plan: "__proto__" }), env });
  assert.equal(badPlan.status, 400);

  const oversized = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h", pad: "x".repeat(17_000) }),
    env
  });
  assert.equal(oversized.status, 413);

  const negativeLength = await createCheckout({
    request: post("/api/create-checkout", { plan: "24h" }, { headers: { "content-length": "-10" } }),
    env
  });
  assert.equal(negativeLength.status, 400);
  assert.equal(calls.length, 0);
});

test("create-checkout rate limits invoice creation per client IP", async () => {
  const calls = stubFetch(() => jsonResponse({ url: "https://qvapay.com/pay/abc" }));
  const env = envWith(makeKV());
  for (let i = 0; i < 10; i += 1) {
    const response = await createCheckout({ request: post("/api/create-checkout", { plan: "24h" }), env });
    assert.equal(response.status, 200);
  }
  const blocked = await createCheckout({ request: post("/api/create-checkout", { plan: "24h" }), env });
  assert.equal(blocked.status, 429);
  assert.equal(calls.length, 10);
});

// --- qvapay-webhook -------------------------------------------------------

test("webhook issues a verifiable license for a paid USD transaction and is idempotent", async () => {
  const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder() });
  const env = envWith(kv);
  const calls = stubFetch(() => paidTransaction());

  const first = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { received: true });

  const keys = licenseKeys(kv);
  assert.equal(keys.length, 1);
  const code = keys[0].slice("license:".length);
  assert.match(code, /^DCS-LIFE-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){2}$/);
  assert.ok(kv.values.has(`transaction:${TX}`));

  const verified = await verifyLicense({ request: post("/api/verify-license", { code }, { ip: "198.51.100.20" }), env });
  assert.deepEqual(await verified.json(), { valid: true, expiresAt: null, plan: "lifetime" });

  const retry = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env });
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), { received: true });
  assert.equal(calls.length, 1, "idempotent retry must not call QvaPay again");
  assert.equal(licenseKeys(kv).length, 1);
});

test("webhook rejects paid transactions in a different currency or without currency", async () => {
  for (const currency of ["VES", "usd2", undefined]) {
    resetRateLimitState();
    const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder() });
    const overrides = currency === undefined ? { currency: undefined } : { currency };
    stubFetch(() => paidTransaction(overrides));
    const response = await qvapayWebhook({
      request: post("/api/qvapay-webhook", { transaction_uuid: TX }),
      env: envWith(kv)
    });
    assert.equal(response.status, 409, String(currency));
    assert.equal(licenseKeys(kv).length, 0);
    assert.equal(kv.values.has(`transaction:${TX}`), false);
  }
});

test("webhook rejects pending orders that do not declare the supported currency", async () => {
  const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder({ currency: undefined }) });
  stubFetch(() => paidTransaction());
  const response = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env: envWith(kv) });
  assert.equal(response.status, 409);
  assert.equal(licenseKeys(kv).length, 0);
});

test("webhook rejects transactions belonging to another merchant application", async () => {
  const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder() });
  stubFetch(() => paidTransaction({ app_id: "other-app" }));
  const response = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env: envWith(kv) });
  assert.equal(response.status, 409);
  assert.equal(licenseKeys(kv).length, 0);
});

test("webhook accepts responses without a merchant field and normalizes UUID case", async () => {
  const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder() });
  stubFetch(() => paidTransaction({ app_id: undefined, uuid: TX.toUpperCase() }));
  const response = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX.toUpperCase() }), env: envWith(kv) });
  assert.equal(response.status, 200);
  assert.equal(licenseKeys(kv).length, 1);
  assert.ok(kv.values.has(`transaction:${TX}`));
});

test("webhook rejects unpaid transactions, amount mismatches, UUID mismatches, and unknown orders", async () => {
  const scenarios = [
    [{ status: "pending" }, [`order:${REMOTE}`], 409],
    [{ amount: 9.98 }, [`order:${REMOTE}`], 409],
    [{ uuid: "33333333-3333-4333-8333-333333333333" }, [`order:${REMOTE}`], 409],
    [{ remote_id: "44444444-4444-4444-8444-444444444444" }, [`order:${REMOTE}`], 404],
    [{}, [], 404]
  ];
  for (const [overrides, keys, expectedStatus] of scenarios) {
    resetRateLimitState();
    const seed = Object.fromEntries(keys.map((key) => [key, pendingOrder()]));
    const kv = makeKV(seed);
    stubFetch(() => paidTransaction(overrides));
    const response = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env: envWith(kv) });
    assert.equal(response.status, expectedStatus, JSON.stringify(overrides));
    assert.equal(licenseKeys(kv).length, 0);
  }
});

test("webhook enforces method, content type, and streamed body limits", async () => {
  const env = envWith(makeKV());
  const get = await webhookRequest({
    request: new Request("https://doccraft-studio-3ta.pages.dev/api/qvapay-webhook", { method: "GET", headers: { "cf-connecting-ip": CLIENT_IP } }),
    env
  });
  assert.equal(get.status, 405);

  const wrongType = await qvapayWebhook({
    request: post("/api/qvapay-webhook", { transaction_uuid: TX }, { headers: { "content-type": "text/plain" } }),
    env
  });
  assert.equal(wrongType.status, 415);

  const oversized = await qvapayWebhook({
    request: post("/api/qvapay-webhook", { transaction_uuid: TX, pad: "x".repeat(17_000) }),
    env
  });
  assert.equal(oversized.status, 413);

  const negativeLength = await qvapayWebhook({
    request: post("/api/qvapay-webhook", { transaction_uuid: TX }, { headers: { "content-length": "-1" } }),
    env
  });
  assert.equal(negativeLength.status, 400);
});

test("webhook rate limits requests per client IP", async () => {
  const calls = stubFetch(() => paidTransaction({ status: "pending" }));
  const kv = makeKV({ [`order:${REMOTE}`]: pendingOrder() });
  const env = envWith(kv);
  for (let i = 0; i < 60; i += 1) {
    const response = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env });
    assert.equal(response.status, 409);
  }
  const blocked = await qvapayWebhook({ request: post("/api/qvapay-webhook", { transaction_uuid: TX }), env });
  assert.equal(blocked.status, 429);
  assert.equal(calls.length, 60);

  const otherClient = await qvapayWebhook({
    request: post("/api/qvapay-webhook", { transaction_uuid: TX }, { ip: "198.51.100.9" }),
    env
  });
  assert.equal(otherClient.status, 409);
});
