import { isSameOriginRequest, bodyErrorResponse, jsonResponse, readJson } from "../_lib/http.js";
import { CHECKOUT_CURRENCY } from "../_lib/qvapay.js";
import { checkRateLimit, rateLimitResponse } from "../_lib/rate-limit.js";

const API_URL = "https://api.qvapay.com/v2/create_invoice";
const PLANS = Object.freeze({
  "24h": { priceEnv: "QVAPAY_PRICE_24H", description: "DocCraft Studio Pro - 24 hours" },
  "7d": { priceEnv: "QVAPAY_PRICE_7D", description: "DocCraft Studio Pro - 7 days" },
  lifetime: { priceEnv: "QVAPAY_PRICE_LIFETIME", description: "DocCraft Studio Pro - Lifetime" }
});
const MAX_BODY_BYTES = 16_384;
const RATE_LIMIT = Object.freeze({ bucket: "create-checkout", limit: 10, windowMs: 60_000 });

function parsePrice(value) {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0.01 || price > 100_000) return null;
  return Math.round(price * 100) / 100;
}

export async function onRequestPost({ request, env }) {
  const rate = checkRateLimit(request, RATE_LIMIT);
  if (!rate.allowed) return rateLimitResponse(rate);

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ error: "Cross-origin checkout requests are not allowed." }, 403);
  }

  const parsedBody = await readJson(request, MAX_BODY_BYTES);
  if (!parsedBody.ok) return bodyErrorResponse(parsedBody);
  const body = parsedBody.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  if (typeof body.plan !== "string" || !Object.hasOwn(PLANS, body.plan)) {
    return jsonResponse({ error: "Choose a supported Pro pass." }, 400);
  }

  const plan = body.plan;
  const { priceEnv, description } = PLANS[plan];
  const amount = parsePrice(env[priceEnv]);
  if (!env.QVAPAY_APP_ID || !env.QVAPAY_APP_SECRET || !env.QVAPAY_WEBHOOK_URL || !env.LICENSES_KV || amount === null) {
    return jsonResponse({ error: "Checkout is not configured for this pass." }, 503);
  }

  let webhookUrl;
  try {
    webhookUrl = new URL(env.QVAPAY_WEBHOOK_URL);
  } catch {
    return jsonResponse({ error: "The QvaPay webhook URL is not configured correctly." }, 503);
  }
  if (webhookUrl.protocol !== "https:" || webhookUrl.username || webhookUrl.password) {
    return jsonResponse({ error: "The QvaPay webhook URL must be a public HTTPS URL." }, 503);
  }

  const remoteId = crypto.randomUUID();
  let upstream;
  try {
    upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "app-id": env.QVAPAY_APP_ID,
        "app-secret": env.QVAPAY_APP_SECRET
      },
      body: JSON.stringify({
        amount,
        description,
        remote_id: remoteId,
        webhook: webhookUrl.href,
        expire_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      }),
      signal: AbortSignal.timeout(10_000)
    });
  } catch {
    return jsonResponse({ error: "Could not reach the QvaPay checkout service." }, 502);
  }

  let invoice;
  try {
    invoice = await upstream.json();
  } catch {
    return jsonResponse({ error: "QvaPay returned an invalid response." }, 502);
  }
  if (!upstream.ok) {
    return jsonResponse({ error: "QvaPay could not create the checkout." }, 502);
  }

  let checkoutUrl;
  try {
    checkoutUrl = new URL(invoice.url);
  } catch {
    return jsonResponse({ error: "QvaPay returned an invalid checkout URL." }, 502);
  }
  if (
    checkoutUrl.protocol !== "https:" ||
    checkoutUrl.username ||
    checkoutUrl.password ||
    checkoutUrl.port ||
    !["qvapay.com", "www.qvapay.com"].includes(checkoutUrl.hostname)
  ) {
    return jsonResponse({ error: "QvaPay returned an untrusted checkout URL." }, 502);
  }

  try {
    await env.LICENSES_KV.put(
      `order:${remoteId}`,
      JSON.stringify({ plan, amount, currency: CHECKOUT_CURRENCY, createdAt: new Date().toISOString() }),
      { expirationTtl: 604_800 }
    );
  } catch {
    return jsonResponse({ error: "Could not save the pending checkout. Please try again." }, 503);
  }

  return jsonResponse({ checkoutUrl: checkoutUrl.href });
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  return onRequestPost(context);
}
