import { jsonResponse } from "./http.js";

// Best-effort per-isolate fixed-window limiter. Cloudflare may run many
// isolates, so pair this with WAF rate limiting rules for strong protection.
const buckets = new Map();
const MAX_TRACKED_KEYS = 10_000;

export function resetRateLimitState() {
  buckets.clear();
}

function clientAddress(request) {
  const direct = request.headers.get("cf-connecting-ip");
  if (direct && direct.trim()) return direct.trim();
  // Cloudflare always sets cf-connecting-ip in production. Never trust
  // client-supplied forwarding headers as an identity fallback.
  return "unknown";
}

function evictIfFull(now) {
  for (const [key, entry] of buckets) {
    if (now >= entry.resetAt) buckets.delete(key);
  }
  while (buckets.size >= MAX_TRACKED_KEYS) {
    buckets.delete(buckets.keys().next().value);
  }
}

export function checkRateLimit(request, { bucket, limit, windowMs, now = Date.now() }) {
  const key = `${bucket}:${clientAddress(request)}`;
  const entry = buckets.get(key);
  if (!entry || now >= entry.resetAt) {
    if (buckets.size >= MAX_TRACKED_KEYS) evictIfFull(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  entry.count += 1;
  if (entry.count > limit) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
}

export function rateLimitResponse(result) {
  return jsonResponse(
    { error: "Too many requests. Please wait a moment and try again." },
    429,
    { "Retry-After": String(result.retryAfterSeconds) }
  );
}
