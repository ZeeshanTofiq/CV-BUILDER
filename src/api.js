/* ------------------------------------------------------------------ */
/*  Server calls                                                       */
/* ------------------------------------------------------------------ */

/* The only place the browser talks to the backend. Everything goes through
   `call`, so a 401 is recognised in exactly one place and every caller gets the
   same shaped error to act on.

   Note what is missing: there is no "load everything" call. The index carries
   folders and CV names, and a CV document is fetched by id when something
   opens it. Caching and deduplication of those requests is queries.js. */

const JSON_HEADERS = { "Content-Type": "application/json" };

export class ApiError extends Error {
  constructor(message, { status = 0, unauthorized = false } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    /* Callers branch on this rather than on `status === 401`, so "your session
       ended, sign in again" stays distinguishable from "the save failed". The
       two need very different handling: one is not an error the user caused. */
    this.unauthorized = unauthorized;
  }
}

async function call(path, options) {
  let res;
  try {
    res = await fetch(path, { credentials: "same-origin", ...options });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }

  if (res.status === 401) {
    throw new ApiError("Your session has ended. Please sign in again.", { status: 401, unauthorized: true });
  }

  let body = null;
  try { body = await res.json(); } catch { /* 204, or an error page rather than JSON */ }

  if (!res.ok) throw new ApiError(body?.error || `The server returned ${res.status}.`, { status: res.status });
  return body;
}

const json = (method, body) => ({ method, headers: JSON_HEADERS, body: JSON.stringify(body) });

/* ---------------- session ---------------- */

export const getSession = () => call("/api/session");

export const signIn = (email, password) =>
  call("/api/login", json("POST", { email, password }));

export const signOut = () => call("/api/logout", { method: "POST" });

/* ---------------- the index ---------------- */

/* Folders, CV names and which CV is open. `withActive` asks for the open CV's
   document to ride along, which is worth one slightly larger response on the
   first load and nothing at all on the refetches after it. */
export const fetchWorkspace = ({ withActive = false } = {}) =>
  call(`/api/workspace${withActive ? "?withActive=1" : ""}`);

/* Folders, names, filing, order, and which CV is open. Any subset: sending
   `{ activeId }` alone is how opening a CV is recorded. Never carries a CV
   document — saveTemplate does that. */
export const saveStructure = (structure) => call("/api/workspace", json("PUT", structure));

/* ---------------- one CV at a time ---------------- */

const templateUrl = (id) => `/api/template?id=${encodeURIComponent(id)}`;

export const fetchTemplate = (id) => call(templateUrl(id));

export const createTemplate = ({ name, folderId = null, data, makeActive = false }) =>
  call("/api/template", json("POST", { name, folderId, data, makeActive }));

// The document is copied inside the database: nothing is downloaded to be
// uploaded again, so this costs the same whether the CV is open or not.
export const duplicateTemplate = ({ from, name, makeActive = false }) =>
  call("/api/template", json("POST", { from, name, makeActive }));

export const saveTemplate = (id, { data, name, folderId }) =>
  call(templateUrl(id), json("PUT", { data, name, folderId }));

export const deleteTemplate = (id) => call(templateUrl(id), { method: "DELETE" });
