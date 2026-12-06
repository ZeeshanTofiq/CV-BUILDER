---
name: backend
description: How to add or change a serverless endpoint here — the auth gate, the exact handler skeleton, status/error shapes the client expects, the db.js SQL layer, session cookies, edge middleware, and env vars. Use before touching api/, middleware.js, or vercel.json.
---

# Backend work in CV-BUILDER

Vercel Functions (Node, ESM) plus one edge middleware, talking to Turso/libSQL through
`@libsql/client`. No framework, no ORM, no migrations tool.

## What already exists

```
api/login.js      POST  email + password -> sets session cookie
api/logout.js     POST  clears it
api/session.js    GET   { authenticated, email?, expiresAt? } — always 200
api/workspace.js  GET   the index: folders, CV names, activeId. No documents.
                        ?withActive=1 inlines the open CV's document
                  PUT   folders, names, filing, order, activeId — any subset, so
                        opening a CV sends { activeId } alone. Never data.
api/template.js   GET    ?id=X  one CV document
                  POST           create {name,folderId,data} | duplicate {from,name},
                                 either with makeActive
                  PUT    ?id=X  save {data,name?,folderId?}
                  DELETE ?id=X
api/_lib/session.js   COOKIE_NAME, SESSION_TTL_SECONDS, safeEqual, signSession,
                      verifySession, readCookie, setSessionCookie,
                      clearSessionCookie, requireSession
api/_lib/db.js        db, ensureSchema, loadIndex, loadTemplate, createTemplate,
                      copyTemplate, saveTemplate, deleteTemplate, saveStructure,
                      setActive, validateStructure, validateDoc
middleware.js         edge gate on "/" and "/login" only
```

`api/_lib/` is not routable — anything not meant to be a URL goes there. The dev
server resolves `/api/<name>` to `api/<name>.js` and supports no dynamic segments,
so an id is a query parameter, never a path segment.

**Keep the workspace index free of CV documents.** The optional `withActive=1` response includes only the open CV in a separate `active` field. `loadIndex`
selects every column but `data`, so opening the app costs one small row per CV no
matter how many there are or how long they get. Anything that puts a document back
into the index undoes the whole design — documents move one at a time, by id,
through `api/template.js`.

A structure write updates and deletes folders and updates template rows, but never
inserts or deletes a template: it carries no `data`, so a row it created would be a
CV with no document, and a row it deleted would take a document the client never
held with it. Creation and deletion are their own endpoints.

## Skeleton for a new endpoint

```js
import { requireSession } from "./_lib/session.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!(await requireSession(req, res))) return;   // first, always

  res.setHeader("Cache-Control", "no-store");

  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const problem = validateThing(body);             // server-side, never trust the client
  if (problem) return res.status(400).json({ error: problem });

  try {
    return res.status(200).json(await doTheThing(body));   // SQL lives in _lib/db.js
  } catch (e) {
    console.error(e);                              // message only, never the payload
    return res.status(500).json({ error: "Something went wrong. Try again." });
  }
}
```

## Contracts the client already depends on

| Status | Body | Client behaviour (`src/api.js`) |
|---|---|---|
| 200 | the payload | normal |
| 400 | `{ error: "…" }` | shown to the user verbatim — write it for a human |
| 401 | `{ error }` | `ApiError.unauthorized` → the app signs out |
| 405 | `{ error }` + `Allow` header | bug, surfaces as a generic failure |
| 500 | `{ error }` | generic message; never leak internals |

Add a client function in `src/api.js` for every new endpoint — the browser never calls
`fetch` anywhere else.

## Rules that are not negotiable

- **Auth first.** Any endpoint touching CV data starts with the `requireSession` line.
  `middleware.js` is a second layer, never the only one.
- **All SQL in `api/_lib/db.js`**, parameterized. No string-built queries, no query in a
  route file. Schema changes go through `ensureSchema`.
- **Validation server-side.** Extend `validateStructure` (folders, names, filing) or
  `validateDoc` (one CV document, including its size cap) rather than assuming the client
  checked. Each returns a human-readable problem string, or nothing.
- **Secrets**: `AUTH_EMAIL`, `AUTH_PASSWORD`, `AUTH_SECRET`, `TURSO_DATABASE_URL`,
  `TURSO_AUTH_TOKEN` — from `process.env` only. Never logged, never inlined, never sent to
  the browser. A new variable gets documented in `.env.example`; the user adds the real
  value in Vercel.
- **Comparisons of secrets use `safeEqual`**, and both halves always run — see the comment
  in `api/login.js` about timing leaks. Keep that property.
- **Cookies**: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, via `setSessionCookie` /
  `clearSessionCookie`. Rotating `AUTH_SECRET` signs everyone out — say so out loud
  whenever you touch session code.
- **`Cache-Control: no-store`** on anything user-specific.
- **Edge middleware is Web-standard only** — `Request`/`Response`, `crypto.subtle`. No
  Node APIs, no `@libsql/client` in `middleware.js`.
- **Cold starts**: import only what the handler uses.
- Changing the stored document shape changes `src/cv-sample.json` and the frontend too.
  Flag it; never migrate silently.

## Local behaviour

`npm run dev` runs the `api/` handlers through `vite-plugin-vercel-dev.js`, so endpoints
work without `vercel dev`. Verify with `npm run lint`; do not build, deploy, or run tests —
the user does that.
