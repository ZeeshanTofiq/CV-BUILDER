import { SignJWT } from "jose";
import { consumeOAuthCode, createMcpSession, findSessionUser } from "./_lib/db.js";
import { allowsScope, authenticateClient, digest, formParameters, matchesRedirect, OAuthError, oauthConfig, oauthError, signingKeys } from "./_lib/oauth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "invalid_request" });
  }
  try {
    const config = oauthConfig();
    const input = formParameters(req);
    const client = await authenticateClient(config, input, req.headers.authorization);
    if (input.grant_type !== "authorization_code") throw new OAuthError("unsupported_grant_type", "Use authorization_code.");
    if (input.resource !== config.resource) throw new OAuthError("invalid_target", "Use the configured MCP resource URL.");
    if (!/^[\w-]{43}$/.test(input.code ?? "") || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.code_verifier ?? "") ||
        !matchesRedirect(client, input.redirect_uri)) {
      throw new OAuthError("invalid_grant", "The authorization code or its parameters are invalid.");
    }
    const keys = signingKeys();
    const grant = await consumeOAuthCode({
      hash: digest(input.code),
      clientId: client.id,
      redirectUri: input.redirect_uri,
      resource: input.resource,
      challenge: digest(input.code_verifier),
    });
    const user = grant && await findSessionUser(grant.user_id, grant.session_id);
    if (!user || !grant.scope.split(" ").every((scope) => allowsScope(client, user, scope))) {
      throw new OAuthError("invalid_grant", "Start a new authorization request.");
    }
    const lifetime = 30 * 24 * 60 * 60;
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + lifetime;
    const sessionId = await createMcpSession(user.id, grant.session_id, expiresAt * 1000);
    if (!sessionId) throw new OAuthError("invalid_grant", "Start a new authorization request.");
    const token = await new SignJWT({ scope: grant.scope, sid: sessionId, client_id: client.id })
      .setProtectedHeader({ alg: "RS256", kid: keys.publicKey.kid, typ: "at+jwt" })
      .setIssuer(config.issuer).setSubject(user.id).setAudience(config.resource)
      .setIssuedAt(issuedAt).setExpirationTime(expiresAt).setJti(crypto.randomUUID()).sign(keys.privateKey);
    return res.status(200).json({ access_token: token, token_type: "Bearer", expires_in: lifetime, scope: grant.scope });
  } catch (error) {
    return oauthError(res, error, "token");
  }
}
