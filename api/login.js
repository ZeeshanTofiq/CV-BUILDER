import { safeEqual, signSession, setSessionCookie } from "./_lib/session.js";

/* Credentials live in AUTH_EMAIL and AUTH_PASSWORD and are compared here, on
   the server. They are never sent to the browser and never appear in the
   bundle. */
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const { AUTH_EMAIL, AUTH_PASSWORD, AUTH_SECRET } = process.env;
  if (!AUTH_EMAIL || !AUTH_PASSWORD || !AUTH_SECRET) {
    return res.status(500).json({ error: "Sign in is not configured. AUTH_EMAIL, AUTH_PASSWORD and AUTH_SECRET must be set." });
  }

  const body = typeof req.body === "string" ? safeParse(req.body) : req.body;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");

  // Both comparisons always run. && would short circuit on a wrong email and
  // make a wrong password measurably slower, which leaks which half was right.
  const emailOk = safeEqual(email, AUTH_EMAIL.trim().toLowerCase());
  const passwordOk = safeEqual(password, AUTH_PASSWORD);
  if (!emailOk || !passwordOk) {
    return res.status(401).json({ error: "That email and password do not match." });
  }

  res.setHeader("Set-Cookie", setSessionCookie(req, await signSession(email, AUTH_SECRET)));
  return res.status(200).json({ ok: true, email });
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}
