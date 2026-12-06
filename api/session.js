import { getSession } from "./_lib/auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const session = await getSession(req);
    return res.status(200).json(session
      ? { authenticated: true, ...session.user, expiresAt: session.expiresAt }
      : { authenticated: false });
  } catch (error) {
    console.error("[session]", error.code ?? error.name);
    return res.status(503).json({ error: "Could not verify your session. Try again." });
  }
}
