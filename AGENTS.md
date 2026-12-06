# CV-BUILDER

Multi-account CV builder. React 19 + Tailwind v4 + Vite on the front, Vercel serverless
functions + Turso (libSQL) behind a signed session cookie. Plain JS with JSX, no
TypeScript, no test suite.

```
src/         React app        (CVBuilder.jsx, App.jsx, LoginPage.jsx, index.css)
             api.js           the only place the browser calls the server
             queries.js       react-query: scoped folder listings and individual CV documents
api/         Vercel functions (login, logout, session, users, workspace, template;
                               _lib/ = db + session)
middleware.js  edge auth gate for the app shell
```

Startup fetches only the selected CV. Open the CV library to load the root listing.
Each folder request returns its immediate child folders and CV metadata. Fetch a full
CV document only when it is opened. Scope all library access to the authenticated
account, including searches, folder relationships, and the selected CV. Account
management requires an administrator. First-admin setup copies the legacy library
in a single transaction.

## Rules

1. **Never commit, push, or otherwise write to git.** Staging and committing are the
   user's, always.
2. **Never build, deploy, or run tests**, and never write test files. `npm run lint`
   (oxlint) is how code gets verified here.
3. **Never read a real env file.** `.env.example` documents every variable. Secrets reach
   the server through `process.env` and never reach the browser.
4. Ask before adding a dependency.

The Codex PreToolUse guard checks shell commands and patch paths. Use `ALLOW=1`
only for a specific git, build, deploy, or test command explicitly requested in
the current turn. Real environment files are always off limits.

## Agents and skills

Custom agents for delegated work:

- `frontend-ui` — UI, components, styling, accessibility, anything in `src/`.
- `backend-api` — endpoints, auth, SQL, validation, anything in `api/` or `middleware.js`.

Skills (how it is done here — load the relevant one before writing code):

- [$frontend](.agents/skills/frontend/SKILL.md) — primitives, the `C` palette, Tailwind v4 with no config file, the A4 layer.
- [$backend](.agents/skills/backend/SKILL.md) — endpoint skeleton, auth gate, status/error contracts, the SQL layer.
- [$ux](.agents/skills/ux/SKILL.md) — states, copy, accessibility floor, mobile and print review checklist.

## Conventions

- Comments explain *why*, not *what* — match that tone or leave them out.
- `src/api.js` is the only place the browser calls the server.
- `api/_lib/db.js` is the only place SQL is written.
- `src/cv-sample.json` is the document shape; changing it changes both halves at once.
