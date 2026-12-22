const ACTIVATION_CODE_PATTERN = /^DCS-(24H|7D|LIFE)-[A-Z0-9]{4}(?:-[A-Z0-9]{4}){2}$/;
const VALID_PLANS = new Set(["24h", "7d", "lifetime"]);
const MAX_BODY_BYTES = 16_384;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function invalidLicenseResponse(expiresAt = null, plan = null) {
  return jsonResponse({ valid: false, expiresAt, plan });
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

export async function onRequestPost({ request, env }) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }
  if (!env.LICENSES_KV) {
    return jsonResponse({ error: "License verification is not configured." }, 503);
  }

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }
  if (typeof body.code !== "string" || body.code.length > 100) {
    return jsonResponse({ error: "A valid license code is required." }, 400);
  }

  const code = body.code.trim().toUpperCase();
  if (!ACTIVATION_CODE_PATTERN.test(code)) {
    return invalidLicenseResponse();
  }

  let license;
  try {
    license = await env.LICENSES_KV.get(`license:${code}`, { type: "json" });
  } catch {
    return jsonResponse({ error: "Could not read the license record." }, 503);
  }
  if (
    !license ||
    !VALID_PLANS.has(license.plan) ||
    typeof license.transactionId !== "string" ||
    typeof license.createdAt !== "string" ||
    !(license.expiresAt === null || typeof license.expiresAt === "string")
  ) {
    return invalidLicenseResponse();
  }

  const expired = license.expiresAt !== null &&
    (!Number.isFinite(Date.parse(license.expiresAt)) || Date.parse(license.expiresAt) <= Date.now());
  if (expired) return invalidLicenseResponse(license.expiresAt, license.plan);
  return jsonResponse({
    valid: true,
    expiresAt: license.expiresAt,
    plan: license.plan
  });
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  return onRequestPost(context);
}
