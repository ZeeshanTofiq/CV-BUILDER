import React, { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CVBuilder from "./CVBuilder.jsx";
import LoginPage from "./LoginPage.jsx";
import { getSession, signOut } from "./api.js";

const C = { workspace: "#E7E5E0" };

/* The gate. Middleware already keeps an unauthenticated browser off `/`, and
   /api/workspace refuses to answer without a session, so this layer is about
   showing the right screen rather than about security. It also covers the case
   middleware cannot: a session that expires while the tab is open. */
export default function App() {
  const queryClient = useQueryClient();
  const [auth, setAuth] = useState("checking"); // checking | out | in
  const [email, setEmail] = useState("");

  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((s) => {
        if (cancelled) return;
        setEmail(s?.email || "");
        setAuth(s?.authenticated ? "in" : "out");
      })
      .catch(() => { if (!cancelled) setAuth("out"); });
    return () => { cancelled = true; };
  }, []);

  const signedIn = useCallback((who) => {
    setEmail(who);
    setAuth("in");
    // Middleware bounces a signed in browser off /login, and this is also how
    // the address bar stops saying /login after a successful sign in.
    if (window.location.pathname !== "/") window.history.replaceState(null, "", "/");
  }, []);

  /* Used both by the Logout button and by a 401 arriving mid session. The
     server call is best effort: if it fails the cookie may survive, but the
     local state is already signed out and the next request will 401 anyway. */
  const signedOut = useCallback(async () => {
    try { await signOut(); } catch { /* clearing local state matters more */ }
    queryClient.clear();
    setEmail("");
    setAuth("out");
    if (window.location.pathname !== "/login") window.history.replaceState(null, "", "/login");
  }, [queryClient]);

  if (auth === "checking") {
    return (
      <div className="h-screen flex items-center justify-center" style={{ background: C.workspace }}>
        <div className="text-sm text-stone-500">Checking your session...</div>
      </div>
    );
  }

  if (auth === "out") return <LoginPage onSignedIn={signedIn} />;

  return <CVBuilder authEmail={email} onSignOut={signedOut} />;
}
