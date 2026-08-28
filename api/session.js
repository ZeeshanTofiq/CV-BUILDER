import { readCookie, verifySession } from "./_lib/session.js";

/* Always 200. "Are you signed in" is a question, not an error, and the client
   uses the answer to choose between the login screen and the app. */
export default async function handler(req, res) {
  const claims = await verifySession(readCookie(req.headers.cookie), process.env.AUTH_SECRET);
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json(
    claims ? { authenticated: true, email: claims.sub, expiresAt: claims.exp } : { authenticated: false }
  );
}
