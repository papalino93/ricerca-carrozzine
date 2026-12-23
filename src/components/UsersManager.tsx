"use client";

import { useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import type { AdminUser } from "@/lib/users";
import { useConfirm } from "./ConfirmDialog";
import { useModalA11y } from "./useModalA11y";

interface UsersManagerProps {
  initialUsers: AdminUser[];
  currentUsername: string;
  /** Account configurato su Vercel: entra sempre, non si revoca da qui. */
  mainUsername: string | null;
  /** null = stato non letto. */
  initialTwoFactorUsernames: string[] | null;
  onToast: (message: string) => void;
}

const MIN_PASSWORD = 8;
const uguali = (a: string, b: string | null) => a.toLowerCase() === b?.toLowerCase();

/** Password da dettare a voce o copiare a mano: niente caratteri che si
 * confondono (0/O, 1/l/I). Sedici simboli su 32, circa 80 bit. */
function passwordCasuale(): string {
  const simboli = "abcdefghijkmnpqrstuvwxyz23456789";
  const gruppi: string[] = [];
  const byte = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 16; i += 4) {
    gruppi.push([...byte.slice(i, i + 4)].map((b) => simboli[b % simboli.length]).join(""));
  }
  return gruppi.join("-");
}

export function UsersManager({
  initialUsers,
  currentUsername,
  mainUsername,
  initialTwoFactorUsernames,
  onToast,
}: UsersManagerProps) {
  const confirmAction = useConfirm();
  const [users, setUsers] = useState(initialUsers);
  const [twoFactorUsernames, setTwoFactorUsernames] = useState(
    initialTwoFactorUsernames?.map((u) => u.toLowerCase()) ?? null
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [creato, setCreato] = useState<string | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmationPassword, setConfirmationPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const passwordDialogRef = useModalA11y(closeReset, Boolean(passwordTarget));

  async function invia(url: string, init: RequestInit, fallback: string) {
    const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
    const body = await readJson(res);
    if (!res.ok) throw new Error(body.error || fallback);
    return body;
  }

  async function handleDisableTwoFactor(u: string) {
    if (
      !(await confirmAction({
        title: `Disattivare il 2FA di “${u}”?`,
        description:
          "Da usare solo se ha perso sia il telefono sia i codici di recupero. Entrerà con la sola password finché non lo riattiva.",
        confirmLabel: "Disattiva 2FA",
        tone: "danger",
      }))
    )
      return;
    setSaving(true);
    setError(null);
    try {
      await invia(
        "/api/auth/2fa/admin-disable",
        { method: "POST", body: JSON.stringify({ username: u }) },
        "Impossibile disattivare il 2FA"
      );
      setTwoFactorUsernames((list) => list?.filter((x) => x !== u.toLowerCase()) ?? null);
      onToast(`2FA disattivato per ${u}`);
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setAddError(null);
    setCreato(null);
    try {
      const body = await invia(
        "/api/utenti",
        { method: "POST", body: JSON.stringify({ username, password }) },
        "Impossibile aggiungere l'utente"
      );
      setUsers(body.users);
      setCreato(username.trim());
      setUsername("");
      setPassword("");
      setShowPassword(false);
    } catch (err) {
      setAddError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function openReset(u: string) {
    setPasswordTarget(u);
    setNewPassword("");
    setConfirmationPassword("");
    setShowNewPassword(false);
    setError(null);
    setResetError(null);
  }

  function closeReset() {
    if (saving) return;
    setPasswordTarget(null);
    setNewPassword("");
    setConfirmationPassword("");
    setShowNewPassword(false);
    setResetError(null);
  }

  async function handleReset(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordTarget || saving) return;
    if (newPassword.length < MIN_PASSWORD) {
      setResetError(`La password deve contenere almeno ${MIN_PASSWORD} caratteri.`);
      return;
    }
    if (newPassword !== confirmationPassword) {
      setResetError("Le due password non coincidono.");
      return;
    }

    setSaving(true);
    setResetError(null);
    try {
      const body = await invia(
        "/api/utenti",
        { method: "PATCH", body: JSON.stringify({ username: passwordTarget, password: newPassword }) },
        "Impossibile reimpostare la password"
      );
      setUsers(body.users);
      onToast(`Password aggiornata per ${passwordTarget}`);
      setPasswordTarget(null);
      setNewPassword("");
      setConfirmationPassword("");
      setShowNewPassword(false);
    } catch (err) {
      setResetError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(u: string) {
    if (
      !(await confirmAction({
        title: `Revocare l'accesso a “${u}”?`,
        description: "Non potrà più entrare; se è collegato adesso, verrà fatto uscire entro un quarto d'ora.",
        confirmLabel: "Revoca accesso",
        tone: "danger",
      }))
    )
      return;
    setSaving(true);
    setError(null);
    try {
      const body = await invia(
        `/api/utenti?username=${encodeURIComponent(u)}`,
        { method: "DELETE" },
        "Impossibile rimuovere l'utente"
      );
      setUsers(body.users);
      setTwoFactorUsernames((list) => list?.filter((x) => x !== u.toLowerCase()) ?? null);
      onToast(`Accesso revocato a ${u}`);
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  // L'account principale compare nel foglio solo dopo un recupero della
  // password: in tutti gli altri casi lo si aggiunge qui in cima, o
  // l'elenco farebbe credere che chi legge non esista.
  const nelFoglio = (u: string) => users.some((x) => uguali(x.username, u));
  const elenco =
    mainUsername && !nelFoglio(mainUsername)
      ? [mainUsername, ...users.map((u) => u.username)]
      : users.map((u) => u.username);

  return (
    <section className="panel">
      <h2>Chi può entrare</h2>
      <p className="hint imp-intro">
        Ogni persona entra con il suo username e la sua password. Tutti gli utenti vedono e possono modificare tutto,
        comprese queste impostazioni: autorizza solo chi serve.
      </p>

      {error ? (
        <div className="banner error" role="alert">
          {error}
        </div>
      ) : null}

      <ul className="imp-lista">
        {elenco.map((u) => {
          const isSelf = uguali(u, currentUsername);
          const isMain = uguali(u, mainUsername);
          const has2fa = twoFactorUsernames?.includes(u.toLowerCase()) ?? false;
          return (
            <li key={u} className="imp-voce">
              <span>
                <span className="imp-voce-nome">
                  {u}
                  {isSelf ? <span className="imp-etichetta tu">tu</span> : null}
                  {isMain ? <span className="imp-etichetta">principale</span> : null}
                </span>
                <span className="imp-voce-info">
                  {twoFactorUsernames === null ? "2FA: stato non letto" : has2fa ? "2FA attivo" : "Senza 2FA"}
                  {isMain && !nelFoglio(u) ? " · password impostata su Vercel" : ""}
                </span>
              </span>
              <span className="imp-voce-azioni">
                {nelFoglio(u) ? (
                  <button
                    className="btn"
                    type="button"
                    onClick={() => openReset(u)}
                    disabled={saving}
                    aria-label={`Cambia password di ${u}`}
                  >
                    Cambia password
                  </button>
                ) : null}
                {has2fa && !isSelf ? (
                  <button
                    className="btn"
                    type="button"
                    onClick={() => handleDisableTwoFactor(u)}
                    disabled={saving}
                    aria-label={`Disattiva il 2FA di ${u}`}
                  >
                    Disattiva 2FA
                  </button>
                ) : null}
                {!isSelf && !isMain ? (
                  <button
                    className="btn ghost imp-elimina"
                    type="button"
                    onClick={() => handleRemove(u)}
                    disabled={saving}
                    aria-label={`Revoca l'accesso di ${u}`}
                  >
                    Revoca
                  </button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>

      <form className="imp-modulo" onSubmit={handleAdd}>
        <h3>Autorizza una persona</h3>
        <div className="field-row">
          <div className="field">
            <label htmlFor="imp-nuovo-username">Username</label>
            <input
              id="imp-nuovo-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={40}
              // "off" non basta: senza un nome diverso da "username" il
              // browser propone (e a volte compila) l'account di chi è entrato.
              name="imp-nuovo-username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="imp-nuova-password">Password (almeno {MIN_PASSWORD} caratteri)</label>
            <div className="password-change-input">
              <input
                id="imp-nuova-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={MIN_PASSWORD}
                maxLength={200}
                autoComplete="new-password"
                required
              />
              <button
                className="btn ghost password-toggle"
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Nascondi password" : "Mostra password"}
              >
                {showPassword ? "Nascondi" : "Mostra"}
              </button>
            </div>
          </div>
        </div>
        {addError ? (
          <div className="banner error" role="alert">
            {addError}
          </div>
        ) : null}
        {creato ? (
          <div className="banner success" role="status">
            “{creato}” può entrare da subito. Comunicagli username e password: la password non si potrà più rivedere, ma
            solo cambiare.
          </div>
        ) : null}
        <div className="card-actions">
          <button className="btn primary" type="submit" disabled={saving}>
            {saving ? "Salvataggio…" : "Autorizza"}
          </button>
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              setPassword(passwordCasuale());
              setShowPassword(true);
            }}
          >
            Suggerisci una password
          </button>
        </div>
      </form>

      {passwordTarget ? (
        <div className="confirm-backdrop" role="presentation" onMouseDown={closeReset}>
          <div
            ref={passwordDialogRef}
            className="confirm-dialog password-change-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="password-change-title"
            aria-describedby="password-change-description"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id="password-change-title">Nuova password per “{passwordTarget}”</h2>
            <p id="password-change-description">
              Almeno {MIN_PASSWORD} caratteri. Quella di adesso smetterà di funzionare.
            </p>
            <form onSubmit={handleReset}>
              <div className="field password-change-field">
                <label htmlFor="new-password">Nuova password</label>
                <div className="password-change-input">
                  <input
                    id="new-password"
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                    maxLength={200}
                    autoComplete="new-password"
                    autoFocus
                    required
                  />
                  <button
                    className="btn ghost password-toggle"
                    type="button"
                    onClick={() => setShowNewPassword((visible) => !visible)}
                    aria-label={showNewPassword ? "Nascondi password" : "Mostra password"}
                  >
                    {showNewPassword ? "Nascondi" : "Mostra"}
                  </button>
                </div>
              </div>
              <div className="field password-change-field">
                <label htmlFor="confirmation-password">Conferma password</label>
                <input
                  id="confirmation-password"
                  type={showNewPassword ? "text" : "password"}
                  value={confirmationPassword}
                  onChange={(event) => setConfirmationPassword(event.target.value)}
                  maxLength={200}
                  autoComplete="new-password"
                  required
                />
              </div>
              {resetError ? (
                <div className="banner error password-change-error" role="alert">
                  {resetError}
                </div>
              ) : null}
              <div className="confirm-dialog-actions">
                <button type="button" className="btn" onClick={closeReset} disabled={saving}>
                  Annulla
                </button>
                <button type="submit" className="btn primary" disabled={saving}>
                  {saving ? "Salvataggio…" : "Salva password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </section>
  );
}
