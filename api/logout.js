import { clearSessionCookie, readCookie, verifySession } from "./_lib/session.js";
import { deleteSession } from "./_lib/db.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const claims = await verifySession(readCookie(req.headers.cookie), process.env.AUTH_SECRET);
  const expected = req.headers["x-cv-account"];
  if (claims && expected && expected !== claims.sub) return res.status(200).json({ ok: true });

  try {
    if (claims) await deleteSession(claims.sub, claims.sid);
    res.setHeader("Set-Cookie", clearSessionCookie(req));
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("[logout]", error.code ?? error.name);
    res.setHeader("Set-Cookie", clearSessionCookie(req));
    return res.status(503).json({ error: "Could not revoke the session. The browser cookie was cleared." });
  }
}
