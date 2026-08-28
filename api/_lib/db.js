import { createClient } from "@libsql/client";

/* ------------------------------------------------------------------ */
/*  Turso                                                              */
/* ------------------------------------------------------------------ */

/* The workspace is stored normalised rather than as one JSON blob, so a folder
   and a template are real rows that can be deleted, counted and inspected from
   the Turso shell. Only `templates.data` is JSON, because the CV document is a
   free form tree the database has no reason to understand.

   There is one workspace, because there is one set of AUTH_ credentials. If
   this ever grows a second user, every table needs a user column and every
   query below needs a WHERE. */

let client = null;
let schemaReady = null;

export function db() {
  if (!client) {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url) throw new Error("TURSO_DATABASE_URL is not set.");
    client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  }
  return client;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS folders (
     id         TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     position   INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS templates (
     id         TEXT PRIMARY KEY,
     name       TEXT NOT NULL,
     folder_id  TEXT,
     position   INTEGER NOT NULL DEFAULT 0,
     updated_at INTEGER NOT NULL,
     data       TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS workspace (
     id        INTEGER PRIMARY KEY CHECK (id = 1),
     active_id TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS idx_templates_folder ON templates(folder_id)`,
];

/* Cached per warm lambda, and the cache is dropped on failure so a cold start
   that hit a transient error retries rather than caching the rejection. */
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = db()
      .batch(SCHEMA, "write")
      .catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

const parse = (raw) => {
  try { return JSON.parse(raw); } catch { return null; }
};

export async function loadWorkspace() {
  await ensureSchema();
  const c = db();
  const [folders, templates, ws] = await Promise.all([
    c.execute("SELECT id, name, created_at FROM folders ORDER BY position, created_at"),
    c.execute("SELECT id, name, folder_id, updated_at, data FROM templates ORDER BY position, updated_at"),
    c.execute("SELECT active_id FROM workspace WHERE id = 1"),
  ]);

  return {
    activeId: ws.rows[0]?.active_id ?? null,
    folders: folders.rows.map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: Number(r.created_at),
    })),
    // A row whose JSON will not parse is dropped rather than crashing the load:
    // losing one template beats the whole workspace failing to open.
    templates: templates.rows
      .map((r) => ({
        id: r.id,
        name: r.name,
        folderId: r.folder_id ?? null,
        updatedAt: Number(r.updated_at),
        data: parse(r.data),
      }))
      .filter((t) => t.data !== null),
  };
}

/* The client sends the workspace it wants to exist and this reconciles the
   tables to match: rows that vanished are deleted, rows that arrived are
   inserted, the rest are updated, and array order is written to `position`.
   It all goes in one batch, which libsql runs as a transaction, so a failure
   halfway leaves the previous state untouched rather than a half saved one.

   Reconciling beats a granular endpoint per action here because the client
   already computes the whole next state for every mutation. This way a dropped
   request costs one stale save, not a permanently diverged database. */
export async function saveWorkspace({ activeId, templates, folders }) {
  await ensureSchema();
  const c = db();

  const [haveF, haveT] = await Promise.all([
    c.execute("SELECT id FROM folders"),
    c.execute("SELECT id FROM templates"),
  ]);

  const keepF = new Set(folders.map((f) => f.id));
  const keepT = new Set(templates.map((t) => t.id));
  const now = Date.now();
  const stmts = [];

  for (const r of haveT.rows) if (!keepT.has(r.id)) stmts.push({ sql: "DELETE FROM templates WHERE id = ?", args: [r.id] });
  for (const r of haveF.rows) if (!keepF.has(r.id)) stmts.push({ sql: "DELETE FROM folders WHERE id = ?", args: [r.id] });

  folders.forEach((f, i) => stmts.push({
    sql: `INSERT INTO folders (id, name, position, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position`,
    args: [f.id, f.name, i, Number(f.createdAt) || now],
  }));

  templates.forEach((t, i) => stmts.push({
    sql: `INSERT INTO templates (id, name, folder_id, position, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name = excluded.name, folder_id = excluded.folder_id,
            position = excluded.position, updated_at = excluded.updated_at, data = excluded.data`,
    args: [t.id, t.name, t.folderId ?? null, i, Number(t.updatedAt) || now, JSON.stringify(t.data)],
  }));

  // A folder deleted in the same batch would leave a dangling folder_id, so
  // clear anything that no longer points at a real folder. groupTemplates on
  // the client tolerates it too, but the database should not carry the lie.
  stmts.push({ sql: "UPDATE templates SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM folders)" });

  stmts.push({
    sql: `INSERT INTO workspace (id, active_id) VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET active_id = excluded.active_id`,
    args: [activeId ?? null],
  });

  await c.batch(stmts, "write");
}

/* Structural only. The CV document itself is validated by validateCV on the
   client and normalised by normalizeCV on the way back in, so this just keeps
   anything that is not shaped like a workspace out of the tables. */
export function validateWorkspace(body) {
  if (!body || typeof body !== "object") return "Body must be a JSON object.";
  if (!Array.isArray(body.templates)) return "templates must be an array.";
  if (!Array.isArray(body.folders)) return "folders must be an array.";
  if (body.activeId != null && typeof body.activeId !== "string") return "activeId must be a string or null.";

  for (const [i, f] of body.folders.entries()) {
    if (!f || typeof f.id !== "string" || !f.id) return `folders[${i}].id must be a non-empty string.`;
    if (typeof f.name !== "string") return `folders[${i}].name must be a string.`;
  }
  for (const [i, t] of body.templates.entries()) {
    if (!t || typeof t.id !== "string" || !t.id) return `templates[${i}].id must be a non-empty string.`;
    if (typeof t.name !== "string") return `templates[${i}].name must be a string.`;
    if (t.folderId != null && typeof t.folderId !== "string") return `templates[${i}].folderId must be a string or null.`;
    if (!t.data || typeof t.data !== "object") return `templates[${i}].data must be an object.`;
  }
  if (new Set(body.folders.map((f) => f.id)).size !== body.folders.length) return "folders contains duplicate ids.";
  if (new Set(body.templates.map((t) => t.id)).size !== body.templates.length) return "templates contains duplicate ids.";
  return null;
}
