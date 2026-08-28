/* ------------------------------------------------------------------ */
/*  Server calls                                                       */
/* ------------------------------------------------------------------ */

/* The only place the browser talks to the backend. Everything goes through
   `call`, so a 401 is recognised in exactly one place and every caller gets the
   same shaped error to act on. */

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

export const getSession = () => call("/api/session");

export const signIn = (email, password) =>
  call("/api/login", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ email, password }) });

export const signOut = () => call("/api/logout", { method: "POST" });

export const loadWorkspace = () => call("/api/workspace");

export const saveWorkspace = (workspace) =>
  call("/api/workspace", { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(workspace) });
