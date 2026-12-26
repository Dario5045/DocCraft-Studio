export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders
    }
  });
}

// Reads a JSON body while enforcing the byte limit on the actual stream, so a
// missing, negative, or dishonest Content-Length header cannot bypass it.
export async function readJson(request, maxBytes) {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const declaredSize = Number(declared);
    if (!Number.isInteger(declaredSize) || declaredSize < 0) return { ok: false, reason: "invalid" };
    if (declaredSize > maxBytes) return { ok: false, reason: "too_large" };
  }
  if (!request.body) return { ok: false, reason: "invalid" };

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "invalid" };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}

export function bodyErrorResponse(result) {
  return result.reason === "too_large"
    ? jsonResponse({ error: "Request body is too large." }, 413)
    : jsonResponse({ error: "Request body must be valid JSON." }, 400);
}

// Allows same-origin browser requests and non-browser clients that omit the
// Origin header. Cross-site browser requests (Origin/Sec-Fetch-Site) are rejected.
export function isSameOriginRequest(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (origin === null) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
