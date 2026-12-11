import { requireSession } from "./_lib/auth.js";
import { AppError, listLayouts } from "./_lib/cv-service.js";

export default async function handler(req, res) {
  const session = await requireSession(req, res);
  if (!session) return;
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    return res.status(200).json(await listLayouts(session.user.id));
  } catch (error) {
    if (error instanceof AppError) return res.status(error.status).json({ error: error.message });
    console.error("[layouts]", error.code ?? error.name);
    return res.status(503).json({ error: "Could not load CV templates." });
  }
}
