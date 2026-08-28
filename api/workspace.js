import { requireSession } from "./_lib/session.js";
import { loadWorkspace, saveWorkspace, validateWorkspace } from "./_lib/db.js";

export default async function handler(req, res) {
  // This is the real gate. The static shell is just markup; every byte of CV
  // data enters and leaves through here, and here you need a valid session.
  if (!(await requireSession(req, res))) return;

  res.setHeader("Cache-Control", "no-store");

  try {
    if (req.method === "GET") {
      return res.status(200).json(await loadWorkspace());
    }

    if (req.method === "PUT") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const problem = validateWorkspace(body);
      if (problem) return res.status(400).json({ error: problem });
      await saveWorkspace(body);
      return res.status(200).json({ ok: true, savedAt: Date.now() });
    }

    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (e) {
    // Logged in full for the Vercel dashboard, summarised for the client: the
    // message can carry connection details that should not reach a browser.
    console.error("[workspace]", req.method, e);
    return res.status(500).json({ error: "The database could not be reached. Your changes were not saved." });
  }
}
