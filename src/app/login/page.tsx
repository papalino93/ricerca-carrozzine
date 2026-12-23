import type { Metadata } from "next";
import Image from "next/image";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { safeNext } from "@/lib/safe-next";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import "@/app/styles/accesso.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accedi · Medical Center" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; motivo?: string | string[] }>;
}) {
  const [{ next, motivo }, cookieStore] = await Promise.all([searchParams, cookies()]);
  const nextPath = safeNext(next);
  if (readSessionToken(cookieStore.get(SESSION_COOKIE)?.value)) redirect(nextPath);

  // Testi fissi scelti qui: quello che arriva dall'indirizzo non finisce mai
  // sullo schermo, altrimenti un link potrebbe far dire alla pagina qualsiasi cosa.
  const notice =
    motivo === "revocata"
      ? "La sessione è stata chiusa perché la password è cambiata o l'accesso è stato modificato. Accedi di nuovo."
      : nextPath !== "/"
        ? "Accedi per continuare: tornerai alla pagina che stavi aprendo."
        : undefined;

  return (
    <main className="login-page">
      <div className="login-shell">
        <section className="login-welcome" aria-label="Benvenuto in Medical Center">
          <p className="login-welcome-kicker">Medical Center · Scandicci</p>
          <h2>Ogni giornata di lavoro, in un unico posto.</h2>
          <p>
            Noleggi, clienti, commesse e scadenze: il gestionale pensato per il banco,
            con le informazioni importanti sempre a portata di mano.
          </p>
          <ul className="login-welcome-points">
            <li>Magazzino e noleggi aggiornati</li>
            <li>Scadenze evidenziate in tempo</li>
            <li>Accesso protetto per ogni operatore</li>
          </ul>
        </section>

        <section className="login-card" aria-labelledby="login-title">
          <div className="login-brand">
            <Image src="/medical-center-brand.png" alt="Medical Center" width={318} height={111} priority />
          </div>
          <LoginForm nextPath={nextPath} notice={notice} />
        </section>
      </div>
    </main>
  );
}
