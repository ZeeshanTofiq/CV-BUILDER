import { requireSession } from "./_lib/session.js";
import { loadIndex, loadTemplate, saveStructure, validateStructure } from "./_lib/db.js";

/* The index: folders, CV names, and which CV is open. No CV documents — those
   come from /api/template, one at a time, when something actually opens one.

   GET  /api/workspace              the index alone
   GET  /api/workspace?withActive=1 the index plus the open CV's document
   PUT  /api/workspace              folders, names, filing and order; never data */
export default async function handler(req, res) {
  // This is the real gate. The static shell is just markup; every byte of CV
  // data enters and leaves through here and /api/template, and here you need a
  // valid session.
  if (!(await requireSession(req, res))) return;

  res.setHeader("Cache-Control", "no-store");

  try {
    if (req.method === "GET") {
      const index = await loadIndex();

      /* The one document the browser is certain to need is the one it is about
         to render, so it ships with the index rather than costing a second
         round trip after it. Every other document stays where it is until
         someone opens it. */
      if (req.query?.withActive && index.templates.length) {
        const openId = index.templates.some((t) => t.id === index.activeId)
          ? index.activeId
          : index.templates[0].id;
        const active = await loadTemplate(openId);
        if (active) return res.status(200).json({ ...index, activeId: openId, active });
      }

      return res.status(200).json(index);
    }

    if (req.method === "PUT") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const problem = validateStructure(body);
      if (problem) return res.status(400).json({ error: problem });
      await saveStructure(body);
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
