import { createClient } from "@libsql/client";
import { DEFAULT_TEMPLATE_ID, isLayoutId, isTemplateId } from "../../shared/cv-templates.js";

/* ------------------------------------------------------------------ */
/*  Turso                                                              */
/* ------------------------------------------------------------------ */

/* The workspace is stored normalised rather than as one JSON blob, so a folder
   and a template are real rows that can be deleted, counted and inspected from
   the Turso shell. Only `templates.data` is JSON, because the CV document is a
   free form tree the database has no reason to understand.

   This lets startup load only the selected CV. Folder browsing reads the names
   and metadata in one location without touching the document column. Rows in the active tables are keyed by account.
   The original tables are retained as the source of the one-time migration. */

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
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS user_profiles (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS user_sessions (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_sessions_expiry ON user_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS login_limits (
     key TEXT PRIMARY KEY,
     expires_at INTEGER NOT NULL,
     attempts INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_login_limits_expiry ON login_limits(expires_at)`,
  `CREATE TABLE IF NOT EXISTS user_folders (
     user_id TEXT NOT NULL REFERENCES users(id),
     id TEXT NOT NULL,
     name TEXT NOT NULL,
     position INTEGER NOT NULL,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (user_id, id)
   )`,
  `CREATE TABLE IF NOT EXISTS user_folder_parents (
     user_id TEXT NOT NULL,
     folder_id TEXT NOT NULL,
     parent_id TEXT NOT NULL,
     PRIMARY KEY (user_id, folder_id),
     FOREIGN KEY (user_id, folder_id) REFERENCES user_folders(user_id, id) ON DELETE CASCADE,
     FOREIGN KEY (user_id, parent_id) REFERENCES user_folders(user_id, id) ON DELETE CASCADE
   )`,
  `CREATE INDEX IF NOT EXISTS idx_user_folder_parent ON user_folder_parents(user_id, parent_id)`,
  `CREATE TABLE IF NOT EXISTS user_templates (
     user_id TEXT NOT NULL REFERENCES users(id),
     id TEXT NOT NULL,
     name TEXT NOT NULL,
     folder_id TEXT,
     position INTEGER NOT NULL,
     updated_at INTEGER NOT NULL,
     data TEXT NOT NULL,
     PRIMARY KEY (user_id, id),
     FOREIGN KEY (user_id, folder_id) REFERENCES user_folders(user_id, id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_user_templates_folder ON user_templates(user_id, folder_id, position)`,
  `CREATE TABLE IF NOT EXISTS user_workspace (
     user_id TEXT PRIMARY KEY REFERENCES users(id),
     active_id TEXT,
     FOREIGN KEY (user_id, active_id) REFERENCES user_templates(user_id, id)
   )`,
  `CREATE TABLE IF NOT EXISTS disabled_users (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     disabled_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS user_cv_layouts (
     user_id TEXT NOT NULL REFERENCES users(id),
     id TEXT NOT NULL,
     name TEXT NOT NULL,
     design TEXT NOT NULL,
     PRIMARY KEY (user_id, id)
   )`,
  `CREATE TABLE IF NOT EXISTS user_cv_layout_defaults (
     user_id TEXT PRIMARY KEY REFERENCES users(id),
     layout_id TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS mcp_audit (
     id TEXT PRIMARY KEY,
     actor_id TEXT NOT NULL REFERENCES users(id),
     action TEXT NOT NULL,
     target_id TEXT,
     status TEXT NOT NULL,
     started_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS idx_mcp_audit_actor ON mcp_audit(actor_id, started_at)`,
  `CREATE TABLE IF NOT EXISTS oauth_codes (
     code_hash TEXT PRIMARY KEY,
     ticket_id TEXT NOT NULL UNIQUE,
     user_id TEXT NOT NULL REFERENCES users(id),
     session_id TEXT NOT NULL,
     client_id TEXT NOT NULL,
     redirect_uri TEXT NOT NULL,
     resource TEXT NOT NULL,
     challenge TEXT NOT NULL,
     scope TEXT NOT NULL,
     expires_at INTEGER NOT NULL,
     used_at INTEGER
   )`,
  `CREATE INDEX IF NOT EXISTS idx_oauth_codes_expiry ON oauth_codes(expires_at)`,
  `CREATE TABLE IF NOT EXISTS oauth_clients (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     redirect_uris TEXT NOT NULL,
     scope TEXT NOT NULL,
     auth_method TEXT NOT NULL,
     secret_hash TEXT,
     created_at INTEGER NOT NULL
   )`,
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

export async function provisionFirstAdmin({ id, email, passwordHash }) {
  await ensureSchema();
  const tx = await db().transaction("write");
  try {
    const existing = await tx.execute("SELECT email, role FROM users ORDER BY created_at LIMIT 1");
    if (existing.rows.length) {
      const first = existing.rows[0];
      if (first.email !== email || first.role !== "admin") throw new Error("This database already has accounts.");
      return false;
    }

    await tx.batch([
      {
        sql: "INSERT INTO users (id, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)",
        args: [id, email, passwordHash, Date.now()],
      },
      {
        sql: `INSERT INTO user_folders (user_id, id, name, position, created_at)
              SELECT ?, id, name, position, created_at FROM folders`,
        args: [id],
      },
      {
        sql: `INSERT INTO user_folder_parents (user_id, folder_id, parent_id)
              SELECT ?, p.folder_id, p.parent_id FROM folder_parents p
              JOIN folders child ON child.id = p.folder_id JOIN folders parent ON parent.id = p.parent_id`,
        args: [id],
      },
      {
        sql: `INSERT INTO user_templates (user_id, id, name, folder_id, position, updated_at, data)
              SELECT ?, t.id, t.name, f.id, t.position, t.updated_at, t.data
              FROM templates t LEFT JOIN folders f ON f.id = t.folder_id`,
        args: [id],
      },
      {
        sql: `INSERT INTO user_workspace (user_id, active_id)
              SELECT ?, t.id FROM workspace w LEFT JOIN templates t ON t.id = w.active_id WHERE w.id = 1`,
        args: [id],
      },
    ]);
    await tx.commit();
    return true;
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

export async function findLogin(email) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT id, email, role, password_hash FROM users
          WHERE email = ? AND id NOT IN (SELECT user_id FROM disabled_users)`,
    args: [email],
  });
  return result.rows[0] ?? null;
}

export async function recordLoginAttempt(keys) {
  await ensureSchema();
  const now = Date.now();
  const expires = now + 15 * 60 * 1000;
  const [, ...results] = await db().batch([
    { sql: "DELETE FROM login_limits WHERE expires_at <= ?", args: [now] },
    ...keys.map((key) => ({
      sql: `INSERT INTO login_limits (key, expires_at, attempts) VALUES (?, ?, 1)
            ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 RETURNING attempts`,
      args: [key, expires],
    })),
  ], "write");
  return Number(results[0].rows[0].attempts) <= 15 && Number(results[1].rows[0].attempts) <= 120;
}

export async function createSession(userId, sessionId, expiresAt, verifiedHash) {
  await ensureSchema();
  // A reset can land while the old password is being verified.
  const [, inserted] = await db().batch([
    { sql: "DELETE FROM user_sessions WHERE expires_at <= ?", args: [Date.now()] },
    {
      sql: `INSERT INTO user_sessions (id, user_id, expires_at)
            SELECT ?, id, ? FROM users WHERE id = ? AND password_hash = ?
              AND id NOT IN (SELECT user_id FROM disabled_users)`,
      args: [sessionId, expiresAt, userId, verifiedHash],
    },
  ], "write");
  return Boolean(inserted.rowsAffected);
}

export async function findSessionUser(userId, sessionId) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT u.id, u.email, u.role FROM user_sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = ? AND s.user_id = ? AND s.expires_at > ?
            AND u.id NOT IN (SELECT user_id FROM disabled_users)`,
    args: [sessionId, userId, Date.now()],
  });
  return result.rows[0] ?? null;
}

export async function issueOAuthCode(code) {
  await ensureSchema();
  const [, inserted] = await db().batch([
    // Keep redeemed codes until their consent tickets can no longer be replayed.
    { sql: "DELETE FROM oauth_codes WHERE expires_at <= ?", args: [Date.now() - 300_000] },
    {
      sql: `INSERT INTO oauth_codes
            (code_hash, ticket_id, user_id, session_id, client_id, redirect_uri, resource, challenge, scope, expires_at)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE EXISTS (SELECT 1 FROM user_sessions WHERE id = ? AND user_id = ? AND expires_at > ?)
            ON CONFLICT(ticket_id) DO NOTHING`,
      args: [code.hash, code.ticketId, code.userId, code.sessionId, code.clientId, code.redirectUri,
        code.resource, code.challenge, code.scope, code.expiresAt, code.sessionId, code.userId, Date.now()],
    },
  ], "write");
  return Boolean(inserted.rowsAffected);
}

export async function registerOAuthClient(client) {
  await ensureSchema();
  await db().execute({
    sql: `INSERT INTO oauth_clients (id, name, redirect_uris, scope, auth_method, secret_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [client.id, client.name, JSON.stringify(client.redirectUris), client.scopes.join(" "),
      client.authMethod, client.secretHash, client.createdAt],
  });
}

export async function loadOAuthClient(id) {
  await ensureSchema();
  const result = await db().execute({
    sql: "SELECT id, name, redirect_uris, scope, auth_method, secret_hash FROM oauth_clients WHERE id = ?",
    args: [id],
  });
  const row = result.rows[0];
  if (!row) return null;
  return {
    id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris), scopes: row.scope.split(" "),
    authMethod: row.auth_method, secretHash: row.secret_hash, dynamic: true,
  };
}

export async function consumeOAuthCode({ hash, clientId, redirectUri, resource, challenge }) {
  await ensureSchema();
  const now = Date.now();
  const result = await db().execute({
    sql: `UPDATE oauth_codes SET used_at = ?1
          WHERE code_hash = ?2 AND client_id = ?3 AND redirect_uri = ?4 AND resource = ?5
            AND challenge = ?6 AND expires_at > ?1 AND used_at IS NULL
            AND EXISTS (SELECT 1 FROM user_sessions s WHERE s.id = oauth_codes.session_id
                        AND s.user_id = oauth_codes.user_id AND s.expires_at > ?1)
            AND user_id NOT IN (SELECT user_id FROM disabled_users)
          RETURNING user_id, session_id, scope`,
    args: [now, hash, clientId, redirectUri, resource, challenge],
  });
  return result.rows[0] ?? null;
}

// Keep MCP access independent of cookie expiry, but revocable by the approving login.
function mcpSessionId(sessionId) {
  return `mcp:${sessionId}`;
}

export async function createMcpSession(userId, sessionId, expiresAt) {
  await ensureSchema();
  const id = mcpSessionId(sessionId);
  const result = await db().execute({
    sql: `INSERT INTO user_sessions (id, user_id, expires_at)
          SELECT ?, user_id, ? FROM user_sessions
          WHERE id = ? AND user_id = ? AND expires_at > ?
            AND user_id NOT IN (SELECT user_id FROM disabled_users)
          ON CONFLICT(id) DO UPDATE SET expires_at = MAX(user_sessions.expires_at, excluded.expires_at)
          WHERE user_sessions.user_id = excluded.user_id`,
    args: [id, expiresAt, sessionId, userId, Date.now()],
  });
  return result.rowsAffected ? id : null;
}

export async function deleteSession(userId, sessionId) {
  await ensureSchema();
  await db().execute({ sql: "DELETE FROM user_sessions WHERE user_id = ? AND id IN (?, ?)", args: [userId, sessionId, mcpSessionId(sessionId)] });
}

export async function listUsers(adminId) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT u.id, u.email, u.role, u.created_at AS createdAt, p.name, d.disabled_at AS disabledAt
          FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
          LEFT JOIN disabled_users d ON d.user_id = u.id
          WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'admin'
                        AND id NOT IN (SELECT user_id FROM disabled_users))
          ORDER BY u.created_at, u.email`,
    args: [adminId],
  });
  return result.rows;
}

// OAuth callers have already verified a resource-bound access token. Browser
// callers also have to prove their session is still current inside the write.
const adminGuard = `EXISTS (
  SELECT 1 FROM users admin WHERE admin.id = ? AND admin.role = 'admin'
    AND admin.id NOT IN (SELECT user_id FROM disabled_users)
    AND (? IS NULL OR EXISTS (
      SELECT 1 FROM user_sessions s WHERE s.id = ? AND s.user_id = admin.id AND s.expires_at > ?
    ))
)`;
const adminArgs = (id, sessionId) => [id, sessionId, sessionId, Date.now()];

export async function addUser(adminId, adminSessionId, { id, name, email, passwordHash, role }) {
  await ensureSchema();
  const [result] = await db().batch([
    {
      sql: `INSERT INTO users (id, email, password_hash, role, created_at)
            SELECT ?, ?, ?, ?, ? WHERE ${adminGuard}
            ON CONFLICT(email) DO NOTHING RETURNING id, email, role, created_at AS createdAt`,
      args: [id, email, passwordHash, role, Date.now(), ...adminArgs(adminId, adminSessionId)],
    },
    {
      sql: `INSERT INTO user_profiles (user_id, name)
            SELECT id, ? FROM users WHERE id = ? AND ? IS NOT NULL`,
      args: [name, id, name],
    },
  ], "write");
  return result.rows[0] ? { ...result.rows[0], name } : null;
}

export async function resetUserPassword(adminId, adminSessionId, userId, passwordHash) {
  await ensureSchema();
  const tx = await db().transaction("write");
  try {
    const updated = await tx.execute({
      sql: `UPDATE users SET password_hash = ? WHERE id = ? AND ${adminGuard}`,
      args: [passwordHash, userId, ...adminArgs(adminId, adminSessionId)],
    });
    if (!updated.rowsAffected) return false;
    await tx.execute({ sql: "DELETE FROM user_sessions WHERE user_id = ?", args: [userId] });
    await tx.commit();
    return true;
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

export async function getUser(id) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT u.id, u.email, u.role, u.created_at AS createdAt, p.name, d.disabled_at AS disabledAt
          FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
          LEFT JOIN disabled_users d ON d.user_id = u.id WHERE u.id = ?`,
    args: [id],
  });
  return result.rows[0] ?? null;
}

export async function editUser(adminId, sessionId, userId, { name, email, role, disabled }) {
  await ensureSchema();
  const tx = await db().transaction("write");
  try {
    const guard = await tx.execute({
      sql: `SELECT 1 FROM users WHERE id = ? AND ${adminGuard}`,
      args: [userId, ...adminArgs(adminId, sessionId)],
    });
    if (!guard.rows.length) return "not_found";
    // Keep the acting administrator able to recover the workspace.
    if (adminId === userId && (role === "user" || disabled === true)) return "self_lockout";
    if (email !== undefined) {
      const conflict = await tx.execute({ sql: "SELECT 1 FROM users WHERE email = ? AND id <> ?", args: [email, userId] });
      if (conflict.rows.length) return "email_conflict";
      await tx.execute({ sql: "UPDATE users SET email = ? WHERE id = ?", args: [email, userId] });
    }
    if (role !== undefined) await tx.execute({ sql: "UPDATE users SET role = ? WHERE id = ?", args: [role, userId] });
    if (name !== undefined) {
      await tx.execute({
        sql: `INSERT INTO user_profiles (user_id, name) VALUES (?, ?)
              ON CONFLICT(user_id) DO UPDATE SET name = excluded.name`,
        args: [userId, name],
      });
    }
    if (disabled === true) {
      await tx.execute({ sql: "INSERT OR IGNORE INTO disabled_users VALUES (?, ?)", args: [userId, Date.now()] });
      await tx.execute({ sql: "DELETE FROM user_sessions WHERE user_id = ?", args: [userId] });
    }
    if (disabled === false) await tx.execute({ sql: "DELETE FROM disabled_users WHERE user_id = ?", args: [userId] });
    await tx.commit();
    return "ok";
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

export async function beginAudit(id, actorId, action, targetId) {
  await ensureSchema();
  await db().execute({
    sql: "INSERT INTO mcp_audit (id, actor_id, action, target_id, status, started_at) VALUES (?, ?, ?, ?, 'started', ?)",
    args: [id, actorId, action, targetId, Date.now()],
  });
}

export async function finishAudit(id, status, targetId) {
  await db().execute({
    sql: "UPDATE mcp_audit SET status = ?, target_id = COALESCE(target_id, ?) WHERE id = ?",
    args: [status, targetId ?? null, id],
  });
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
export async function loadIndex(userId) {
  await ensureSchema();
  const [folders, templates, ws] = await db().batch([
    {
      sql: `SELECT f.id, f.name, f.created_at, p.parent_id FROM user_folders f
            LEFT JOIN user_folder_parents p ON p.user_id = f.user_id AND p.folder_id = f.id
            WHERE f.user_id = ? ORDER BY f.position, f.created_at`,
      args: [userId],
    },
    {
      sql: "SELECT id, name, folder_id, updated_at FROM user_templates WHERE user_id = ? ORDER BY position, updated_at",
      args: [userId],
    },
    { sql: "SELECT active_id FROM user_workspace WHERE user_id = ?", args: [userId] },
  ], "read");
  return {
    activeId: ws.rows[0]?.active_id ?? null,
    folders: folders.rows.map(folderOf),
    templates: templates.rows.map(metaOf),
  };
}

export async function listCvs(userId, { query, folderId, updatedAfter, sort, offset, limit }) {
  await ensureSchema();
  const where = ["user_id = ?"];
  const args = [userId];
  if (query) { where.push("instr(lower(name), lower(?)) > 0"); args.push(query); }
  if (folderId !== undefined) { where.push("folder_id IS ?"); args.push(folderId); }
  if (updatedAfter !== undefined) { where.push("updated_at > ?"); args.push(updatedAfter); }
  const order = { name: "name COLLATE NOCASE", modified: "updated_at DESC", library: "position, updated_at" }[sort];
  const result = await db().execute({
    sql: `SELECT id, name, folder_id, updated_at FROM user_templates
          WHERE ${where.join(" AND ")} ORDER BY ${order}, id LIMIT ? OFFSET ?`,
    args: [...args, limit + 1, offset],
  });
  return {
    items: result.rows.slice(0, limit).map(metaOf),
    nextOffset: result.rows.length > limit ? offset + limit : null,
  };
}

const documentOf = (row) => {
  if (!row) return null;
  const data = parse(row.data);
  return data === null ? null : { ...metaOf(row), folderName: row.folder_name ?? null, data };
};

const folderOf = (row) => ({
  id: row.id,
  name: row.name,
  parentId: row.parent_id ?? null,
  createdAt: Number(row.created_at),
});

export async function loadCurrent(userId) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT t.id, t.name, t.folder_id, t.updated_at, t.data, f.name AS folder_name
          FROM user_templates t LEFT JOIN user_folders f ON f.user_id = t.user_id AND f.id = t.folder_id
          WHERE t.user_id = ?1 AND t.id = COALESCE(
            (SELECT active_id FROM user_workspace WHERE user_id = ?1),
            (SELECT id FROM user_templates WHERE user_id = ?1 ORDER BY position, updated_at LIMIT 1)
          )`,
    args: [userId],
  });
  const row = result.rows[0];
  return { active: documentOf(row), activeId: row?.id ?? null };
}

export async function loadFolder(userId, folderId) {
  await ensureSchema();
  const [parent, folders, templates] = await db().batch([
    { sql: "SELECT id FROM user_folders WHERE user_id = ? AND id = ?", args: [userId, folderId] },
    {
      sql: `SELECT f.id, f.name, f.created_at, p.parent_id FROM user_folders f
            LEFT JOIN user_folder_parents p ON p.user_id = f.user_id AND p.folder_id = f.id
            WHERE f.user_id = ? AND p.parent_id IS ? ORDER BY f.position, f.created_at`,
      args: [userId, folderId],
    },
    {
      sql: `SELECT id, name, folder_id, updated_at FROM user_templates
            WHERE user_id = ? AND folder_id IS ? ORDER BY position, updated_at`,
      args: [userId, folderId],
    },
  ], "read");
  if (folderId !== null && !parent.rows.length) return null;
  return { folders: folders.rows.map(folderOf), templates: templates.rows.map(metaOf) };
}

export async function searchLibrary(userId, term) {
  await ensureSchema();
  const result = await db().execute({
    sql: `WITH RECURSIVE
            matching_folders AS (
              SELECT f.id, f.name, f.created_at, p.parent_id FROM user_folders f
              LEFT JOIN user_folder_parents p ON p.user_id = f.user_id AND p.folder_id = f.id
              WHERE f.user_id = ?1 AND instr(lower(f.name), lower(?2)) > 0
            ),
            matching_cvs AS (
              SELECT id, name, folder_id, updated_at FROM user_templates
              WHERE user_id = ?1 AND instr(lower(name), lower(?2)) > 0
            ),
            ancestors(id) AS (
              SELECT parent_id FROM matching_folders WHERE parent_id IS NOT NULL
              UNION SELECT folder_id FROM matching_cvs WHERE folder_id IS NOT NULL
              UNION SELECT p.parent_id FROM user_folder_parents p JOIN ancestors a ON p.folder_id = a.id
                WHERE p.user_id = ?1
            )
          SELECT 'folder' AS kind, id, name, parent_id, created_at, NULL AS folder_id, NULL AS updated_at
          FROM matching_folders
          UNION ALL
          SELECT 'cv', id, name, NULL, NULL, folder_id, updated_at FROM matching_cvs
          UNION ALL
          SELECT 'ancestor', f.id, f.name, p.parent_id, f.created_at, NULL, NULL
          FROM ancestors a JOIN user_folders f ON f.user_id = ?1 AND f.id = a.id
          LEFT JOIN user_folder_parents p ON p.user_id = f.user_id AND p.folder_id = f.id`,
    args: [userId, term],
  });
  const matches = { folders: [], templates: [], ancestors: [] };
  for (const row of result.rows) {
    if (row.kind === "cv") matches.templates.push(metaOf(row));
    else if (row.kind === "folder") matches.folders.push(folderOf(row));
    else matches.ancestors.push(folderOf(row));
  }
  return matches;
}

export async function updateLibrary(userId, { action, id, name, folderId = null }) {
  await ensureSchema();
  const c = db();
  if (action === "create-folder") {
    const [created] = await c.batch([
      {
        sql: `INSERT INTO user_folders (user_id, id, name, position, created_at)
              SELECT ?1, ?2, ?3, COALESCE(MAX(position), -1) + 1, ?4 FROM user_folders WHERE user_id = ?1
              HAVING ?5 IS NULL OR EXISTS (SELECT 1 FROM user_folders WHERE user_id = ?1 AND id = ?5)
              ON CONFLICT(user_id, id) DO NOTHING`,
        args: [userId, id, name, Date.now(), folderId],
      },
      {
        sql: `INSERT INTO user_folder_parents (user_id, folder_id, parent_id)
              SELECT ?1, ?2, ?3 WHERE ?3 IS NOT NULL AND changes() = 1`,
        args: [userId, id, folderId],
      },
    ], "write");
    return Boolean(created.rowsAffected);
  }

  if (action === "delete-folder") {
    const results = await c.batch([
      {
        sql: `UPDATE user_templates
              SET folder_id = (SELECT parent_id FROM user_folder_parents WHERE user_id = ?1 AND folder_id = ?2)
              WHERE user_id = ?1 AND folder_id = ?2`,
        args: [userId, id],
      },
      {
        sql: `UPDATE user_folder_parents
              SET parent_id = (SELECT parent_id FROM user_folder_parents WHERE user_id = ?1 AND folder_id = ?2)
              WHERE user_id = ?1 AND parent_id = ?2
                AND EXISTS (SELECT 1 FROM user_folder_parents WHERE user_id = ?1 AND folder_id = ?2)`,
        args: [userId, id],
      },
      { sql: "DELETE FROM user_folder_parents WHERE user_id = ?1 AND (folder_id = ?2 OR parent_id = ?2)", args: [userId, id] },
      { sql: "DELETE FROM user_folders WHERE user_id = ? AND id = ?", args: [userId, id] },
    ], "write");
    return Boolean(results.at(-1).rowsAffected);
  }

  const statements = {
    "rename-folder": { sql: "UPDATE user_folders SET name = ? WHERE user_id = ? AND id = ?", args: [name, userId, id] },
    "rename-cv": { sql: "UPDATE user_templates SET name = ? WHERE user_id = ? AND id = ?", args: [name, userId, id] },
    "move-cv": {
      sql: `UPDATE user_templates SET folder_id = ?1 WHERE user_id = ?2 AND id = ?3
            AND (?1 IS NULL OR EXISTS (SELECT 1 FROM user_folders WHERE user_id = ?2 AND id = ?1))`,
      args: [folderId, userId, id],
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

export async function loadTemplate(userId, id) {
  await ensureSchema();
  const result = await db().execute({
    sql: `SELECT t.id, t.name, t.folder_id, t.updated_at, t.data, f.name AS folder_name
          FROM user_templates t LEFT JOIN user_folders f ON f.user_id = t.user_id AND f.id = t.folder_id
          WHERE t.user_id = ? AND t.id = ?`,
    args: [userId, id],
  });
  return documentOf(result.rows[0]);
}

const activeStatement = (userId, id) => ({
  sql: `INSERT INTO user_workspace (user_id, active_id)
        SELECT ?1, ?2 WHERE ?2 IS NULL OR EXISTS (SELECT 1 FROM user_templates WHERE user_id = ?1 AND id = ?2)
        ON CONFLICT(user_id) DO UPDATE SET active_id = excluded.active_id`,
  args: [userId, id ?? null],
});

export async function createTemplate(userId, { id, name, folderId, data, makeActive }) {
  await ensureSchema();
  const now = Date.now();
  const [result] = await db().batch([
    {
      sql: `INSERT INTO user_templates (user_id, id, name, folder_id, position, updated_at, data)
            SELECT ?1, ?2, COALESCE(?3, 'CV ' || (COUNT(*) + 1)),
                   (SELECT id FROM user_folders WHERE user_id = ?1 AND id = ?4),
                   COALESCE(MAX(position), -1) + 1, ?5,
                   json_set(?6, '$.settings.templateId',
                     COALESCE((SELECT layout_id FROM user_cv_layout_defaults WHERE user_id = ?1), ?7))
            FROM user_templates WHERE user_id = ?1
            HAVING ?4 IS NULL OR EXISTS (SELECT 1 FROM user_folders WHERE user_id = ?1 AND id = ?4)
            RETURNING name, folder_id, json_extract(data, '$.settings.templateId') AS template_id`,
      args: [userId, id, name, folderId ?? null, now, JSON.stringify({
        ...data, settings: { ...data.settings },
      }), DEFAULT_TEMPLATE_ID],
    },
    ...(makeActive ? [activeStatement(userId, id)] : []),
  ], "write");
  const row = result.rows[0];
  return row ? { id, name: row.name, folderId: row.folder_id ?? null, templateId: row.template_id, updatedAt: now } : null;
}

export async function copyTemplate(userId, { fromId, id, name, makeActive }) {
  await ensureSchema();
  const now = Date.now();
  const [result] = await db().batch([
    {
      sql: `INSERT INTO user_templates (user_id, id, name, folder_id, position, updated_at, data)
            SELECT ?1, ?2, ?3, folder_id,
                   (SELECT COALESCE(MAX(position), -1) + 1 FROM user_templates WHERE user_id = ?1),
                   ?4, json_set(CASE WHEN json_type(data, '$.settings') = 'object' THEN data
                                     ELSE json_set(data, '$.settings', json('{}')) END, '$.settings.templateId',
                          COALESCE((SELECT layout_id FROM user_cv_layout_defaults WHERE user_id = ?1), ?6))
            FROM user_templates WHERE user_id = ?1 AND id = ?5 RETURNING folder_id`,
      args: [userId, id, name, now, fromId, DEFAULT_TEMPLATE_ID],
    },
    ...(makeActive ? [activeStatement(userId, id)] : []),
  ], "write");
  return result.rows.length ? { id, name, folderId: result.rows[0].folder_id ?? null, updatedAt: now } : null;
}

export async function saveTemplate(userId, id, { name, folderId, data, expectedUpdatedAt }) {
  await ensureSchema();
  const now = Date.now();
  const sets = ["updated_at = MAX(updated_at + 1, ?)", "data = ?"];
  const args = [now, JSON.stringify(data)];
  if (name !== undefined) { sets.push("name = ?"); args.push(name); }
  if (folderId !== undefined) {
    sets.push("folder_id = (SELECT id FROM user_folders WHERE user_id = ? AND id = ?)");
    args.push(userId, folderId);
  }
  const layoutId = data.settings?.templateId;
  const conditions = ["user_id = ?", "id = ?"];
  args.push(userId, id);
  if (expectedUpdatedAt !== undefined) {
    conditions.push("updated_at = ?");
    args.push(expectedUpdatedAt);
  }
  if (folderId != null) {
    conditions.push("EXISTS (SELECT 1 FROM user_folders WHERE user_id = ? AND id = ?)");
    args.push(userId, folderId);
  }
  if (layoutId && !isTemplateId(layoutId)) {
    conditions.push("EXISTS (SELECT 1 FROM user_cv_layouts WHERE user_id = ? AND id = ?)");
    args.push(userId, layoutId);
  }
  const result = await db().execute({
    sql: `UPDATE user_templates SET ${sets.join(", ")} WHERE ${conditions.join(" AND ")} RETURNING updated_at`,
    args,
  });
  return result.rows.length ? Number(result.rows[0].updated_at) : null;
}

export async function deleteTemplate(userId, id) {
  await ensureSchema();
  const [, deleted] = await db().batch([
    { sql: "UPDATE user_workspace SET active_id = NULL WHERE user_id = ? AND active_id = ?", args: [userId, id] },
    { sql: "DELETE FROM user_templates WHERE user_id = ? AND id = ?", args: [userId, id] },
  ], "write");
  return Boolean(deleted.rowsAffected);
}

/* Keep bulk legacy clients scoped to their own account as well. */
export async function saveStructure(userId, { activeId, templates, folders }) {
  await ensureSchema();
  const tx = await db().transaction("write");
  try {
    const stmts = [];
    if (folders) {
      const existing = await tx.execute({ sql: "SELECT id FROM user_folders WHERE user_id = ?", args: [userId] });
      const keep = new Set(folders.map((folder) => folder.id));
      for (const { id } of existing.rows) {
        if (keep.has(id)) continue;
        stmts.push(
          { sql: "UPDATE user_templates SET folder_id = NULL WHERE user_id = ? AND folder_id = ?", args: [userId, id] },
          { sql: "DELETE FROM user_folder_parents WHERE user_id = ?1 AND (folder_id = ?2 OR parent_id = ?2)", args: [userId, id] },
          { sql: "DELETE FROM user_folders WHERE user_id = ? AND id = ?", args: [userId, id] },
        );
      }
      folders.forEach((folder, position) => stmts.push({
        sql: `INSERT INTO user_folders (user_id, id, name, position, created_at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(user_id, id) DO UPDATE SET name = excluded.name, position = excluded.position`,
        args: [userId, folder.id, folder.name, position, Number(folder.createdAt) || Date.now()],
      }));
    }
    (templates ?? []).forEach((template, position) => stmts.push({
      sql: `UPDATE user_templates SET name = ?, folder_id = (SELECT id FROM user_folders WHERE user_id = ? AND id = ?),
            position = ? WHERE user_id = ? AND id = ?`,
      args: [template.name, userId, template.folderId ?? null, position, userId, template.id],
    }));
    if (activeId !== undefined) stmts.push(activeStatement(userId, activeId));
    if (stmts.length) await tx.batch(stmts);
    await tx.commit();
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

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
  const templateId = body.data.settings?.templateId;
  if (templateId !== undefined && !isLayoutId(templateId)) return "Choose an available CV template.";
  if (body.name !== undefined && typeof body.name !== "string") return "name must be a string.";
  if (body.folderId !== undefined && body.folderId !== null && typeof body.folderId !== "string") {
    return "folderId must be a string or null.";
  }
  if (JSON.stringify(body.data).length > MAX_DOC_BYTES) return "That CV is too large to store.";
  return null;
}

export async function loadLayouts(userId) {
  await ensureSchema();
  const [layouts, preference] = await db().batch([
    { sql: "SELECT id, name, design FROM user_cv_layouts WHERE user_id = ? ORDER BY name, id", args: [userId] },
    { sql: "SELECT layout_id FROM user_cv_layout_defaults WHERE user_id = ?", args: [userId] },
  ], "read");
  return {
    layouts: layouts.rows.map(({ id, name, design }) => ({ id, name, ...JSON.parse(design) })),
    defaultId: preference.rows[0]?.layout_id ?? DEFAULT_TEMPLATE_ID,
  };
}

export async function storeLayout(userId, id, { name, ...design }, create) {
  await ensureSchema();
  const result = await db().execute(create ? {
    sql: "INSERT INTO user_cv_layouts (user_id, id, name, design) VALUES (?, ?, ?, ?)",
    args: [userId, id, name, JSON.stringify(design)],
  } : {
    sql: "UPDATE user_cv_layouts SET name = ?, design = ? WHERE user_id = ? AND id = ?",
    args: [name, JSON.stringify(design), userId, id],
  });
  return Boolean(result.rowsAffected);
}

export async function removeLayout(userId, id) {
  await ensureSchema();
  const result = await db().batch([
    {
      sql: `UPDATE user_templates
            SET data = json_set(data, '$.settings.templateId', ?1), updated_at = MAX(updated_at + 1, ?2)
            WHERE user_id = ?3 AND json_valid(data) AND json_extract(data, '$.settings.templateId') = ?4`,
      args: [DEFAULT_TEMPLATE_ID, Date.now(), userId, id],
    },
    { sql: "DELETE FROM user_cv_layout_defaults WHERE user_id = ? AND layout_id = ?", args: [userId, id] },
    { sql: "DELETE FROM user_cv_layouts WHERE user_id = ? AND id = ?", args: [userId, id] },
  ], "write");
  return Boolean(result.at(-1).rowsAffected);
}

export async function setDefaultLayout(userId, id) {
  await ensureSchema();
  const result = await db().execute({
    sql: `INSERT INTO user_cv_layout_defaults (user_id, layout_id)
          SELECT ?1, ?2 WHERE ?3 OR EXISTS (SELECT 1 FROM user_cv_layouts WHERE user_id = ?1 AND id = ?2)
          ON CONFLICT(user_id) DO UPDATE SET layout_id = excluded.layout_id`,
    args: [userId, id, isTemplateId(id) ? 1 : 0],
  });
  return Boolean(result.rowsAffected);
}

export async function selectActiveCv(userId, id) {
  await ensureSchema();
  return Boolean((await db().execute(activeStatement(userId, id))).rowsAffected);
}
