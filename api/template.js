import { requireSession } from "./_lib/auth.js";
import { AppError, createCv, deleteCv, duplicateCv, getCv, saveCv } from "./_lib/cv-service.js";

const readId = (id) => {
  if (typeof id !== "string" || !id || id.length > 64) throw new AppError(400, "An id is required.");
  return id;
};

export default async function handler(req, res) {
  const session = await requireSession(req, res);
  if (!session) return;
  const userId = session.user.id;

  try {
    if (req.method === "GET") return res.status(200).json(await getCv(userId, readId(req.query?.id)));
    if (req.method === "DELETE") return res.status(200).json(await deleteCv(userId, readId(req.query?.id)));
    if (req.method === "POST" || req.method === "PUT") {
      let body;
      try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; }
      catch { throw new AppError(400, "Use a JSON request."); }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(400, "Use a JSON object.");
      if (req.method === "PUT") return res.status(200).json(await saveCv(userId, readId(req.query?.id), body));
      if (body.from !== undefined) {
        return res.status(201).json(await duplicateCv(userId, {
          cvId: readId(body.from), name: typeof body.name === "string" ? body.name : undefined,
          makeActive: body.makeActive === true,
        }));
      }
      if (!body.data) throw new AppError(400, "A CV document is required.");
      return res.status(201).json(await createCv(userId, { ...body, importing: false, makeActive: body.makeActive === true }));
    }
    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
    console.error("[template]", req.method, error.code ?? error.name);
    return res.status(500).json({ error: "The database could not be reached. Your changes were not saved." });
  }
}
