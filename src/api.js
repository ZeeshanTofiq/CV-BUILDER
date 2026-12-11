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

async function call(path, options, accountId) {
  let res;
  try {
    const headers = new Headers(options?.headers);
    if (accountId) headers.set("X-CV-Account", accountId);
    res = await fetch(path, { credentials: "same-origin", ...options, headers });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection and try again.");
  }

  if (res.status === 401 && path !== "/api/login") {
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

export const signOut = (accountId) => call("/api/logout", { method: "POST" }, accountId);

const templateUrl = (id) => `/api/template?id=${encodeURIComponent(id)}`;

export function accountApi(accountId) {
  const request = (path, options) => call(path, options, accountId);
  return {
    fetchAccounts: (signal) => request("/api/users", { signal }),
    createAccount: (account) => request("/api/users", json("POST", account)),
    resetPassword: (id, password) =>
      request(`/api/users?id=${encodeURIComponent(id)}`, json("PATCH", { password })),
    updateAccount: (id, changes) =>
      request(`/api/users?id=${encodeURIComponent(id)}`, json("PATCH", changes)),
    fetchCurrent: () => request("/api/workspace?current=1"),
    fetchLayouts: (signal) => request("/api/layouts", { signal }),
    fetchFolder: (id, signal) =>
      request(`/api/workspace?folder=${encodeURIComponent(id ?? "")}`, { signal }),
    searchLibrary: (term, signal) =>
      request(`/api/workspace?q=${encodeURIComponent(term)}`, { signal }),
    changeLibrary: (change) => request("/api/workspace", json("PATCH", change)),
    saveStructure: (structure) => request("/api/workspace", json("PUT", structure)),
    fetchTemplate: (id) => request(templateUrl(id)),
    createTemplate: (document) => request("/api/template", json("POST", document)),
    duplicateTemplate: ({ from, name, makeActive = false }) =>
      request("/api/template", json("POST", { from, name, makeActive })),
    saveTemplate: (id, document) => request(templateUrl(id), json("PUT", document)),
    deleteTemplate: (id) => request(templateUrl(id), { method: "DELETE" }),
  };
}
