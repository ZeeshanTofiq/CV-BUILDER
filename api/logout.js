import { clearSessionCookie } from "./_lib/session.js";

/* POST rather than GET so a stray link or prefetch cannot sign you out. */
export default function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  res.setHeader("Set-Cookie", clearSessionCookie(req));
  return res.status(200).json({ ok: true });
}
