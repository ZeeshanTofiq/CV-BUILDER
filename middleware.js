import { readCookie, verifySession } from "./api/_lib/session.js";

/* Edge middleware, so an unauthenticated request for the app never gets the
   app shell back at all. This is belt and braces: the data itself is already
   behind requireSession in /api/workspace, and the client shows the login form
   on its own if middleware is unavailable. Three independent layers, each of
   which is enough by itself.

   Only the two SPA entry paths are matched. Assets, /api and everything else
   fall straight through. */
export const config = { matcher: ["/", "/login"] };

export default async function middleware(request) {
  const url = new URL(request.url);
  const claims = await verifySession(
    readCookie(request.headers.get("cookie")),
    process.env.AUTH_SECRET
  );
  const atLogin = url.pathname === "/login";

  if (!claims && !atLogin) return Response.redirect(new URL("/login", url), 307);
  if (claims && atLogin) return Response.redirect(new URL("/", url), 307);
  return undefined; // signed in on /, or signed out on /login: carry on
}
