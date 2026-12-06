import { requireSession } from "./_lib/auth.js";
import { loadCurrent, loadFolder, loadIndex, loadTemplate, saveStructure, searchLibrary, updateLibrary, validateLibraryChange, validateStructure } from "./_lib/db.js";

/* GET ?current=1 opens the selected CV. GET ?folder=ID lists only direct
   children, with an empty ID for the root. PATCH changes one library item.
   GET and PUT without a scope retain the original workspace contract. */
export default async function handler(req, res) {
  // This is the real gate. The static shell is just markup; every byte of CV
  // data enters and leaves through here and /api/template, and here you need a
  // valid session.
  const session = await requireSession(req, res);
  if (!session) return;
  const userId = session.user.id;

  res.setHeader("Cache-Control", "no-store");

  try {
    if (req.method === "GET") {
      if (req.query?.current === "1") return res.status(200).json(await loadCurrent(userId));
      const search = req.query?.q;
      if (search !== undefined) {
        if (typeof search !== "string" || !search.trim() || search.length > 200) {
          return res.status(400).json({ error: "Enter a search term between 1 and 200 characters." });
        }
        return res.status(200).json(await searchLibrary(userId, search.trim()));
      }
      const folderId = req.query?.folder;
      if (folderId !== undefined) {
        if (typeof folderId !== "string" || folderId.length > 64) {
          return res.status(400).json({ error: "Choose a valid folder." });
        }
        const contents = await loadFolder(userId, folderId || null);
        if (!contents) return res.status(404).json({ error: "That folder no longer exists." });
        return res.status(200).json(contents);
      }
      const index = await loadIndex(userId);

      /* The one document the browser is certain to need is the one it is about
         to render, so it ships with the index rather than costing a second
         round trip after it. Every other document stays where it is until
         someone opens it. */
      if (req.query?.withActive && index.templates.length) {
        const openId = index.templates.some((t) => t.id === index.activeId)
          ? index.activeId
          : index.templates[0].id;
        const active = await loadTemplate(userId, openId);
        if (active) return res.status(200).json({ ...index, activeId: openId, active });
      }

      return res.status(200).json(index);
    }

    if (req.method === "PATCH") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const problem = validateLibraryChange(body);
      if (problem) return res.status(400).json({ error: problem });
      if (!(await updateLibrary(userId, body))) {
        return res.status(404).json({ error: "The CV or folder could not be found." });
      }
      return res.status(200).json({ ok: true });
    }

    if (req.method === "PUT") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const problem = validateStructure(body);
      if (problem) return res.status(400).json({ error: problem });
      await saveStructure(userId, body);
      return res.status(200).json({ ok: true, savedAt: Date.now() });
    }

    res.setHeader("Allow", "GET, PUT, PATCH");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    // Logged in full for the Vercel dashboard, summarised for the client: the
    // message can carry connection details that should not reach a browser.
    console.error("[workspace]", req.method, error.code ?? error.name);
    return res.status(500).json({
      error: req.method === "GET"
        ? "Could not load your CV library. Try again."
        : "The database could not be reached. Your changes were not saved.",
    });
  }
}
