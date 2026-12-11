import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Search, Users, WandSparkles } from "lucide-react";
import { Btn, Field, inputCls, Modal, Select, Text } from "./ui.jsx";

const accountsKey = ["accounts"];
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const roleLabel = (role) => role === "admin" ? "Administrator" : "User";

function generatePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*-";
  const random = new Uint8Array(24);
  let password;
  do {
    crypto.getRandomValues(random);
    // The alphabet has 64 characters, so a byte maps uniformly to a character.
    password = Array.from(random, (byte) => alphabet[byte % alphabet.length]).join("");
  } while (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[2-9]/.test(password) || !/[^a-zA-Z0-9]/.test(password));
  return password;
}

function AccountDialog({ api, account, currentId, onClose, onCreated, onSignOut, onNotice }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("user");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const passwordInput = useRef(null);
  const submitting = useRef(false);
  const isSelf = account?.id === currentId;

  const dismiss = () => {
    if (submitting.current) return;
    if (saved && isSelf) onSignOut();
    else onClose();
  };

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopyStatus("Password copied.");
    } catch {
      setVisible(true);
      requestAnimationFrame(() => { passwordInput.current?.focus(); passwordInput.current?.select(); });
      setCopyStatus("Clipboard unavailable. Copy the selected password manually.");
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting.current || saved) return;
    if (!account && !name.trim()) { setError("Enter the user’s name."); return; }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      if (account) {
        await api.resetPassword(account.id, password);
        if (!isSelf) onNotice(`Password changed for ${account.email}.`);
      } else {
        const created = await api.createAccount({ name: name.trim(), email, password, role });
        onCreated(created);
      }
      setSaved(true);
    } catch (problem) {
      if (problem.unauthorized) onSignOut();
      else setError(problem.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal open title={saved ? (account ? "Password changed" : "User created") : (account ? "Change password" : "Create user")} onClose={dismiss}>
      <form onSubmit={submit} aria-busy={busy}>
        {account && (
          <p className="mb-4 break-words text-sm text-stone-700">
            {account.name ? `${account.name} · ` : ""}{account.email}
          </p>
        )}
        {!account && !saved && (
          <fieldset disabled={busy}>
            <Field label="Full name"><Text autoFocus required maxLength={100} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Email"><Text type="email" required maxLength={254} autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Role">
              <Select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="user">User</option>
                <option value="admin">Administrator</option>
              </Select>
            </Field>
          </fieldset>
        )}

        {saved && (
          <p role="status" className="mb-3 break-words text-sm text-stone-700">
            {isSelf ? "Copy your new password before signing in again." : "Copy the password now if you need to share it with the user."}
          </p>
        )}
        <Field label={account ? "New password" : "Password"} hint={saved ? undefined : "Use at least 12 characters or generate a strong password."}>
          <Text ref={passwordInput} type={visible ? "text" : "password"} value={password}
            onChange={(e) => { setPassword(e.target.value); setCopyStatus(""); }}
            readOnly={busy || saved} autoFocus={!!account && !saved}
            autoComplete="new-password" autoCapitalize="none" spellCheck={false}
            required minLength={12} maxLength={256} />
        </Field>
        <div className="mb-3 flex flex-wrap gap-2">
          {!saved && (
            <Btn type="button" variant="outline" size="sm" className="min-h-8" disabled={busy} onClick={() => {
              setPassword(generatePassword());
              setVisible(true);
              setCopyStatus("");
            }}>
              <WandSparkles size={14} /> Generate password
            </Btn>
          )}
          <Btn type="button" size="sm" className="min-h-8" onClick={() => setVisible((previous) => !previous)}>
            {visible ? <EyeOff size={14} /> : <Eye size={14} />} {visible ? "Hide password" : "Show password"}
          </Btn>
          {password && (
            <Btn type="button" size="sm" className="min-h-8" onClick={copyPassword}>
              <Copy size={14} /> Copy password
            </Btn>
          )}
        </div>
        {copyStatus && <p className="mb-3 text-xs text-stone-600" role="status">{copyStatus}</p>}
        {account && !saved && (
          <p className="mb-3 rounded-md bg-stone-100 p-2.5 text-xs text-stone-700">
            {isSelf ? "Save any open CV edits first. Changing your password will sign you out." : "Changing this password signs the user out of all active sessions."}
          </p>
        )}
        {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          {saved ? (
            <Btn type="button" variant="primary" onClick={dismiss}>{isSelf ? "Sign in again" : "Done"}</Btn>
          ) : (
            <>
              <Btn type="button" variant="outline" onClick={dismiss} disabled={busy}>Cancel</Btn>
              <Btn type="submit" variant="primary" loading={busy}>{account ? "Change password" : "Create user"}</Btn>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

function EditAccountDialog({ api, account, currentId, onClose, onSaved, onSignOut }) {
  const [name, setName] = useState(account.name ?? "");
  const [email, setEmail] = useState(account.email);
  const [role, setRole] = useState(account.role);
  const [disabled, setDisabled] = useState(account.disabledAt != null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isSelf = account.id === currentId;

  const changes = {};
  if (name.trim() !== (account.name ?? "")) changes.name = name;
  if (email.trim() !== account.email) changes.email = email;
  if (!isSelf && role !== account.role) changes.role = role;
  if (!isSelf && disabled !== (account.disabledAt != null)) changes.disabled = disabled;

  const save = async (event) => {
    event.preventDefault();
    if (busy || !Object.keys(changes).length) return;
    setBusy(true);
    setError("");
    try {
      const updated = await api.updateAccount(account.id, changes);
      onSaved(updated);
      onClose();
    } catch (problem) {
      if (problem.unauthorized) onSignOut();
      else setError(problem.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title="Edit user" onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={save}>
        <Field label="Name"><Text value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><Text type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Role">
          <Select disabled={isSelf} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="user">User</option>
            <option value="admin">Administrator</option>
          </Select>
        </Field>
        <Field label="Account status" hint="Deactivating revokes access and preserves saved CVs.">
          <Select disabled={isSelf} value={disabled ? "disabled" : "active"} onChange={(e) => setDisabled(e.target.value === "disabled")}>
            <option value="active">Active</option>
            <option value="disabled">Deactivated</option>
          </Select>
        </Field>
        {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Btn type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant={changes.disabled ? "danger" : "primary"} loading={busy} disabled={!Object.keys(changes).length}>
            {changes.disabled ? "Deactivate user" : "Save changes"}
          </Btn>
        </div>
      </form>
    </Modal>
  );
}

export default function ManageUsers({ api, currentId, onBack, onSignOut }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: accountsKey, queryFn: ({ signal }) => api.fetchAccounts(signal), staleTime: 0, refetchOnWindowFocus: true });
  const [term, setTerm] = useState("");
  const [role, setRole] = useState("all");
  const [sort, setSort] = useState("newest");
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState("");
  const trigger = useRef(null);
  const heading = useRef(null);

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    if (query.error?.unauthorized) onSignOut();
  }, [query.error, onSignOut]);

  const accounts = query.data?.users ?? [];
  const search = term.trim().toLocaleLowerCase();
  const shown = accounts.filter((account) =>
    (role === "all" || account.role === role) &&
    [account.name, account.email].some((value) => value?.toLocaleLowerCase().includes(search)),
  ).sort((a, b) => sort === "name"
    ? (a.name || a.email).localeCompare(b.name || b.email)
    : Number(b.createdAt) - Number(a.createdAt));

  const showDialog = (event, account = null, edit = false) => {
    trigger.current = event.currentTarget;
    setNotice("");
    setDialog({ account, edit });
  };

  const closeDialog = () => {
    setDialog(null);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else heading.current?.focus();
    });
  };

  const rememberAccount = (created) => {
    queryClient.setQueryData(accountsKey, (previous) => previous
      ? { users: [...previous.users.filter((account) => account.id !== created.id), created] }
      : previous);
    void queryClient.invalidateQueries({ queryKey: accountsKey });
    setNotice(dialog?.edit ? `Updated ${created.email}.` : `Created account for ${created.email}.`);
  };

  return (
    <div className="min-h-screen bg-stone-100 text-stone-900">
      <div inert={Boolean(dialog)}>
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center px-4 py-3 sm:px-6">
            <Btn type="button" variant="ghost" onClick={onBack}>
              <ArrowLeft size={16} /> Back to CV Builder
            </Btn>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <h1 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-2xl font-semibold tracking-tight outline-none">
              <Users size={22} className="text-stone-600" /> Manage users
            </h1>
            <Btn type="button" variant="primary" onClick={showDialog}>
              <Plus size={16} /> Create user
            </Btn>
          </div>

          {notice && <p role="status" className="mb-3 break-words rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
          <section aria-label="User accounts" aria-busy={query.isPending} className="rounded-xl border border-stone-200 bg-white">
            <div className="grid grid-cols-2 gap-2 border-b border-stone-200 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_9rem] sm:p-4">
              <div className="relative col-span-2 min-w-0 sm:col-span-1">
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 text-stone-500" />
                <input type="search" className={`${inputCls} pl-9`} aria-label="Search users by name or email"
                  placeholder="Search by name or email" value={term} onChange={(e) => setTerm(e.target.value)} />
              </div>
              <Select aria-label="Filter by role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="all">All roles</option>
                <option value="admin">Administrators</option>
                <option value="user">Users</option>
              </Select>
              <Select aria-label="Sort accounts" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="newest">Newest first</option>
                <option value="name">Name (A–Z)</option>
              </Select>
            </div>
            {query.isPending ? (
              <p role="status" className="px-4 py-10 text-center text-sm text-stone-600">Loading users…</p>
            ) : query.isError ? (
              <div className="p-4 text-sm">
                <p role="alert" className="mb-2 text-stone-700">{query.error.message}</p>
                <Btn type="button" variant="outline" onClick={() => query.refetch()}>Try again</Btn>
              </div>
            ) : !shown.length ? (
              <div className="px-4 py-10 text-center text-sm text-stone-600">
                <p role="status">{search || role !== "all" ? "No users match your search or filter." : "No accounts yet."}</p>
                {(search || role !== "all") && (
                  <Btn type="button" variant="outline" className="mt-3" onClick={() => { setTerm(""); setRole("all"); }}>Clear filters</Btn>
                )}
              </div>
            ) : (
              <>
                <p role="status" className="border-b border-stone-100 px-4 py-2 text-xs text-stone-600">
                  {shown.length} of {accounts.length} accounts
                </p>
                <table className="w-full table-fixed text-left text-sm">
                  <thead className="bg-stone-50 text-xs text-stone-700">
                    <tr>
                      <th scope="col" className="px-3 py-2 sm:px-4">User</th>
                      <th scope="col" className="hidden w-32 px-2 py-2 sm:table-cell">Role</th>
                      <th scope="col" className="hidden w-40 px-2 py-2 md:table-cell">Created</th>
                      <th scope="col" className="w-24 px-2 py-2 sm:w-44 sm:px-4"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {shown.map((account) => (
                      <tr key={account.id} className="hover:bg-stone-50">
                        <td className="px-3 py-3 sm:px-4">
                          {account.name && <p className="break-words font-medium">{account.name}</p>}
                          <p className={`break-words ${account.name ? "text-xs text-stone-600" : "font-medium"}`}>
                            {account.email}{account.id === currentId && <span className="ml-1 text-xs text-stone-600">(you)</span>}
                          </p>
                          <p className="mt-0.5 text-xs text-stone-600 sm:hidden">{roleLabel(account.role)}</p>
                          {account.disabledAt != null && <p className="mt-0.5 text-xs text-stone-600">Deactivated</p>}
                        </td>
                        <td className="hidden px-2 py-3 text-xs text-stone-700 sm:table-cell">{roleLabel(account.role)}</td>
                        <td className="hidden px-2 py-3 text-xs text-stone-700 md:table-cell">{date.format(Number(account.createdAt))}</td>
                        <td className="px-2 py-3 text-right sm:px-4">
                          <Btn type="button" variant="outline" size="icon" className="h-8 min-w-8 sm:px-2"
                            onClick={(e) => showDialog(e, account)} aria-label={`Change password for ${account.email}`} title="Change password">
                            <KeyRound size={14} />
                          </Btn>
                          <Btn type="button" variant="outline" size="icon" className="ml-1 h-8 min-w-8 sm:px-2"
                            onClick={(e) => showDialog(e, account, true)} aria-label={`Edit ${account.email}`} title="Edit user">
                            <Pencil size={14} /> <span className="hidden text-xs sm:inline">Edit</span>
                          </Btn>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </main>
      </div>
      {dialog?.edit && (
        <EditAccountDialog api={api} account={dialog.account} currentId={currentId} onClose={closeDialog}
          onSaved={rememberAccount} onSignOut={onSignOut} />
      )}
      {dialog && !dialog.edit && (
        <AccountDialog api={api} account={dialog.account} currentId={currentId} onClose={closeDialog}
          onCreated={rememberAccount} onSignOut={onSignOut} onNotice={setNotice} />
      )}
    </div>
  );
}
