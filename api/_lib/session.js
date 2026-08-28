/* ------------------------------------------------------------------ */
/*  Signed session cookie                                              */
/* ------------------------------------------------------------------ */

/* Written against Web Crypto only, with no Node built-ins, so the exact same
   code verifies a session in the Node runtime used by the API routes and in the
   Edge runtime used by middleware.js. One implementation, one thing to get
   right.

   The cookie is `<payload>.<hmac>`. The payload is readable by anyone holding
   the cookie, which is fine: it carries an email and an expiry, no secret. What
   it cannot be is forged, because the HMAC is keyed on AUTH_SECRET, which never
   leaves the server. */

export const COOKIE_NAME = "cvb_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // the 7 day window

const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64Url = (bytes) => {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64Url = (s) => {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const hmacKey = (secret) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/* Constant time, so a wrong answer takes as long as a right one and cannot be
   narrowed down one character at a time. Length is folded into the difference
   rather than short circuiting on it. */
export function safeEqual(a, b) {
  const A = enc.encode(String(a ?? ""));
  const B = enc.encode(String(b ?? ""));
  let diff = A.length ^ B.length;
  const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) diff |= (A[i] ?? 0) ^ (B[i] ?? 0);
  return diff === 0;
}

export async function signSession(email, secret, ttl = SESSION_TTL_SECONDS) {
  const payload = toB64Url(enc.encode(JSON.stringify({ sub: email, exp: Date.now() + ttl * 1000 })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(payload));
  return `${payload}.${toB64Url(sig)}`;
}

/* Returns the payload on success and null on any failure at all: malformed,
   forged, or expired. Callers only ever need the truthiness. */
export async function verifySession(token, secret) {
  if (!token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64Url(sig), enc.encode(payload));
    if (!ok) return null;
    const claims = JSON.parse(dec.decode(fromB64Url(payload)));
    if (typeof claims?.exp !== "number" || claims.exp <= Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export function readCookie(header, name = COOKIE_NAME) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

/* Secure is set from the actual request scheme rather than NODE_ENV, so the
   cookie is Secure on any https deployment and still works over plain http on
   `vercel dev`, where a Secure cookie would simply be dropped. */
const isHttps = (req) =>
  (req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";

const cookie = (value, maxAge, req) =>
  [
    `${COOKIE_NAME}=${value}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAge}`,
    isHttps(req) ? "Secure" : null,
  ].filter(Boolean).join("; ");

export const setSessionCookie = (req, token) => cookie(token, SESSION_TTL_SECONDS, req);
export const clearSessionCookie = (req) => cookie("", 0, req);

/* Guard for the API routes. Ends the response itself on failure and returns
   null, so a handler is one `if (!session) return;` away from being protected. */
export async function requireSession(req, res) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    res.status(500).json({ error: "AUTH_SECRET is not configured on the server." });
    return null;
  }
  const claims = await verifySession(readCookie(req.headers.cookie), secret);
  if (!claims) {
    res.status(401).json({ error: "Not signed in." });
    return null;
  }
  return claims;
}
