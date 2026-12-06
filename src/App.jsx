import React, { useCallback, useEffect, useRef, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CVBuilder from "./CVBuilder.jsx";
import LoginPage from "./LoginPage.jsx";
import ManageUsers from "./ManageUsers.jsx";
import { accountApi, getSession, signOut } from "./api.js";

function createAccountCache() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 1 && ((error.status ?? 0) < 400 || error.status >= 500),
      },
      mutations: { retry: 0 },
    },
  });
}

const USERS_PATH = "/manage-users";

function requestedPath() {
  const { pathname, search } = window.location;
  const requested = new URLSearchParams(search).get("next");
  return pathname === USERS_PATH || (pathname === "/login" && requested === USERS_PATH) ? USERS_PATH : "/";
}

function AccountWorkspace({ session, onSignOut }) {
  const admin = session.account.role === "admin";
  const currentPath = () => admin && window.location.pathname === USERS_PATH ? USERS_PATH : "/";
  const [path, setPath] = useState(currentPath);
  const [editorVisited, setEditorVisited] = useState(() => currentPath() === "/");
  const editor = useRef(null);

  const navigate = (next, updateHistory = true) => {
    if (updateHistory && window.location.pathname !== next) window.history.pushState(null, "", next);
    if (next === "/") setEditorVisited(true);
    setPath(next);
  };

  useEffect(() => {
    const handlePop = () => {
      const next = admin && window.location.pathname === USERS_PATH ? USERS_PATH : "/";
      navigate(next, false);
    };
    window.addEventListener("popstate", handlePop);
    return () => window.removeEventListener("popstate", handlePop);
  }, [admin]);

  const inUsers = admin && path === USERS_PATH;
  const backToEditor = () => {
    navigate("/");
    requestAnimationFrame(() => editor.current?.querySelector('[aria-label="Manage users"]')?.focus());
  };

  return (
    <>
      {editorVisited && (
        <div ref={editor} hidden={inUsers} inert={inUsers}>
          <CVBuilder api={session.api} authEmail={session.account.email} onSignOut={onSignOut}
            onManageUsers={admin ? () => navigate(USERS_PATH) : undefined} />
        </div>
      )}
      {inUsers && (
        <ManageUsers api={session.api} currentId={session.account.id} onBack={backToEditor} onSignOut={onSignOut} />
      )}
    </>
  );
}

export default function App() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const signingOut = useRef(false);

  const signedIn = useCallback((account) => {
    setSession({ account, api: accountApi(account.id), cache: createAccountCache() });
    setChecking(false);
    const destination = account.role === "admin" ? requestedPath() : "/";
    if (window.location.pathname !== destination) window.history.replaceState(null, "", destination);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((account) => {
        if (cancelled) return;
        if (account.authenticated) signedIn(account);
        else setChecking(false);
      })
      .catch(() => { if (!cancelled) setChecking(false); });
    return () => { cancelled = true; };
  }, [signedIn]);

  const signedOut = useCallback(async () => {
    if (!session || signingOut.current) return;
    signingOut.current = true;
    try { await signOut(session.account.id); } catch { /* Clearing the local account still closes its workspace. */ }
    session.cache.clear();
    setSession(null);
    signingOut.current = false;
    if (window.location.pathname !== "/login") window.history.replaceState(null, "", "/login");
  }, [session]);

  if (checking) {
    return (
      <div className="h-screen flex items-center justify-center bg-stone-200">
        <div className="text-sm text-stone-600">Checking your session…</div>
      </div>
    );
  }

  if (!session) return <LoginPage onSignedIn={signedIn} />;

  return (
    <QueryClientProvider client={session.cache}>
      <AccountWorkspace session={session} onSignOut={signedOut} />
    </QueryClientProvider>
  );
}
