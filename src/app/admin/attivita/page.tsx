import { listAttivita } from "@/lib/attivita";
import { AttivitaClient } from "@/components/AttivitaClient";

export const dynamic = "force-dynamic";

// Chi ha fatto cosa: ogni salvataggio, modifica o cancellazione con
// l'account che l'ha eseguita (vedi attivita.ts). Sola lettura.
export default async function AttivitaPage() {
  // A differenza delle altre pagine un errore non diventa "elenco vuoto":
  // qui un registro vuoto verrebbe letto come "nessuno ha toccato niente".
  const attivita = await listAttivita().catch(() => null);
  return <AttivitaClient attivita={attivita ?? []} errore={attivita === null} />;
}
