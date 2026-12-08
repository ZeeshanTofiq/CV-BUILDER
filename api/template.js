import { randomUUID } from "node:crypto";
import { DEFAULT_TEMPLATE_ID } from "../shared/cv-templates.js";
import { requireSession } from "./_lib/auth.js";
import {
  copyTemplate,
  createTemplate,
  deleteTemplate,
  loadTemplate,
  saveTemplate,
  validateDoc,
} from "./_lib/db.js";

/* One CV document, by id. This is the only route that moves a CV document, and
   it never moves more than one.

   GET    /api/template?id=X   read it
   POST   /api/template        create: { name, folderId, data }
                               duplicate: { from, name } — the copy is made in
                               the database, so the document is never downloaded
                               either form takes makeActive to open it too
   PUT    /api/template?id=X   save: { data, name?, folderId? }
   DELETE /api/template?id=X   remove it

   The id is a query parameter rather than a path segment because the dev server
   in vite-plugin-vercel-dev.js resolves /api/<name> to api/<name>.js and has no
   dynamic segment support. One file, identical in dev and on Vercel. */

const newId = () => randomUUID().replace(/-/g, "").slice(0, 10);

const readId = (req) => {
  const id = req.query?.id;
  return typeof id === "string" && id && id.length <= 64 ? id : null;
};

export default async function handler(req, res) {
  const session = await requireSession(req, res);
  if (!session) return;
  const userId = session.user.id;

  res.setHeader("Cache-Control", "no-store");

  try {
    if (req.method === "GET") {
      const id = readId(req);
      if (!id) return res.status(400).json({ error: "An id is required." });

      const t = await loadTemplate(userId, id);
      if (!t) return res.status(404).json({ error: "That CV no longer exists." });
      return res.status(200).json(t);
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim() : null;

      if (body?.from) {
        if (typeof body.from !== "string") return res.status(400).json({ error: "from must be a string." });
        const copy = await copyTemplate(userId, { fromId: body.from, id: newId(), name: name ?? "Untitled CV", makeActive: body.makeActive === true });
        if (!copy) return res.status(404).json({ error: "The CV being copied no longer exists." });
        return res.status(201).json(copy);
      }

      const problem = validateDoc(body);
      if (problem) return res.status(400).json({ error: problem });
      const made = await createTemplate(userId, {
        id: newId(),
        name: name ?? (body.numberedName === true ? null : "Untitled CV"),
        folderId: body.folderId ?? null,
        data: {
          ...body.data,
          settings: { ...body.data.settings, templateId: DEFAULT_TEMPLATE_ID },
        },
        makeActive: body.makeActive === true,
      });
      return res.status(201).json(made);
    }

    if (req.method === "PUT") {
      const id = readId(req);
      if (!id) return res.status(400).json({ error: "An id is required." });

      const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const problem = validateDoc(body);
      if (problem) return res.status(400).json({ error: problem });

      const savedAt = await saveTemplate(userId, id, {
        data: body.data,
        name: body.name,
        folderId: body.folderId,
      });
      // Gone since the tab last looked: 404 rather than a silent no-op, so the
      // client can tell the user their save had nowhere to land.
      if (savedAt === null) return res.status(404).json({ error: "That CV no longer exists. It may have been deleted." });
      return res.status(200).json({ ok: true, id, updatedAt: savedAt });
    }

    if (req.method === "DELETE") {
      const id = readId(req);
      if (!id) return res.status(400).json({ error: "An id is required." });

      const gone = await deleteTemplate(userId, id);
      if (!gone) return res.status(404).json({ error: "That CV no longer exists." });
      return res.status(200).json({ ok: true, id });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    console.error("[template]", req.method, error.code ?? error.name);
    return res.status(500).json({ error: "The database could not be reached. Your changes were not saved." });
  }
}
