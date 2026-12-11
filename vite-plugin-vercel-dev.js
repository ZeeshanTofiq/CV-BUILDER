import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "vite";

/* ------------------------------------------------------------------ */
/*  vercel dev, minus vercel                                           */
/* ------------------------------------------------------------------ */

/* `npm run dev` used to mean `vercel dev`, which wants a linked project, a
   login and a network round trip before it will serve a single byte. Nothing
   in this app actually needs any of that: the routes under /api are ordinary
   (req, res) handlers and middleware.js is written against Web Request and
   Response, so a plain Vite server can run both in process.

   What this reproduces, and nothing more:
     - .env / .env.local loaded into process.env for the server side
     - /api/<name> routed to api/<name>.js, with req.query/req.body/req.cookies
       and the res.status().json() helpers the handlers expect
     - middleware.js run against its exported matcher on the SPA entry paths

   Handlers are loaded through ssrLoadModule, so editing anything under api/
   takes effect on the next request with no restart. */

const API_DIR = "api";

export default function vercelDev() {
  return {
    name: "vercel-dev",

    // Vite only exposes VITE_ prefixed vars, and only to the client. The server
    // half reads AUTH_* and TURSO_* off process.env, so load the whole file.
    // Anything already in the real environment wins, as it does on Vercel.
    config(_config, { mode }) {
      const env = loadEnv(mode, process.cwd(), "");
      for (const [key, value] of Object.entries(env)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
    },

    configureServer(server) {
      const root = server.config.root;

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

        try {
          if (url.pathname === "/.well-known/oauth-authorization-server" || url.pathname === "/.well-known/jwks.json") {
            const keys = url.pathname.endsWith("/jwks.json");
            url.pathname = "/api/oauth-metadata";
            url.search = keys ? "?keys=1" : "";
            return await handleApi({ server, root, req, res, url });
          }
          if (url.pathname === `/${API_DIR}` || url.pathname.startsWith(`/${API_DIR}/`)) {
            return await handleApi({ server, root, req, res, url });
          }
          return await handleMiddleware({ server, root, req, res, url, next });
        } catch (e) {
          // ssrLoadModule turns a syntax error in a handler into a throw here.
          // Surface it rather than hanging the request.
          server.ssrFixStacktrace?.(e);
          console.error(`[dev] ${req.method} ${url.pathname}`, e);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
          }
          res.end(JSON.stringify({ error: String(e?.message ?? e) }));
        }
      });
    },
  };
}

/* ------------------------------------------------------------------ */
/*  /api                                                               */
/* ------------------------------------------------------------------ */

async function handleApi({ server, root, req, res, url }) {
  const route = url.pathname.slice(`/${API_DIR}/`.length);

  // api/_lib is shared code, not routes. Vercel never exposes an underscored
  // path and neither does this, or session.js would be fetchable.
  if (!route || route.split("/").some((s) => s.startsWith("_") || s === "..")) {
    return notFound(res, url.pathname);
  }

  const file = [`${route}.js`, `${route}/index.js`]
    .map((p) => path.join(root, API_DIR, p))
    .find((p) => existsSync(p));

  if (!file) return notFound(res, url.pathname);

  const mod = await server.ssrLoadModule(file);
  const handler = mod.default;
  if (typeof handler !== "function") {
    throw new Error(`${path.relative(root, file)} has no default export.`);
  }

  req.query = Object.fromEntries(url.searchParams);
  req.cookies = parseCookies(req.headers.cookie);
  req.body = await readBody(req);

  await handler(req, vercelRes(res));
}

/* The handlers are written for Vercel's res, which is a Node response plus
   three conveniences. Adding them is cheaper than rewriting four routes. */
function vercelRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    if (!res.headersSent) res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
    return res;
  };
  res.send = (body) => {
    if (body === undefined || body === null) return res.end();
    if (typeof body === "object" && !Buffer.isBuffer(body)) return res.json(body);
    res.end(body);
    return res;
  };
  return res;
}

/* Vercel hands the handler a parsed body: an object for JSON and form encoded,
   a string for text, the raw buffer otherwise. */
function readBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return Promise.resolve(undefined);

  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("error", reject);
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      if (!raw.length) return resolve(undefined);

      const type = (req.headers["content-type"] ?? "").split(";")[0].trim();
      const text = raw.toString("utf8");
      try {
        if (type === "application/json") return resolve(JSON.parse(text));
        if (type === "application/x-www-form-urlencoded") {
          return resolve(Object.fromEntries(new URLSearchParams(text)));
        }
      } catch {
        // Malformed body: hand over the text and let the route decide. login.js
        // and workspace.js both already cope with a string body.
        return resolve(text);
      }
      resolve(type.startsWith("text/") ? text : raw);
    });
  });
}

function parseCookies(header) {
  const out = {};
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function notFound(res, pathname) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ error: `No API route for ${pathname}.` }));
}

/* ------------------------------------------------------------------ */
/*  middleware.js                                                      */
/* ------------------------------------------------------------------ */

/* Only html navigations are worth running the edge middleware for. Vite's own
   client, the module graph and every asset request fall straight through, which
   is also what the exported matcher says. */
async function handleMiddleware({ server, root, req, res, url, next }) {
  const file = path.join(root, "middleware.js");
  if (!existsSync(file)) return next();
  if (!(req.headers.accept ?? "").includes("text/html")) return next();

  const mod = await server.ssrLoadModule(file);
  if (typeof mod.default !== "function") return next();
  if (!matches(mod.config?.matcher, url.pathname)) return next();

  const request = new Request(url, {
    method: req.method,
    headers: new Headers(
      Object.entries(req.headers)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v)])
    ),
  });

  const result = await mod.default(request);
  if (!(result instanceof Response)) return next(); // undefined: carry on

  res.statusCode = result.status;
  for (const [key, value] of result.headers) res.setHeader(key, value);
  res.end(result.body ? Buffer.from(await result.arrayBuffer()) : undefined);
}

/* Vercel's matcher syntax is a superset of what middleware.js uses (two exact
   paths). Exact strings are compared directly; a :param or * pattern is turned
   into a regex, so this keeps working if the matcher grows. */
function matches(matcher, pathname) {
  if (matcher === undefined) return true; // no config: every matched path
  for (const pattern of [matcher].flat()) {
    if (pattern === pathname) return true;
    if (/[:*(]/.test(pattern)) {
      const source = pattern
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/:\w+\*/g, ".*")
        .replace(/:\w+/g, "[^/]+")
        .replace(/\*/g, ".*");
      if (new RegExp(`^${source}$`).test(pathname)) return true;
    }
  }
  return false;
}
