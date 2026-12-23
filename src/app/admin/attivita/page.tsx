import { listAttivita } from "@/lib/attivita";
import { AttivitaClient } from "@/components/AttivitaClient";

export const dynamic = "force-dynamic";
// Il registro si scrive senza svuotare la cache delle letture (vedi
// attivita.ts): qui si legge sempre da Google, o le ultime righe mancherebbero.
export const fetchCache = "force-no-store";

// Chi ha fatto cosa: ogni salvataggio, modifica o cancellazione con
// l'account che l'ha eseguita (vedi attivita.ts). Sola lettura.
export default async function AttivitaPage() {
  // A differenza delle altre pagine un errore non diventa "elenco vuoto":
  // qui un registro vuoto verrebbe letto come "nessuno ha toccato niente".
  const attivita = await listAttivita().catch(() => null);
  return <AttivitaClient attivita={attivita ?? []} errore={attivita === null} />;
}
