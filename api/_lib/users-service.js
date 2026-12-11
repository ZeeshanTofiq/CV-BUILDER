import { randomUUID } from "node:crypto";
import { addUser, editUser, getUser, resetUserPassword } from "./db.js";
import { hashPassword, normalizeEmail, validEmail, validPassword } from "./password.js";
import { AppError } from "./cv-service.js";

export function requireAdmin(actor) {
  if (actor.user.role !== "admin" || actor.user.disabledAt != null) {
    throw new AppError(403, "Only active administrators can manage users.");
  }
}

function userFields(input) {
  const fields = {};
  if (input.name !== undefined) {
    fields.name = typeof input.name === "string" ? input.name.trim() : "";
    if (!fields.name || fields.name.length > 100) throw new AppError(400, "Enter a name between 1 and 100 characters.");
  }
  if (input.email !== undefined) {
    fields.email = normalizeEmail(input.email);
    if (!validEmail(fields.email)) throw new AppError(400, "Enter a valid email address.");
  }
  if (input.role !== undefined) {
    if (!["user", "admin"].includes(input.role)) throw new AppError(400, "Choose a valid account role.");
    fields.role = input.role;
  }
  if (input.disabled !== undefined) {
    if (typeof input.disabled !== "boolean") throw new AppError(400, "Choose an account status.");
    fields.disabled = input.disabled;
  }
  return fields;
}

export async function createUser(actor, input) {
  requireAdmin(actor);
  const fields = userFields(input);
  if (!fields.email) throw new AppError(400, "Enter a valid email address.");
  if (!validPassword(input.password)) throw new AppError(400, "Use a password between 12 and 256 characters.");
  const created = await addUser(actor.user.id, actor.id, {
    id: randomUUID(), name: fields.name ?? null, email: fields.email, role: fields.role ?? "user",
    passwordHash: await hashPassword(input.password),
  });
  if (!created) throw new AppError(409, "Could not create that account. Check permissions and email availability.");
  return created;
}

export async function updateUser(actor, userId, input) {
  requireAdmin(actor);
  const fields = userFields(input);
  if (!Object.keys(fields).length) throw new AppError(400, "Supply at least one account field to update.");
  const outcome = await editUser(actor.user.id, actor.id, userId, fields);
  if (outcome === "not_found") throw new AppError(404, "That account could not be found.");
  if (outcome === "self_lockout") throw new AppError(409, "You cannot deactivate or demote your own account.");
  if (outcome === "email_conflict") throw new AppError(409, "An account already uses that email.");
  return getUser(userId);
}

export async function changePassword(actor, userId, password) {
  requireAdmin(actor);
  if (!validPassword(password)) throw new AppError(400, "Use a password between 12 and 256 characters.");
  if (!(await resetUserPassword(actor.user.id, actor.id, userId, await hashPassword(password)))) {
    throw new AppError(404, "Could not change that password. Check your permissions and the account.");
  }
  return { ok: true };
}
