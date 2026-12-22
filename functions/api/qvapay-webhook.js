const API_BASE_URL = "https://api.qvapay.com/v2/transactions/";
const PLAN_DURATIONS_MS = Object.freeze({ "24h": 24 * 60 * 60 * 1000, "7d": 7 * 24 * 60 * 60 * 1000, lifetime: null });
const TRANSACTION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 16_384;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

async function readJson(request) {
  const declaredSize = Number(request.headers.get("content-length") || 0);
  if (declaredSize > MAX_BODY_BYTES) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function codePlanLabel(plan) {
  return plan === "24h" ? "24H" : plan === "7d" ? "7D" : "LIFE";
}

async function createLicenseCode(transactionId, plan, appSecret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`doccraft-license-v1:${transactionId}`))
  );
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let token = "";
  for (const byte of digest) {
    if (byte >= 252) continue;
    token += alphabet[byte % alphabet.length];
    if (token.length === 12) break;
  }
  if (token.length !== 12) throw new Error("Could not derive license code.");
  return `DCS-${codePlanLabel(plan)}-${token.slice(0, 4)}-${token.slice(4, 8)}-${token.slice(8)}`;
}

export async function onRequestPost({ request, env }) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }
  if (!env.QVAPAY_APP_ID || !env.QVAPAY_APP_SECRET || !env.LICENSES_KV) {
    return jsonResponse({ error: "Webhook verification is not configured." }, 503);
  }

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  const rawTransactionId = typeof body.transaction_uuid === "string"
    ? body.transaction_uuid
    : typeof body.uuid === "string"
      ? body.uuid
      : "";
  if (!TRANSACTION_ID_PATTERN.test(rawTransactionId)) {
    return jsonResponse({ error: "A valid QvaPay transaction UUID is required." }, 400);
  }
  const transactionId = rawTransactionId.toLowerCase();

  let upstream;
  try {
    upstream = await fetch(`${API_BASE_URL}${encodeURIComponent(transactionId)}`, {
      method: "POST",
      headers: {
        "app-id": env.QVAPAY_APP_ID,
        "app-secret": env.QVAPAY_APP_SECRET
      },
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    return jsonResponse({ error: "Could not verify the transaction with QvaPay." }, 502);
  }

  let result;
  try {
    result = await upstream.json();
  } catch {
    return jsonResponse({ error: "QvaPay returned an invalid transaction response." }, 502);
  }
  if (!upstream.ok || !result?.transaction || typeof result.transaction !== "object") {
    return jsonResponse({ error: "QvaPay transaction verification failed." }, 502);
  }

  const transaction = result.transaction;
  if (transaction.uuid !== transactionId) {
    return jsonResponse({ error: "Transaction ID did not match QvaPay's verified record." }, 409);
  }
  if (transaction.status !== "paid") {
    return jsonResponse({ error: "Transaction is not confirmed as paid." }, 409);
  }
  if (typeof transaction.remote_id !== "string" || !/^[0-9a-f-]{36}$/i.test(transaction.remote_id)) {
    return jsonResponse({ error: "Verified transaction has no valid checkout reference." }, 409);
  }

  let order;
  try {
    order = await env.LICENSES_KV.get(`order:${transaction.remote_id}`, { type: "json" });
  } catch {
    return jsonResponse({ error: "Could not read the pending checkout record." }, 503);
  }
  if (!order || !Object.hasOwn(PLAN_DURATIONS_MS, order.plan) || typeof order.amount !== "number") {
    return jsonResponse({ error: "No matching pending checkout was found." }, 404);
  }
  if (!Number.isFinite(transaction.amount) || Math.round(transaction.amount * 100) !== Math.round(order.amount * 100)) {
    return jsonResponse({ error: "Paid amount does not match the pending checkout." }, 409);
  }

  const paidAt = typeof transaction.updated_at === "string" ? new Date(transaction.updated_at) : null;
  if (!paidAt || !Number.isFinite(paidAt.getTime())) {
    return jsonResponse({ error: "Verified transaction has no valid payment timestamp." }, 409);
  }

  let previousLicense;
  try {
    const previousTransaction = await env.LICENSES_KV.get(`transaction:${transactionId}`, { type: "json" });
    if (typeof previousTransaction?.code === "string") {
      previousLicense = await env.LICENSES_KV.get(`license:${previousTransaction.code}`, { type: "json" });
    }
  } catch {
    return jsonResponse({ error: "Could not check the existing transaction record." }, 503);
  }
  if (previousLicense?.transactionId === transactionId) {
    return jsonResponse({ received: true });
  }

  let licenseCode;
  try {
    licenseCode = await createLicenseCode(transactionId, order.plan, env.QVAPAY_APP_SECRET);
    const expiresAt = PLAN_DURATIONS_MS[order.plan] === null
      ? null
      : new Date(paidAt.getTime() + PLAN_DURATIONS_MS[order.plan]).toISOString();
    const license = {
      plan: order.plan,
      expiresAt,
      createdAt: paidAt.toISOString(),
      transactionId
    };
    await env.LICENSES_KV.put(`license:${licenseCode}`, JSON.stringify(license));
    await env.LICENSES_KV.put(`transaction:${transactionId}`, JSON.stringify({ code: licenseCode }));
  } catch {
    return jsonResponse({ error: "Could not save the verified license." }, 503);
  }

  return jsonResponse({ received: true });
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  return onRequestPost(context);
}
