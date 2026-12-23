import { cookies } from "next/headers";
import { SettingsClient } from "@/components/SettingsClient";
import { leggiCatalogo } from "@/lib/catalogo";
import { listOperatori } from "@/lib/operatori";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { getSnapshotStatus } from "@/lib/snapshot";
import { listTwoFactorUsernames } from "@/lib/twofactor";
import { accountPrincipale, listUsers } from "@/lib/users";

export const dynamic = "force-dynamic";

/** null = non letto. Va tenuto distinto da un elenco vuoto: mostrare
 * "nessun utente" quando in realtà Google non ha risposto fa credere che i
 * dati siano spariti, e invita a reinserirli. */
function oNull<T>(lettura: Promise<T>): Promise<T | null> {
  return lettura.catch((err) => {
    console.error("Impostazioni, lettura non riuscita:", (err as Error).message);
    return null;
  });
}

export default async function ImpostazioniPage({
  searchParams,
}: {
  searchParams: Promise<{ scheda?: string | string[] }>;
}) {
  const [cookieStore, { scheda }] = await Promise.all([cookies(), searchParams]);
  const currentUsername = readSessionToken(cookieStore.get(SESSION_COOKIE)?.value)?.username ?? "";

  // Le sezioni della pagina non dipendono una dall'altra: una sola attesa
  // parallela evita più round-trip consecutivi verso Google Sheets.
  const [settings, users, catalogo, backupStatus, twoFactorUsernames, operatori] = await Promise.all([
    oNull(getSettings()),
    oNull(listUsers()),
    oNull(leggiCatalogo()),
    oNull(getSnapshotStatus()),
    oNull(listTwoFactorUsernames()),
    oNull(listOperatori()),
  ]);

  return (
    <SettingsClient
      schedaIniziale={typeof scheda === "string" ? scheda : null}
      initialSettings={settings}
      initialUsers={users}
      initialCatalogo={catalogo}
      initialBackupStatus={backupStatus}
      backupAutomaticoAttivo={Boolean(process.env.CRON_SECRET)}
      currentUsername={currentUsername}
      mainUsername={accountPrincipale()}
      twoFactorUsernames={twoFactorUsernames}
      initialOperatori={operatori}
    />
  );
}
