import React, { useState } from "react";
import { FileText, LoaderCircle, AlertTriangle } from "lucide-react";
import { signIn } from "./api.js";

const C = { workspace: "#E7E5E0", ink: "#1C1917", accent: "#0F4C4C" };

export default function LoginPage({ onSignedIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { email: signedInAs } = await signIn(email, password);
      onSignedIn(signedInAs);
    } catch (err) {
      // The server deliberately does not say which half was wrong, and neither
      // does this. Repeat its message rather than inventing a friendlier one.
      setError(err.message);
      setBusy(false);
    }
  };

  const inputCls =
    "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-500 focus:ring-2 focus:ring-stone-200 disabled:opacity-60";

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: C.workspace, color: C.ink }}>
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-6 justify-center">
          <div className="h-9 w-9 rounded-lg flex items-center justify-center" style={{ background: C.accent }}>
            <FileText size={18} className="text-white" />
          </div>
          <span className="font-semibold tracking-tight">CV Builder</span>
        </div>

        <form onSubmit={submit} className="bg-white rounded-xl border border-stone-200 shadow-sm p-6">
          <h1 className="text-base font-semibold text-stone-900 mb-1">Sign in</h1>
          <p className="text-xs text-stone-500 mb-5">Your CVs are private to this account.</p>

          <label className="block mb-3">
            <span className="block text-xs font-semibold tracking-wide text-stone-600 mb-1">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
              placeholder="you@example.com"
              autoComplete="username"
              required
              autoFocus
              disabled={busy}
            />
          </label>

          <label className="block mb-4">
            <span className="block text-xs font-semibold tracking-wide text-stone-600 mb-1">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputCls}
              placeholder="••••••••"
              autoComplete="current-password"
              required
              disabled={busy}
            />
          </label>

          {error && (
            <p className="flex items-start gap-1.5 mb-4 text-[11px] text-red-800 bg-red-50 border border-red-200 rounded-md px-2.5 py-2">
              <AlertTriangle size={13} className="mt-px shrink-0" /> {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !email || !password}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-white transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ background: C.accent }}
          >
            {busy && <LoaderCircle size={14} className="animate-spin" />}
            {busy ? "Signing in" : "Login"}
          </button>

          <p className="mt-4 text-[11px] text-stone-400 text-center">
            You will stay signed in on this browser for 7 days.
          </p>
        </form>
      </div>
    </div>
  );
}
