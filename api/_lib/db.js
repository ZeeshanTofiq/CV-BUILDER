import { createClient } from "@libsql/client";

/* ------------------------------------------------------------------ */
/*  Turso                                                              */
/* ------------------------------------------------------------------ */

/* The workspace is stored normalised rather than as one JSON blob, so a folder
   and a template are real rows that can be deleted, counted and inspected from
   the Turso shell. Only `templates.data` is JSON, because the CV document is a
   free form tree the database has no reason to understand.

   This lets startup load only the selected CV. Folder browsing reads the names
   and metadata in one location without touching the document column.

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
  `CREATE TABLE IF NOT EXISTS folder_parents (
     folder_id TEXT PRIMARY KEY,
     parent_id TEXT NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_folder_parents_parent ON folder_parents(parent_id)`,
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

const metaOf = (r) => ({
  id: r.id,
  name: r.name,
  folderId: r.folder_id ?? null,
  updatedAt: Number(r.updated_at),
});

/* ------------------------------------------------------------------ */
/*  Reading                                                            */
/* ------------------------------------------------------------------ */

/* Everything the browser needs to draw the folder grid and the CV tiles, and
   nothing it needs to render a document. Deliberately free of `data`: this is
   the request the app makes on every load, and it must not grow with the size
   of the CVs. */
export async function loadIndex() {
  await ensureSchema();
  const c = db();
  const [folders, templates, ws] = await Promise.all([
    c.execute("SELECT f.id, f.name, f.created_at, p.parent_id FROM folders f LEFT JOIN folder_parents p ON p.folder_id = f.id ORDER BY f.position, f.created_at"),
    c.execute("SELECT id, name, folder_id, updated_at FROM templates ORDER BY position, updated_at"),
    c.execute("SELECT active_id FROM workspace WHERE id = 1"),
  ]);

  return {
    activeId: ws.rows[0]?.active_id ?? null,
    folders: folders.rows.map(folderOf),
    templates: templates.rows.map(metaOf),
  };
}

/* The editor bootstraps from a single row, with a fallback for a stale pointer. */
export async function loadCurrent() {
  await ensureSchema();
  const result = await db().execute(
    `SELECT t.id, t.name, t.folder_id, t.updated_at, t.data, f.name AS folder_name
     FROM templates t LEFT JOIN folders f ON f.id = t.folder_id
     WHERE t.id = COALESCE(
       (SELECT selected.id FROM workspace w JOIN templates selected ON selected.id = w.active_id WHERE w.id = 1),
       (SELECT id FROM templates ORDER BY position, updated_at LIMIT 1)
     )`,
  );
  const row = result.rows[0];
  return { active: documentOf(row), activeId: row?.id ?? null };
}

const folderOf = (r) => ({
  id: r.id,
  name: r.name,
  parentId: r.parent_id ?? null,
  createdAt: Number(r.created_at),
});

export async function loadFolder(folderId) {
  await ensureSchema();
  const c = db();
  const [parent, folders, templates] = await c.batch([
    { sql: "SELECT id, name FROM folders WHERE id = ?", args: [folderId] },
    {
      sql: `SELECT f.id, f.name, f.created_at, p.parent_id
            FROM folders f LEFT JOIN folder_parents p ON p.folder_id = f.id
            WHERE p.parent_id IS ? ORDER BY f.position, f.created_at`,
      args: [folderId],
    },
    {
      sql: `SELECT id, name, folder_id, updated_at FROM templates
            WHERE folder_id IS ? OR (? IS NULL AND folder_id NOT IN (SELECT id FROM folders))
            ORDER BY position, updated_at`,
      args: [folderId, folderId],
    },
  ], "read");
  if (folderId !== null && !parent.rows.length) return null;
  return { folders: folders.rows.map(folderOf), templates: templates.rows.map(metaOf) };
}

/* Resolve only the ancestors required to locate matching items. */
export async function searchLibrary(term) {
  await ensureSchema();
  const result = await db().execute({
    sql: `WITH RECURSIVE
            matching_folders AS (
              SELECT f.id, f.name, f.created_at, p.parent_id
              FROM folders f LEFT JOIN folder_parents p ON p.folder_id = f.id
              WHERE instr(lower(f.name), lower(?)) > 0
            ),
            matching_cvs AS (
              SELECT t.id, t.name, f.id AS folder_id, t.updated_at
              FROM templates t LEFT JOIN folders f ON f.id = t.folder_id
              WHERE instr(lower(t.name), lower(?)) > 0
            ),
            ancestors(id) AS (
              SELECT parent_id FROM matching_folders WHERE parent_id IS NOT NULL
              UNION SELECT folder_id FROM matching_cvs WHERE folder_id IS NOT NULL
              UNION SELECT p.parent_id FROM folder_parents p JOIN ancestors a ON p.folder_id = a.id
            )
          SELECT 'folder' AS kind, id, name, parent_id, created_at, NULL AS folder_id, NULL AS updated_at
          FROM matching_folders
          UNION ALL
          SELECT 'cv', id, name, NULL, NULL, folder_id, updated_at FROM matching_cvs
          UNION ALL
          SELECT 'ancestor', f.id, f.name, p.parent_id, f.created_at, NULL, NULL
          FROM ancestors a JOIN folders f ON f.id = a.id
          LEFT JOIN folder_parents p ON p.folder_id = f.id`,
    args: [term, term],
  });

  const matches = { folders: [], templates: [], ancestors: [] };
  for (const row of result.rows) {
    if (row.kind === "cv") matches.templates.push(metaOf(row));
    else if (row.kind === "folder") matches.folders.push(folderOf(row));
    else matches.ancestors.push(folderOf(row));
  }
  return matches;
}

export async function updateLibrary({ action, id, name, folderId = null }) {
  await ensureSchema();
  const c = db();
  if (action === "create-folder") {
    const [created] = await c.batch([
      {
        sql: `INSERT INTO folders (id, name, position, created_at)
              SELECT ?, ?, COALESCE(MAX(position), -1) + 1, ? FROM folders
              HAVING ? IS NULL OR EXISTS (SELECT 1 FROM folders WHERE id = ?)
              ON CONFLICT(id) DO NOTHING`,
        args: [id, name, Date.now(), folderId, folderId],
      },
      {
        sql: `INSERT INTO folder_parents (folder_id, parent_id)
              SELECT ?, ? WHERE ? IS NOT NULL AND changes() = 1`,
        args: [id, folderId, folderId],
      },
    ], "write");
    return Boolean(created.rowsAffected);
  }

  if (action === "delete-folder") {
    const results = await c.batch([
      {
        sql: `UPDATE templates SET folder_id = (SELECT parent_id FROM folder_parents WHERE folder_id = ?)
              WHERE folder_id = ? AND EXISTS (SELECT 1 FROM folders WHERE id = ?)`,
        args: [id, id, id],
      },
      {
        sql: `UPDATE folder_parents SET parent_id = (SELECT parent_id FROM folder_parents WHERE folder_id = ?)
              WHERE parent_id = ? AND EXISTS (SELECT 1 FROM folder_parents WHERE folder_id = ?)`,
        args: [id, id, id],
      },
      { sql: "DELETE FROM folder_parents WHERE folder_id = ? OR parent_id = ?", args: [id, id] },
      { sql: "DELETE FROM folders WHERE id = ?", args: [id] },
    ], "write");
    return Boolean(results.at(-1).rowsAffected);
  }

  const statements = {
    "rename-folder": { sql: "UPDATE folders SET name = ? WHERE id = ?", args: [name, id] },
    "rename-cv": { sql: "UPDATE templates SET name = ? WHERE id = ?", args: [name, id] },
    "move-cv": {
      sql: "UPDATE templates SET folder_id = ? WHERE id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM folders WHERE id = ?))",
      args: [folderId, id, folderId, folderId],
    },
  };
  return Boolean((await c.execute(statements[action])).rowsAffected);
}

export function validateLibraryChange(body) {
  if (!body || !["create-folder", "delete-folder", "rename-folder", "rename-cv", "move-cv"].includes(body.action)) {
    return "Choose a valid library action.";
  }
  if (typeof body.id !== "string" || !body.id || body.id.length > 64) return "An id is required.";
  if (body.action.startsWith("rename") || body.action === "create-folder") {
    if (typeof body.name !== "string" || !body.name.trim()) return "Enter a name.";
  }
  if (body.folderId != null && (typeof body.folderId !== "string" || !body.folderId || body.folderId.length > 64)) {
    return "Choose a valid destination folder.";
  }
  return null;
}

const documentOf = (row) => {
  if (!row) return null;
  const data = parse(row.data);
  if (data === null) return null;
  return { ...metaOf(row), folderName: row.folder_name ?? null, data };
};

/* A row with unreadable JSON is treated as a missing document. */
export async function loadTemplate(id) {
  await ensureSchema();
  const r = await db().execute({
    sql: `SELECT t.id, t.name, t.folder_id, t.updated_at, t.data, f.name AS folder_name
          FROM templates t LEFT JOIN folders f ON f.id = t.folder_id WHERE t.id = ?`,
    args: [id],
  });
  return documentOf(r.rows[0]);
}

/* ------------------------------------------------------------------ */
/*  Writing: one template at a time                                    */
/* ------------------------------------------------------------------ */

const nextPosition = async (c) => {
  const r = await c.execute("SELECT COALESCE(MAX(position), -1) + 1 AS next FROM templates");
  return Number(r.rows[0]?.next ?? 0);
};

export async function createTemplate({ id, name, folderId, data }) {
  await ensureSchema();
  const c = db();
  const now = Date.now();
  const result = await c.execute({
    sql: `INSERT INTO templates (id, name, folder_id, position, updated_at, data)
          SELECT ?, COALESCE(?, 'CV ' || (COUNT(*) + 1)),
                 (SELECT id FROM folders WHERE id = ?),
                 COALESCE(MAX(position), -1) + 1, ?, ?
          FROM templates RETURNING name, folder_id`,
    args: [id, name, folderId ?? null, now, JSON.stringify(data)],
  });
  const row = result.rows[0];
  return { id, name: row.name, folderId: row.folder_id ?? null, updatedAt: now };
}

/* The document never leaves the database. Duplicating a CV you have not opened
   used to mean downloading it and posting it straight back; SELECT into INSERT
   keeps the whole copy server side. */
export async function copyTemplate({ fromId, id, name }) {
  await ensureSchema();
  const c = db();
  const now = Date.now();
  const r = await c.execute({
    sql: `INSERT INTO templates (id, name, folder_id, position, updated_at, data)
          SELECT ?, ?, folder_id, ?, ?, data FROM templates WHERE id = ?`,
    args: [id, name, await nextPosition(c), now, fromId],
  });
  if (!r.rowsAffected) return null;

  const back = await c.execute({ sql: "SELECT folder_id FROM templates WHERE id = ?", args: [id] });
  return { id, name, folderId: back.rows[0]?.folder_id ?? null, updatedAt: now };
}

/* Saves the open CV. Returns the new updatedAt, or null if the row is gone —
   deleted in another tab, say — so the caller can say so instead of silently
   writing nothing. */
export async function saveTemplate(id, { name, folderId, data }) {
  await ensureSchema();
  const now = Date.now();
  const sets = ["updated_at = ?", "data = ?"];
  const args = [now, JSON.stringify(data)];
  if (name !== undefined) { sets.push("name = ?"); args.push(name); }
  if (folderId !== undefined) { sets.push("folder_id = ?"); args.push(folderId ?? null); }
  args.push(id);

  const r = await db().execute({ sql: `UPDATE templates SET ${sets.join(", ")} WHERE id = ?`, args });
  return r.rowsAffected ? now : null;
}

export async function setActive(id) {
  await ensureSchema();
  await db().execute({
    sql: `INSERT INTO workspace (id, active_id) VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET active_id = excluded.active_id`,
    args: [id ?? null],
  });
}

export async function deleteTemplate(id) {
  await ensureSchema();
  const [deleted] = await db().batch([
    { sql: "DELETE FROM templates WHERE id = ?", args: [id] },
    { sql: "UPDATE workspace SET active_id = NULL WHERE id = 1 AND active_id = ?", args: [id] },
  ], "write");
  return Boolean(deleted.rowsAffected);
}

/* ------------------------------------------------------------------ */
/*  Writing: structure                                                 */
/* ------------------------------------------------------------------ */

/* Folders, CV names, which folder each CV sits in, the order of both, and the
   active id. Everything except the documents.

   Templates here are updated, never inserted and never deleted. The client
   that calls this is holding metadata only, so a row this created would be a
   CV with no document, and a row this deleted would take a document the client
   never had with it. Creation and deletion are their own endpoints, by id. */
/* Both arrays are optional. Opening a CV only moves the active pointer, and
   that is by far the most frequent write here, so it should not have to resend
   the name and position of every folder and CV to say so. */
export async function saveStructure({ activeId, templates, folders }) {
  await ensureSchema();
  const c = db();

  const now = Date.now();
  const stmts = [];

  if (folders) {
    const have = await c.execute("SELECT id FROM folders");
    const keep = new Set(folders.map((f) => f.id));
    for (const r of have.rows) {
      if (!keep.has(r.id)) stmts.push({ sql: "DELETE FROM folders WHERE id = ?", args: [r.id] });
    }
  }

  (folders ?? []).forEach((f, i) => stmts.push({
    sql: `INSERT INTO folders (id, name, position, created_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position`,
    args: [f.id, f.name, i, Number(f.createdAt) || now],
  }));

  (templates ?? []).forEach((t, i) => stmts.push({
    sql: "UPDATE templates SET name = ?, folder_id = ?, position = ? WHERE id = ?",
    args: [t.name, t.folderId ?? null, i, t.id],
  }));

  // A folder deleted in the same batch would leave a dangling folder_id, so
  // clear anything that no longer points at a real folder. The client tolerates
  // it too, but the database should not carry the lie.
  if (folders) {
    stmts.push({ sql: "DELETE FROM folder_parents WHERE folder_id NOT IN (SELECT id FROM folders) OR parent_id NOT IN (SELECT id FROM folders)" });
    stmts.push({ sql: "UPDATE templates SET folder_id = NULL WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM folders)" });
  }

  stmts.push({
    sql: `INSERT INTO workspace (id, active_id) VALUES (1, ?)
          ON CONFLICT(id) DO UPDATE SET active_id = excluded.active_id`,
    args: [activeId ?? null],
  });

  await c.batch(stmts, "write");
}

/* ------------------------------------------------------------------ */
/*  Validation                                                         */
/* ------------------------------------------------------------------ */

/* Structural only. The CV document itself is validated by validateCV on the
   client and normalised by normalizeCV on the way back in, so these just keep
   anything that is not shaped like a workspace out of the tables. */
export function validateStructure(body) {
  if (!body || typeof body !== "object") return "Body must be a JSON object.";
  if (body.templates !== undefined && !Array.isArray(body.templates)) return "templates must be an array.";
  if (body.folders !== undefined && !Array.isArray(body.folders)) return "folders must be an array.";
  if (body.activeId != null && typeof body.activeId !== "string") return "activeId must be a string or null.";

  for (const [i, f] of (body.folders ?? []).entries()) {
    if (!f || typeof f.id !== "string" || !f.id) return `folders[${i}].id must be a non-empty string.`;
    if (typeof f.name !== "string") return `folders[${i}].name must be a string.`;
  }
  for (const [i, t] of (body.templates ?? []).entries()) {
    if (!t || typeof t.id !== "string" || !t.id) return `templates[${i}].id must be a non-empty string.`;
    if (typeof t.name !== "string") return `templates[${i}].name must be a string.`;
    if (t.folderId != null && typeof t.folderId !== "string") return `templates[${i}].folderId must be a string or null.`;
  }
  if (body.folders && new Set(body.folders.map((f) => f.id)).size !== body.folders.length) return "folders contains duplicate ids.";
  if (body.templates && new Set(body.templates.map((t) => t.id)).size !== body.templates.length) return "templates contains duplicate ids.";
  return null;
}

// Roughly a megabyte of JSON. A CV is a few tens of kilobytes; anything near
// this is a mistake or an attack, and it is cheaper to refuse than to store.
const MAX_DOC_BYTES = 1_000_000;

export function validateDoc(body) {
  if (!body || typeof body !== "object") return "Body must be a JSON object.";
  if (!body.data || typeof body.data !== "object" || Array.isArray(body.data)) return "data must be an object.";
  if (body.name !== undefined && typeof body.name !== "string") return "name must be a string.";
  if (body.folderId !== undefined && body.folderId !== null && typeof body.folderId !== "string") {
    return "folderId must be a string or null.";
  }
  if (JSON.stringify(body.data).length > MAX_DOC_BYTES) return "That CV is too large to store.";
  return null;
}
