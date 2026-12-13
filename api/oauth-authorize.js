import { createHmac, randomBytes } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { getSession } from "./_lib/auth.js";
import { issueOAuthCode } from "./_lib/db.js";
import { allowsScope, checkedParameters, digest, formParameters, getOAuthClient, matchesRedirect, OAuthError, oauthConfig, oauthError, oauthScopes } from "./_lib/oauth.js";

const route = "/api/oauth-authorize";
const purpose = "cv-builder-mcp-consent";

function consentKey() {
  if (!process.env.AUTH_SECRET) throw new Error("Missing session signing secret.");
  return createHmac("sha256", process.env.AUTH_SECRET).update(purpose).digest();
}

function redirect(res, url) {
  res.setHeader("Location", String(url));
  return res.status(303).end();
}

function clientResponse(res, config, request, fields) {
  if (fields.error) console.warn("[oauth]", "authorize", fields.error);
  const url = new URL(request.redirect_uri);
  for (const [name, value] of Object.entries({ ...fields, state: request.state, iss: config.issuer })) {
    if (value !== undefined) url.searchParams.set(name, value);
  }
  return redirect(res, url);
}

function parseRequest(client, input) {
  if (!client || !matchesRedirect(client, input.redirect_uri)) {
    throw new OAuthError("invalid_request", "This OAuth client or callback URL is not registered.");
  }
  const requestedScopes = [...new Set((input.scope?.trim() || "cv:read").split(/\s+/))];
  // Automatic registrations may request scopes from an older discovery response.
  const scope = client.dynamic ? requestedScopes.filter((requested) => client.scopes.includes(requested)) : requestedScopes;
  return {
    client_id: client.id, redirect_uri: input.redirect_uri, state: input.state, resource: input.resource,
    challenge: input.code_challenge, method: input.code_challenge_method, type: input.response_type, scope,
  };
}

function validateRequest(config, request, client) {
  if (request.type !== "code") return "unsupported_response_type";
  if (request.resource !== config.resource) return "invalid_target";
  if (!request.state || request.state.length > 1024 || request.method !== "S256" || !/^[\w-]{43}$/.test(request.challenge ?? "")) {
    return "invalid_request";
  }
  if (!request.scope.length || request.scope.some((scope) => !client.scopes.includes(scope))) return "invalid_scope";
  return null;
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

function consentPage(res, client, email, ticket, scopes, callback) {
  const callbackOrigin = new URL(callback).origin;
  if (!/^https?:\/\/(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?$/i.test(callbackOrigin)) {
    throw new OAuthError("invalid_request", "The registered callback has an invalid host.");
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // Keep the same-origin POST's Origin header without sending the consent URL.
  res.setHeader("Referrer-Policy", "strict-origin");
  // Some browsers also apply form-action to the POST's redirect.
  res.setHeader("Content-Security-Policy", `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${callbackOrigin}; base-uri 'none'; frame-ancestors 'none'`);
  return res.status(200).end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect to CV Builder</title>
<style>
body{font:16px system-ui,sans-serif;color:#1c1917;background:#f5f5f4;margin:0;padding:2rem 1rem}
main{background:#fff;border:1px solid #d6d3d1;border-radius:1rem;max-width:28rem;margin:3rem auto;padding:1.5rem}
h1{font-size:1.5rem;margin-top:0}p,li{line-height:1.5;overflow-wrap:anywhere}
form{display:flex;gap:.75rem;justify-content:flex-end;margin-top:1.5rem}
button{font:inherit;padding:.55rem .85rem;border-radius:.45rem;border:1px solid #a8a29e;background:#fff;color:#1c1917;cursor:pointer}
button[value=approve]{background:#0f4c4c;border-color:#0f4c4c;color:#fff}
button:focus-visible{outline:2px solid #0f4c4c;outline-offset:3px}
</style>
</head>
<body><main>
<h1>Connect ${escapeHtml(client.name)}</h1>
<p>Signed in to CV Builder as <strong>${escapeHtml(email)}</strong>. This client is requesting permission to:</p>
<ul>${scopes.map((scope) => `<li>${escapeHtml(oauthScopes[scope])}</li>`).join("")}</ul>
<p>Access lasts up to 30 days, even after your browser session expires. Signing out of this session ends access early.</p>
<p>After approval, the browser returns to <strong>${escapeHtml(callbackOrigin)}</strong>.</p>
<form method="post" action="${route}">
<input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
<button type="submit" name="decision" value="deny">Cancel</button>
<button type="submit" name="decision" value="approve">Allow access</button>
</form></main></body></html>`);
}

async function showConsent(req, res, config) {
  const inputs = checkedParameters(new URL(req.url, config.origin).searchParams);
  const client = await getOAuthClient(config, inputs.client_id);
  const request = parseRequest(client, inputs);
  const problem = validateRequest(config, request, client);
  if (problem) return clientResponse(res, config, request, { error: problem });
  const session = await getSession(req);
  if (!session) {
    const login = new URL("/login", config.origin);
    login.searchParams.set("next", `${route}?${new URLSearchParams(inputs)}`);
    return redirect(res, login);
  }
  if (request.scope.some((scope) => !allowsScope(client, session.user, scope))) {
    return clientResponse(res, config, request, { error: "invalid_scope" });
  }
  const ticket = await new SignJWT({ request, sid: session.id })
    .setProtectedHeader({ alg: "HS256" }).setIssuer(config.issuer).setAudience(purpose)
    .setSubject(session.user.id).setJti(crypto.randomUUID()).setExpirationTime("5m")
    .sign(consentKey());
  return consentPage(res, client, session.user.email, ticket, request.scope, request.redirect_uri);
}

async function submitConsent(req, res, config) {
  if (req.headers.origin !== config.origin) throw new OAuthError("invalid_request", "Open the consent page from CV Builder.", 403);
  const { ticket, decision } = formParameters(req);
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(ticket, consentKey(), {
      algorithms: ["HS256"], issuer: config.issuer, audience: purpose, requiredClaims: ["exp", "sub", "jti"],
    }));
  } catch {
    throw new OAuthError("invalid_request", "This consent page expired. Reconnect from your client.");
  }
  const session = await getSession(req);
  const { request } = claims;
  const client = await getOAuthClient(config, request.client_id);
  if (!client || !matchesRedirect(client, request.redirect_uri)) throw new OAuthError("invalid_request", "The client registration changed.");
  if (!session || claims.sub !== session.user.id || claims.sid !== session.id || decision !== "approve") {
    return clientResponse(res, config, request, { error: "access_denied" });
  }
  const problem = validateRequest(config, request, client);
  if (problem || request.scope.some((scope) => !allowsScope(client, session.user, scope))) {
    return clientResponse(res, config, request, { error: problem ?? "invalid_scope" });
  }
  const code = randomBytes(32).toString("base64url");
  const issued = await issueOAuthCode({
    hash: digest(code), ticketId: claims.jti, userId: session.user.id, sessionId: session.id, clientId: client.id,
    redirectUri: request.redirect_uri, resource: request.resource, challenge: request.challenge,
    scope: request.scope.join(" "), expiresAt: Date.now() + 90_000,
  });
  return clientResponse(res, config, request, issued ? { code } : { error: "invalid_request" });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  try {
    if (req.method === "GET") return await showConsent(req, res, oauthConfig());
    if (req.method === "POST") return await submitConsent(req, res, oauthConfig());
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "invalid_request" });
  } catch (error) {
    return oauthError(res, error, "authorize");
  }
}
