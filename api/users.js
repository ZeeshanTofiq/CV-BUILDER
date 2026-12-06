import { randomUUID } from "node:crypto";
import { requireSession } from "./_lib/auth.js";
import { addUser, listUsers, resetUserPassword } from "./_lib/db.js";
import { hashPassword, normalizeEmail, validEmail, validPassword } from "./_lib/password.js";

export default async function handler(req, res) {
  const session = await requireSession(req, res);
  if (!session) return;
  if (session.user.role !== "admin") return res.status(403).json({ error: "Only administrators can manage users." });

  try {
    if (req.method === "GET") return res.status(200).json({ users: await listUsers(session.user.id) });

    if (req.method === "POST" || req.method === "PATCH") {
      if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return res.status(415).json({ error: "Use a JSON request." });
      }
      let body = req.body;
      if (typeof body === "string") {
        try { body = JSON.parse(body); } catch { body = null; }
      }
      if (!validPassword(body?.password)) return res.status(400).json({ error: "Use a password between 12 and 256 characters." });

      if (req.method === "PATCH") {
        const targetId = req.query?.id;
        if (typeof targetId !== "string" || !targetId || targetId.length > 64) {
          return res.status(400).json({ error: "Choose an account." });
        }
        const changed = await resetUserPassword(session.user.id, session.id, targetId, await hashPassword(body.password));
        if (!changed) return res.status(404).json({ error: "Could not change that password. Refresh the list and try again." });
        return res.status(200).json({ ok: true });
      }

      const name = typeof body.name === "string" ? body.name.trim() : null;
      const email = normalizeEmail(body.email);
      const role = body.role ?? "user";
      if (body.name !== undefined && (!name || name.length > 100)) {
        return res.status(400).json({ error: "Enter a name between 1 and 100 characters." });
      }
      if (!validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
      if (role !== "user" && role !== "admin") return res.status(400).json({ error: "Choose a valid account role." });
      const created = await addUser(session.user.id, session.id, {
        id: randomUUID(), name, email, passwordHash: await hashPassword(body.password), role,
      });
      if (!created) return res.status(409).json({ error: "An account already uses that email." });
      return res.status(201).json(created);
    }

    res.setHeader("Allow", "GET, POST, PATCH");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    console.error("[users]", error.code ?? error.name);
    return res.status(503).json({ error: "Could not access user management. Try again." });
  }
}
