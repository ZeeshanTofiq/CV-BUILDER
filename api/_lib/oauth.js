import { createHash, createPrivateKey, createPublicKey, timingSafeEqual } from "node:crypto";

export const oauthScopes = {
  "cv:read": "Read and export your CVs",
  "cv:write": "Create, edit, move, and delete your CVs",
  "users:manage": "Manage CV Builder accounts",
  "users:cv:read": "Read CVs belonging to other accounts",
};

const validScopes = Object.keys(oauthScopes);

export class OAuthError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function httpsUrl(raw) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) {
    throw new Error("Use an HTTPS OAuth URL without credentials, a query, or a fragment.");
  }
  return url;
}

function callbackUrl(raw) {
  if (typeof raw !== "string" || raw.length > 2048) throw new Error("Invalid OAuth callback URL.");
  const url = new URL(raw);
  const loopback = url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname);
  if (!(url.protocol === "https:" || loopback) || url.hash || url.username || url.password) {
    throw new Error("OAuth callbacks must use HTTPS or a loopback IP.");
  }
  return raw;
}

export function oauthConfig() {
  const issuerUrl = httpsUrl(process.env.CV_OAUTH_ISSUER);
  const resourceUrl = httpsUrl(process.env.CV_OAUTH_RESOURCE_URL);
  if (issuerUrl.pathname !== "/" || resourceUrl.pathname !== "/mcp" || resourceUrl.href.length > 2048) {
    throw new Error("The issuer must be a site origin and the resource must end in /mcp.");
  }
  const parsed = JSON.parse(process.env.CV_OAUTH_CLIENTS);
  if (!Array.isArray(parsed) || !parsed.length) throw new Error("Configure at least one OAuth client.");
  const clients = new Map();
  for (const client of parsed) {
    const { id, name, redirectUris, scopes = ["cv:read"], secret } = client;
    if (typeof id !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(id) || clients.has(id) ||
        typeof name !== "string" || !name.trim() || name.length > 100 ||
        !Array.isArray(redirectUris) || !redirectUris.length || !Array.isArray(scopes) ||
        !scopes.length || scopes.some((scope) => !validScopes.includes(scope)) ||
        (secret !== undefined && (typeof secret !== "string" || secret.length < 32 || secret.length > 256))) {
      throw new Error("Invalid OAuth client configuration.");
    }
    clients.set(id, { id, name, redirectUris: redirectUris.map(callbackUrl), scopes, secret });
  }
  return { issuer: process.env.CV_OAUTH_ISSUER, origin: issuerUrl.origin, resource: resourceUrl.href, clients };
}

export const digest = (value) => createHash("sha256").update(value).digest("base64url");

export function signingKeys() {
  const privateKey = createPrivateKey(process.env.CV_OAUTH_PRIVATE_KEY?.replaceAll("\\n", "\n") ?? "");
  if (privateKey.asymmetricKeyType !== "rsa" || privateKey.asymmetricKeyDetails.modulusLength < 2048) {
    throw new Error("Use an RSA private key of at least 2048 bits.");
  }
  const jwk = createPublicKey(privateKey).export({ format: "jwk" });
  const kid = digest(`${jwk.n}.${jwk.e}`);
  return { privateKey, publicKey: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

export function formParameters(req) {
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    throw new OAuthError("invalid_request", "Send a form-encoded request.");
  }
  const pairs = typeof req.body === "string" ? [...new URLSearchParams(req.body)] : Object.entries(req.body ?? {});
  return checkedParameters(pairs);
}

export function checkedParameters(pairs) {
  const fields = Object.create(null);
  for (const [name, value] of pairs) {
    if (Object.hasOwn(fields, name) || typeof value !== "string" || value.length > 8192) {
      throw new OAuthError("invalid_request", "Invalid OAuth parameters.");
    }
    fields[name] = value;
  }
  return fields;
}

export function authenticateClient(config, params, authorization) {
  let id = params.client_id;
  let supplied = params.client_secret;
  if (authorization) {
    const basic = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(authorization)?.[1];
    if (!basic || supplied !== undefined) throw new OAuthError("invalid_client", "Invalid client credentials.", 401);
    try {
      const decoded = Buffer.from(basic, "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      if (colon < 1) throw new Error();
      const formDecode = (part) => decodeURIComponent(part.replaceAll("+", " "));
      const basicId = formDecode(decoded.slice(0, colon));
      if (id !== undefined && id !== basicId) throw new Error();
      id = basicId;
      supplied = formDecode(decoded.slice(colon + 1));
    } catch {
      throw new OAuthError("invalid_client", "Invalid client credentials.", 401);
    }
  }
  const client = config.clients.get(id);
  const validSecret = client?.secret
    ? typeof supplied === "string" && timingSafeEqual(Buffer.from(digest(supplied)), Buffer.from(digest(client.secret)))
    : supplied === undefined;
  if (!client || !validSecret) throw new OAuthError("invalid_client", "Invalid client credentials.", 401);
  return client;
}

export function allowsScope(client, user, scope) {
  return client.scopes.includes(scope) && (!scope.startsWith("users:") || user.role === "admin");
}

export function oauthError(res, err) {
  if (err instanceof OAuthError) {
    if (err.status === 401) res.setHeader("WWW-Authenticate", 'Basic realm="CV Builder OAuth"');
    return res.status(err.status).json({ error: err.code, error_description: err.message });
  }
  console.error("[oauth]", err.code ?? err.name);
  return res.status(503).json({ error: "temporarily_unavailable" });
}
