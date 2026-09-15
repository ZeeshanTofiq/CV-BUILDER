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
`middleware.js` together at http://localhost:5173, reading `AUTH_*` and
`TURSO_*` from `.env` (or `.env.local`). No Vercel login, link or CLI needed —
`vite-plugin-vercel-dev.js` stands in for the platform locally.

`npm run dev:vercel` still runs the real `vercel dev` if you ever need to check
platform behaviour before a deploy.
