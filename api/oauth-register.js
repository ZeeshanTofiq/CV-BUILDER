import { randomBytes } from "node:crypto";
import { recordLoginAttempt, registerOAuthClient } from "./_lib/db.js";
import { callbackUrl, clientAuthMethods, digest, dynamicScopes, OAuthError, oauthConfig, oauthError } from "./_lib/oauth.js";

function registration(req) {
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new OAuthError("invalid_client_metadata", "Use a JSON request.", 415);
  }
  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } catch {
    throw new OAuthError("invalid_client_metadata", "Use a valid JSON object.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || JSON.stringify(body).length > 16_384) {
    throw new OAuthError("invalid_client_metadata", "Use a JSON object of at most 16 KB.");
  }
  const name = body.client_name ?? "MCP client";
  const authMethod = body.token_endpoint_auth_method ?? "client_secret_basic";
  const grantTypes = body.grant_types ?? ["authorization_code"];
  const responseTypes = body.response_types ?? ["code"];
  if (typeof name !== "string" || !name.trim() || name.length > 100 || !clientAuthMethods.includes(authMethod) ||
      !Array.isArray(grantTypes) || !grantTypes.includes("authorization_code") ||
      grantTypes.some((grant) => !["authorization_code", "refresh_token"].includes(grant)) ||
      !Array.isArray(responseTypes) || responseTypes.length !== 1 || responseTypes[0] !== "code" ||
      (body.scope !== undefined && typeof body.scope !== "string")) {
    throw new OAuthError("invalid_client_metadata", "Use authorization code with S256 PKCE.");
  }
  let redirectUris;
  try {
    if (!Array.isArray(body.redirect_uris) || !body.redirect_uris.length || body.redirect_uris.length > 5) throw new Error();
    redirectUris = [...new Set(body.redirect_uris.map(callbackUrl))];
  } catch {
    throw new OAuthError("invalid_redirect_uri", "Register up to five HTTPS or loopback callback URLs.");
  }
  const scopes = body.scope
    ? [...new Set(body.scope.split(/\s+/).filter((scope) => dynamicScopes.includes(scope)))]
    : dynamicScopes;
  if (!scopes.length) throw new OAuthError("invalid_client_metadata", "Request cv:read or cv:write.");
  return { name: name.trim(), redirectUris, scopes, authMethod };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "invalid_request" });
  }
  try {
    oauthConfig();
    const fields = registration(req);
    const ip = req.headers["x-vercel-forwarded-for"]?.split(",")[0].trim() || req.socket?.remoteAddress || "unknown";
    const allowed = await recordLoginAttempt([`oauth-register:${digest(ip)}`, "oauth-register:global"]);
    if (!allowed) {
      res.setHeader("Retry-After", "900");
      throw new OAuthError("temporarily_unavailable", "Too many client registrations. Try again later.", 429);
    }
    const id = `mcp-dcr-${randomBytes(24).toString("base64url")}`;
    const secret = fields.authMethod === "none" ? undefined : randomBytes(32).toString("base64url");
    const createdAt = Date.now();
    await registerOAuthClient({ ...fields, id, secretHash: secret ? digest(secret) : null, createdAt });
    return res.status(201).json({
      client_id: id,
      client_id_issued_at: Math.floor(createdAt / 1000),
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_name: fields.name,
      redirect_uris: fields.redirectUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: fields.authMethod,
      scope: fields.scopes.join(" "),
    });
  } catch (error) {
    return oauthError(res, error, "register");
  }
}
