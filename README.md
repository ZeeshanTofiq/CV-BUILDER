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

## Model Context Protocol

Deploy the standalone CV Builder MCP Worker from its own repository using Cloudflare Workers. See the README in that repository for OAuth configuration and client setup.

### Use CV Builder as the OAuth issuer

CV Builder can issue access tokens for the standalone MCP Worker using the existing login. Each user signs in on the CV Builder site and approves the requested scopes. The token subject is the user's existing CV Builder account ID.

1. Set `CV_OAUTH_ISSUER` on the CV Builder server to its public HTTPS origin, such as `https://cv.example.com`. Set `CV_OAUTH_RESOURCE_URL` to the exact public Worker URL ending in `/mcp`.
2. Generate a dedicated RSA key with `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`. Store the PEM as the server-only `CV_OAUTH_PRIVATE_KEY` secret. The server supports a multiline PEM or literal escaped newlines. The public key is served at `/.well-known/jwks.json`. Keep the private key out of the Worker and source control. Replacing the key invalidates existing MCP access tokens.
3. Let your MCP client register automatically through the issuer's `registration_endpoint`. CV Builder stores registrations in Turso. `CV_OAUTH_CLIENTS` remains optional for existing manual registrations or a client that requires preconfigured credentials. Manual entries use `id`, `name`, `redirectUris`, `scopes`, and an optional `secret` of at least 32 characters.
4. On the Worker, set `MCP_OAUTH_ISSUER` to the exact `CV_OAUTH_ISSUER` value, `MCP_OAUTH_JWKS_URL` to the CV Builder site's `/.well-known/jwks.json`, and `MCP_RESOURCE_URL` to the resource set on CV Builder. Set `MCP_OAUTH_SUBJECT_MODE=account-id` and use the same Turso database as CV Builder.
5. Confirm `/.well-known/oauth-authorization-server` includes `registration_endpoint` and `/.well-known/jwks.json` returns the public key. In ChatGPT, select OAuth and **Dynamic Client Registration** for the Worker URL. In Claude Code, add the HTTPS Worker with `claude mcp add --transport http cv-builder YOUR_MCP_URL`, then sign in under `/mcp`. Sign in as a regular CV Builder user and try `user_me` and `cv_list`. [ChatGPT OAuth setup](https://developers.openai.com/plugins/build/auth) · [Claude Code OAuth setup](https://code.claude.com/docs/en/mcp#authenticate-with-remote-mcp-servers)

The issuer supports dynamic and pre-registered clients with authorization code and S256 PKCE. Discovery advertises the CV read and write scopes available to dynamic clients. If a dynamic client requests additional scopes, the consent page and token include only its permitted requested scopes. A request with no permitted scopes fails. Administrative scopes require an explicitly configured client and an administrator account. MCP bearer tokens last 30 days from issuance and remain valid after the seven-day browser session expires. Explicitly signing out of the approving browser session while it is active, resetting its password, or deactivating the account blocks subsequent Worker requests. Refresh tokens and OpenID Connect are outside this flow. [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
