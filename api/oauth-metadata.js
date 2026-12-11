import { clientAuthMethods, oauthConfig, oauthError, oauthScopes, signingKeys } from "./_lib/oauth.js";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "invalid_request" });
  }
  try {
    if (req.query?.keys === "1") return res.status(200).json({ keys: [signingKeys().publicKey] });
    const config = oauthConfig();
    return res.status(200).json({
      issuer: config.issuer,
      authorization_endpoint: `${config.origin}/api/oauth-authorize`,
      token_endpoint: `${config.origin}/api/oauth-token`,
      registration_endpoint: `${config.origin}/api/oauth-register`,
      jwks_uri: `${config.origin}/.well-known/jwks.json`,
      authorization_response_iss_parameter_supported: true,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: clientAuthMethods,
      scopes_supported: Object.keys(oauthScopes),
    });
  } catch (error) {
    return oauthError(res, error);
  }
}
