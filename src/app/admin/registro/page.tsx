import { listHistory } from "@/lib/history";
import { listDevices } from "@/lib/devices";
import { listDocumentLog } from "@/lib/documentLog";
import { buildRegistro } from "@/lib/registro";
import { todayIso } from "@/lib/dates";
import { RegistroClient } from "@/components/RegistroClient";
import "@/app/styles/registro.css";

export const dynamic = "force-dynamic";

// Elenco di tutti i noleggi (uno per numero progressivo), letto dallo stesso
// Storico già usato dalla scheda dispositivo e mostrato come registro unico,
// invece che sparso su decine di schede diverse.
//
// Se non si legge lo Storico non c'è niente da mostrare: l'errore arriva ad
// admin/error.tsx, che offre "Riprova". Prima diventava un elenco vuoto, e
// "Nessun noleggio ancora registrato" con Google fuori servizio fa pensare
// di aver perso i dati. Magazzino e verbali invece arricchiscono soltanto:
// se mancano si mostra comunque il registro, dicendolo.
export default async function RegistroPage() {
  const [history, devices, documentLog] = await Promise.all([
    listHistory(),
    listDevices().catch(() => null),
    listDocumentLog().catch(() => null),
  ]);

  const oggi = todayIso();
  return (
    <RegistroClient
      noleggi={buildRegistro(history, devices ?? [], documentLog ?? [], oggi)}
      oggi={oggi}
      datiParziali={devices === null || documentLog === null}
    />
  );
}
