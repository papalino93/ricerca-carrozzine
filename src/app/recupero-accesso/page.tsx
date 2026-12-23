import { RecoveryRequestForm } from "@/components/RecoveryRequestForm";
import { recoveryConfigured } from "@/lib/recovery";

// La configurazione dell'email si legge a ogni richiesta, non in fase di build.
export const dynamic = "force-dynamic";

export default function RecoveryPage() {
  const configured = recoveryConfigured();
  return (
    <>
      <div className="login-heading">
        <p className="eyebrow">Recupero accesso</p>
        <h1 id="recovery-title">Username o password dimenticati?</h1>
        {configured ? (
          <p className="sub">
            Mandiamo un&apos;email agli indirizzi di recupero del negozio, con gli username e un collegamento per
            scegliere una nuova password.
          </p>
        ) : null}
      </div>
      {configured ? (
        <RecoveryRequestForm />
      ) : (
        <div className="banner accesso-notice">Il recupero via email non è ancora configurato.</div>
      )}
      <p className="hint accesso-note">
        {configured ? "Più veloce: un" : "Un"} collega che è già dentro può reimpostarti la password da Impostazioni,
        scheda Utenti.
      </p>
      <a className="login-recovery-link" href="/login">
        Torna all&apos;accesso
      </a>
    </>
  );
}
