import { requireSession } from "./_lib/auth.js";
import { getUser, listUsers, loadIndex } from "./_lib/db.js";
import { AppError } from "./_lib/cv-service.js";
import { changePassword, createUser, requireAdmin, updateUser } from "./_lib/users-service.js";

export default async function handler(req, res) {
  const session = await requireSession(req, res);
  if (!session) return;
  try {
    requireAdmin(session);
    const userId = req.query?.id;
    if (userId !== undefined && (typeof userId !== "string" || !userId || userId.length > 64)) {
      throw new AppError(400, "Choose an account.");
    }
    if (req.method === "GET") {
      if (!userId) return res.status(200).json({ users: await listUsers(session.user.id) });
      const user = await getUser(userId);
      if (!user) throw new AppError(404, "That account could not be found.");
      return res.status(200).json(req.query?.cvs === "1" ? await loadIndex(userId) : user);
    }

    if (req.method === "POST" || req.method === "PATCH") {
      if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
        throw new AppError(415, "Use a JSON request.");
      }
      let body;
      try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; }
      catch { throw new AppError(400, "Use a JSON request."); }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError(400, "Use a JSON object.");
      if (req.method === "POST") return res.status(201).json(await createUser(session, body));
      if (!userId) throw new AppError(400, "Choose an account.");
      if (body.password !== undefined) return res.status(200).json(await changePassword(session, userId, body.password));
      return res.status(200).json(await updateUser(session, userId, body));
    }

    res.setHeader("Allow", "GET, POST, PATCH");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
    console.error("[users]", error.code ?? error.name);
    return res.status(503).json({ error: "Could not access user management. Try again." });
  }
}
