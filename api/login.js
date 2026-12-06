import { createHash, randomUUID } from "node:crypto";
import { createSession, findLogin, recordLoginAttempt } from "./_lib/db.js";
import { normalizeEmail, validEmail, verifyPassword } from "./_lib/password.js";
import { SESSION_TTL_SECONDS, signSession, setSessionCookie } from "./_lib/session.js";

const loginKey = (kind, value) => createHash("sha256").update(`${kind}:${value}`).digest("hex");

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json")) {
    return res.status(415).json({ error: "Sign in requires a JSON request." });
  }
  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const email = normalizeEmail(body?.email);
  const password = body?.password;
  const mismatch = { error: "That email and password do not match." };
  if (!validEmail(email) || typeof password !== "string" || !password || password.length > 256) {
    return res.status(401).json(mismatch);
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) return res.status(503).json({ error: "Sign in is unavailable." });

  try {
    const forwarded = req.headers["x-vercel-forwarded-for"];
    const client = typeof forwarded === "string" ? forwarded.split(",")[0].trim() : req.socket?.remoteAddress;
    const allowed = await recordLoginAttempt([loginKey("email", email), loginKey("client", client || "unknown")]);
    if (!allowed) return res.status(429).json({ error: "Too many sign-in attempts. Try again in 15 minutes." });

    const account = await findLogin(email);
    if (!(await verifyPassword(password, account?.password_hash)) || !account) return res.status(401).json(mismatch);

    const sessionId = randomUUID();
    const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
    const token = await signSession(account.id, sessionId, expiresAt, secret);
    if (!(await createSession(account.id, sessionId, expiresAt, account.password_hash))) {
      return res.status(401).json(mismatch);
    }
    res.setHeader("Set-Cookie", setSessionCookie(req, token));
    return res.status(200).json({ id: account.id, email: account.email, role: account.role });
  } catch (error) {
    console.error("[login]", error.code ?? error.name);
    return res.status(503).json({ error: "Sign in is unavailable. Try again." });
  }
}
