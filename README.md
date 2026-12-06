# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.

## Development

```
npm run dev
```

One command, one port: Vite serves the UI, the routes under `api/` and
`middleware.js` together at http://localhost:5173, reading `AUTH_SECRET` and
`TURSO_*` from `.env` (or `.env.local`). No Vercel login, link or CLI needed —
`vite-plugin-vercel-dev.js` stands in for the platform locally.

`npm run dev:vercel` still runs the real `vercel dev` if you ever need to check
platform behaviour before a deploy.


## First administrator and existing CVs

The setup command prompts for the password without displaying it. Run it against
the intended Turso database before switching users to the new app. For an existing
workspace, stop legacy app writes before setup so the copy includes the latest edits.

```sh
npm run setup:admin -- zeeshan@zeeshantofiq.com
```

Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in the command environment. If your
local private settings file already points at the intended database, you can have
Node load it into the setup process directly:

```sh
node --env-file=.env scripts/setup-admin.js zeeshan@zeeshantofiq.com
```

Setup creates only the first administrator and copies the existing CVs, folder
hierarchy, and selected CV to that account in one transaction. The original tables
remain as a backup snapshot. Re-running setup with the same administrator preserves
the existing password and does not copy rows again. An account created later starts
with its own blank CV. Administrators can open **Manage users** at `/manage-users` to browse accounts,
create users with a name and role, or change passwords. Password changes revoke
the affected account’s active sessions. Existing accounts without a saved name
are listed by email.

After switching to the new deployment, remove the obsolete `AUTH_EMAIL` and
`AUTH_PASSWORD` variables. Keep `AUTH_SECRET` for signing cookies. Existing sessions
from the single-account version require a fresh sign-in.
