"use client";

import { useEffect, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { PasswordInput } from "./PasswordInput";
import "@/app/styles/accesso.css";

interface TwoFactorSettingsProps {
  initialEnabled: boolean;
}

type Action = "reconfigure" | "new-codes" | "disable";
type Stage = "status" | "password" | "setup" | "backup-codes";

// Ogni azione che tocca un 2FA già attivo passa dalla stessa richiesta di
// password: cambiano solo le parole e la rotta chiamata.
const ACTIONS: Record<Action, { title: string; description: string; confirm: string; busy: string; url: string }> = {
  reconfigure: {
    title: "Cambia telefono",
    description:
      "Riceverai un nuovo QR code. Dopo la conferma, i codici dell'app attuale e i vecchi codici di recupero smettono di funzionare, e i dispositivi ricordati chiederanno di nuovo il codice. Se usi più telefoni, inquadra il nuovo QR con tutti.",
    confirm: "Continua",
    busy: "Verifica…",
    url: "/api/auth/2fa/setup",
  },
  "new-codes": {
    title: "Nuovi codici di recupero",
    description: "Riceverai 8 codici nuovi. Quelli vecchi smettono subito di funzionare; l'app sul telefono non cambia.",
    confirm: "Crea nuovi codici",
    busy: "Creazione…",
    url: "/api/auth/2fa/backup-codes",
  },
  disable: {
    title: "Disattiva la verifica in due passaggi",
    description: "Per entrare basterà la password: chi la conosce o la indovina potrà accedere al tuo account.",
    confirm: "Disattiva",
    busy: "Disattivazione…",
    url: "/api/auth/2fa/disable",
  },
};

export function TwoFactorSettings({ initialEnabled }: TwoFactorSettingsProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [stage, setStage] = useState<Stage>("status");
  const [action, setAction] = useState<Action>("reconfigure");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [setup, setSetup] = useState({ secret: "", qrDataUrl: "", otpauthUrl: "" });
  const [confirmCode, setConfirmCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState<"secret" | "codes" | null>(null);

  // I codici si vedono una volta sola: chiudere la scheda per sbaglio prima
  // di averli salvati vorrebbe dire perderli.
  useEffect(() => {
    if (stage !== "backup-codes") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [stage]);

  async function copy(what: "secret" | "codes", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setError("Copia non riuscita: seleziona il testo e copialo a mano.");
    }
  }

  function downloadCodes() {
    const text = [
      "Medical Center - codici di recupero",
      `Creati il ${new Date().toLocaleDateString("it-IT")}`,
      "Ogni codice funziona una sola volta. Conservali lontano dal telefono.",
      "",
      ...backupCodes,
      "",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "codici-recupero-medical-center.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  function goTo(next: Stage) {
    setStage(next);
    setError(null);
    setNotice(null);
    setCopied(null);
  }

  function backToStatus(message: string | null = null) {
    goTo("status");
    setNotice(message);
    // Secret e codici non devono restare in memoria più del necessario.
    setSetup({ secret: "", qrDataUrl: "", otpauthUrl: "" });
    setBackupCodes([]);
    setConfirmCode("");
  }

  /** Esegue la chiamata e restituisce la risposta, o null mostrando l'errore. */
  async function call(url: string, payload: object) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson(res);
      if (res.ok) return body;
      // 2FA attivato nel frattempo da un altro dispositivo: ora serve la password.
      if (body.passwordRequired && stage === "status") {
        setEnabled(true);
        setAction("reconfigure");
        setStage("password");
        return null;
      }
      if (body.expired) setStage("status");
      setError(body.error || "Operazione non riuscita");
      return null;
    } catch (err) {
      setError(networkErrorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  function showBackupCodes(codes: string[]) {
    goTo("backup-codes");
    setBackupCodes(codes);
  }

  async function startSetup(password?: string) {
    const body = await call(ACTIONS.reconfigure.url, { password });
    if (!body) return;
    goTo("setup");
    setSetup({ secret: body.secret, qrDataUrl: body.qrDataUrl, otpauthUrl: body.otpauthUrl });
    setConfirmCode("");
  }

  async function handlePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("password") as HTMLInputElement;
    if (action === "reconfigure") {
      await startSetup(input.value);
    } else {
      const body = await call(ACTIONS[action].url, { password: input.value });
      if (body && action === "new-codes") showBackupCodes(body.backupCodes);
      if (body && action === "disable") {
        setEnabled(false);
        backToStatus("Verifica in due passaggi disattivata.");
      }
    }
    // Ancora presente solo se la password è stata rifiutata.
    if (input.isConnected) {
      input.focus();
      input.select();
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    const body = await call("/api/auth/2fa/confirm", { code: confirmCode });
    if (!body) return;
    setEnabled(true);
    showBackupCodes(body.backupCodes);
  }

  const errorBanner = error ? (
    <div className="banner error" role="alert">
      {error}
    </div>
  ) : null;

  return (
    <div className="panel accesso-2fa">
      <div className="accesso-2fa-title">
        <h2>Verifica in due passaggi (2FA)</h2>
        <span className={`pill ${enabled ? "disponibile" : "archiviato"}`}>{enabled ? "Attiva" : "Non attiva"}</span>
      </div>

      {stage !== "setup" ? errorBanner : null}
      {notice ? (
        <div className="banner success" role="status">
          {notice}
        </div>
      ) : null}

      {stage === "status" ? (
        enabled ? (
          <>
            <p className="hint accesso-2fa-text">
              Per entrare con il tuo account servono la password e il codice dell&apos;app sul telefono.
            </p>
            <div className="card-actions">
              {(["reconfigure", "new-codes", "disable"] as const).map((a) => (
                <button
                  key={a}
                  className={`btn ${a === "disable" ? "danger" : ""}`}
                  type="button"
                  onClick={() => {
                    goTo("password");
                    setAction(a);
                  }}
                >
                  {a === "disable" ? "Disattiva" : ACTIONS[a].title}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="hint accesso-2fa-text">
              Oltre alla password, all&apos;accesso viene chiesto un codice che compare sul tuo telefono: chi scopre la
              password non riesce comunque a entrare. Serve un&apos;app gratuita come Google Authenticator o Authy.
            </p>
            <div className="card-actions">
              <button className="btn primary" type="button" onClick={() => startSetup()} disabled={busy}>
                {busy ? "Avvio…" : "Attiva"}
              </button>
            </div>
          </>
        )
      ) : null}

      {stage === "password" ? (
        <form key={action} onSubmit={handlePassword} className="accesso-2fa-form">
          <h3>{ACTIONS[action].title}</h3>
          <p className="hint accesso-2fa-text">{ACTIONS[action].description}</p>
          <div className="field">
            <label htmlFor="2fa-password">La tua password</label>
            <PasswordInput id="2fa-password" name="password" autoComplete="current-password" required autoFocus />
          </div>
          <div className="card-actions">
            <button className="btn" type="button" onClick={() => backToStatus()} disabled={busy}>
              Annulla
            </button>
            <button className={`btn ${action === "disable" ? "danger" : "primary"}`} type="submit" disabled={busy}>
              {busy ? ACTIONS[action].busy : ACTIONS[action].confirm}
            </button>
          </div>
        </form>
      ) : null}

      {stage === "setup" ? (
        <ol className="accesso-2fa-steps">
          <li>
            <h3>Aggiungi Medical Center all&apos;app</h3>
            <p className="hint accesso-2fa-text">
              Apri l&apos;app authenticator, scegli di aggiungere un account e inquadra questo codice.
            </p>
            <div className="accesso-2fa-qr">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qrDataUrl} alt="QR code per l'attivazione" width={200} height={200} />
              <div>
                <a className="btn accesso-2fa-open-app" href={setup.otpauthUrl}>
                  Apri nell&apos;app su questo telefono
                </a>
                <p className="hint">Non riesci a inquadrarlo? Scrivi questa chiave nell&apos;app:</p>
                <code className="accesso-2fa-secret">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
                <button className="btn" type="button" onClick={() => copy("secret", setup.secret)}>
                  {copied === "secret" ? "Chiave copiata" : "Copia chiave"}
                </button>
              </div>
            </div>
          </li>
          <li>
            <h3>Conferma con il codice</h3>
            <form onSubmit={handleConfirm} className="accesso-2fa-form">
              <div className="field">
                <label htmlFor="2fa-confirm-code">Le 6 cifre mostrate ora dall&apos;app</label>
                <input
                  id="2fa-confirm-code"
                  className="login-2fa-input accesso-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  value={confirmCode}
                  onChange={(e) => setConfirmCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              </div>
              {/* Qui e non in cima: sul telefono il QR code la spingeva fuori vista. */}
              {errorBanner}
              <div className="card-actions">
                <button className="btn" type="button" onClick={() => backToStatus()} disabled={busy}>
                  Annulla
                </button>
                <button className="btn primary" type="submit" disabled={busy || confirmCode.length !== 6}>
                  {busy ? "Verifica…" : "Conferma e attiva"}
                </button>
              </div>
            </form>
          </li>
        </ol>
      ) : null}

      {stage === "backup-codes" ? (
        <div>
          <h3>Salva i codici di recupero</h3>
          <p className="hint accesso-2fa-text">
            Servono per entrare se perdi il telefono. Ognuno funziona una sola volta e{" "}
            <strong>non li vedrai più</strong>: stampali o salvali lontano dal telefono.
          </p>
          <ul className="two-factor-backup-codes accesso-2fa-codes" aria-label="Codici di recupero">
            {backupCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="card-actions">
            <button className="btn" type="button" onClick={() => copy("codes", backupCodes.join("\n"))}>
              {copied === "codes" ? "Codici copiati" : "Copia"}
            </button>
            <button className="btn" type="button" onClick={downloadCodes}>
              Scarica
            </button>
            <button
              className="btn primary"
              type="button"
              onClick={() => backToStatus("Fatto: la verifica in due passaggi è attiva.")}
            >
              Ho salvato i codici
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
