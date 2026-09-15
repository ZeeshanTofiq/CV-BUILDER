# CV-BUILDER

Single-user CV builder. React 19 + Tailwind v4 + Vite on the front, Vercel serverless
functions + Turso (libSQL) behind a signed session cookie. Plain JS with JSX, no
TypeScript, no test suite.

```
src/         React app        (CVBuilder.jsx, App.jsx, LoginPage.jsx, index.css)
             api.js           the only place the browser calls the server
             queries.js       react-query: the index, and one CV document at a time
api/         Vercel functions (login, logout, session, workspace, template;
                               _lib/ = db + session)
middleware.js  edge auth gate for the app shell
```

CVs load lazily: the index carries folder and CV names only, and a document is fetched
by id when someone opens it. Do not reintroduce a load-everything call.

## Rules

1. **Never commit, push, or otherwise write to git.** Staging and committing are the
   user's, always.
2. **Never build, deploy, or run tests**, and never write test files. `npm run lint`
   (oxlint) is how code gets verified here.
3. **Never read a real env file.** `.env.example` documents every variable. Secrets reach
   the server through `process.env` and never reach the browser.
4. Ask before adding a dependency.

A PreToolUse hook (`.claude/hooks/guard.sh`) enforces 1–3. When the user explicitly asks
for one of those commands in the current turn, run it prefixed with `ALLOW=1 ` — for
example `ALLOW=1 npm run build`. That prefix is for their request, never your own idea.

## Agents and skills

Agents (who does the work):

- `frontend-ui` — UI, components, styling, accessibility, anything in `src/`.
- `backend-api` — endpoints, auth, SQL, validation, anything in `api/` or `middleware.js`.

Skills (how it is done here — load the relevant one before writing code):

- `frontend` — primitives, the `C` palette, Tailwind v4 with no config file, the A4 layer.
- `backend` — endpoint skeleton, auth gate, status/error contracts, the SQL layer.
- `ux` — states, copy, accessibility floor, mobile and print review checklist.

## Conventions

- Comments explain *why*, not *what* — match that tone or leave them out.
- `src/api.js` is the only place the browser calls the server.
- `api/_lib/db.js` is the only place SQL is written.
- `src/cv-sample.json` is the document shape; changing it changes both halves at once.
