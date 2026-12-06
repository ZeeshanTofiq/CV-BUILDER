import { findSessionUser } from "./db.js";
import { readCookie, verifySession } from "./session.js";

export async function getSession(req) {
  const claims = await verifySession(readCookie(req.headers.cookie), process.env.AUTH_SECRET);
  const expected = req.headers["x-cv-account"];
  if (!claims || (expected && expected !== claims.sub)) return null;
  const user = await findSessionUser(claims.sub, claims.sid);
  return user ? { user, id: claims.sid, expiresAt: claims.exp } : null;
}

export async function requireSession(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const session = await getSession(req);
    if (session) return session;
    res.status(401).json({ error: "Please sign in again." });
  } catch (error) {
    console.error("[auth]", error.code ?? error.name);
    res.status(503).json({ error: "Could not verify your session. Try again." });
  }
  return null;
}
