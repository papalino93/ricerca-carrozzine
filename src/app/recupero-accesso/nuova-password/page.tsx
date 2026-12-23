import { RecoveryPasswordForm } from "@/components/RecoveryPasswordForm";
import { checkRecoveryToken } from "@/lib/recovery";

export default async function NewPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const value = typeof token === "string" ? token : "";
  // Controllato subito, per non far scegliere una password a chi ha in mano
  // un collegamento già scaduto.
  const account = await checkRecoveryToken(value);

  if (account === "non-valido") {
    return (
      <>
        <div className="login-heading">
          <p className="eyebrow">Recupero accesso</p>
          <h1 id="recovery-title">Collegamento non più valido</h1>
          <p className="sub">
            I collegamenti valgono 15 minuti e funzionano una volta sola. Se la password è già stata cambiata, usa quella
            nuova.
          </p>
        </div>
        <a className="btn primary login-submit accesso-button-link" href="/recupero-accesso">
          Richiedi un nuovo collegamento
        </a>
        <a className="login-recovery-link" href="/login">
          Torna all&apos;accesso
        </a>
      </>
    );
  }

  if (account === "verifica-fallita") {
    return (
      <>
        <div className="login-heading">
          <p className="eyebrow">Recupero accesso</p>
          <h1 id="recovery-title">Riprova tra qualche secondo</h1>
          <p className="sub">Google Sheets non risponde e non riusciamo a controllare il collegamento.</p>
        </div>
        <a
          className="btn primary login-submit accesso-button-link"
          href={`/recupero-accesso/nuova-password?token=${encodeURIComponent(value)}`}
        >
          Riprova
        </a>
      </>
    );
  }

  return (
    <>
      <div className="login-heading">
        <p className="eyebrow">Recupero accesso</p>
        <h1 id="recovery-title">Scegli una nuova password</h1>
        <p className="sub">
          Per l&apos;account <strong>{account.username}</strong>.
        </p>
      </div>
      <RecoveryPasswordForm token={value} username={account.username} />
    </>
  );
}
