import { readCookie, verifySession } from "./api/_lib/session.js";

/* Edge middleware, so an unauthenticated request for the app never gets the
   app shell back at all. This is belt and braces: the data itself is already
   behind requireSession in /api/workspace, and the client shows the login form
   on its own if middleware is unavailable. Three independent layers, each of
   which is enough by itself.

   Only the SPA entry paths are matched. Assets, /api and everything else
   fall straight through. */
export const config = { matcher: ["/", "/login", "/manage-users"] };

export default async function middleware(request) {
  const url = new URL(request.url);
  const claims = await verifySession(
    readCookie(request.headers.get("cookie")),
    process.env.AUTH_SECRET
  );
  const atLogin = url.pathname === "/login";

  if (!claims && !atLogin) {
    const login = new URL("/login", url);
    if (url.pathname === "/manage-users") login.searchParams.set("next", url.pathname);
    if (url.pathname === "/" && url.searchParams.has("cv")) {
      login.searchParams.set("cv", url.searchParams.get("cv"));
    }
    return Response.redirect(login, 307);
  }
  return undefined; // Only the API can tell whether a signed cookie was revoked.
}
