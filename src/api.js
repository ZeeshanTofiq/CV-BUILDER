/* ------------------------------------------------------------------ */
/*  Server calls                                                       */
/* ------------------------------------------------------------------ */

/* The only place the browser talks to the backend. Everything goes through
   `call`, so a 401 is recognised in exactly one place and every caller gets the
   same shaped error to act on.

   The library reads one folder at a time. CV documents are fetched only
   when opened. Caching and deduplication live in queries.js. */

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

/* ---------------- workspace and library ---------------- */

export const fetchCurrent = () => call("/api/workspace?current=1");

export const fetchFolder = (id, signal) =>
  call(`/api/workspace?folder=${encodeURIComponent(id ?? "")}`, { signal });

export const searchLibrary = (term, signal) =>
  call(`/api/workspace?q=${encodeURIComponent(term)}`, { signal });

export const changeLibrary = (change) => call("/api/workspace", json("PATCH", change));

export const saveStructure = (structure) => call("/api/workspace", json("PUT", structure));

/* ---------------- one CV at a time ---------------- */

const templateUrl = (id) => `/api/template?id=${encodeURIComponent(id)}`;

export const fetchTemplate = (id) => call(templateUrl(id));

export const createTemplate = ({ name, numberedName, folderId = null, data, makeActive = false }) =>
  call("/api/template", json("POST", { name, numberedName, folderId, data, makeActive }));

// The document is copied inside the database: nothing is downloaded to be
// uploaded again, so this costs the same whether the CV is open or not.
export const duplicateTemplate = ({ from, name, makeActive = false }) =>
  call("/api/template", json("POST", { from, name, makeActive }));

export const saveTemplate = (id, { data, name, folderId }) =>
  call(templateUrl(id), json("PUT", { data, name, folderId }));

export const deleteTemplate = (id) => call(templateUrl(id), { method: "DELETE" });
