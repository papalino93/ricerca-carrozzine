import { listDevices } from "@/lib/devices";
import { listCategories } from "@/lib/categories";
import { listTariffe } from "@/lib/tariffe";
import { listClients } from "@/lib/clients";
import { AdminDevicesClient } from "@/components/AdminDevicesClient";
import { leggiFiltri } from "@/lib/device-filters";
import "@/app/styles/magazzino.css";

export const dynamic = "force-dynamic";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Sono letture indipendenti dello stesso caricamento: avviarle insieme
  // evita che l'apertura del magazzino sommi i tempi di più richieste a
  // Google Sheets, soprattutto quando l'istanza server è appena partita.
  const [params, devicesResult, categories, tariffe, clients] = await Promise.all([
    searchParams,
    listDevices().then(
      (devices) => ({ devices, error: null as string | null }),
      (err: unknown) => ({
        devices: [] as Awaited<ReturnType<typeof listDevices>>,
        error: err instanceof Error ? err.message : "Errore imprevisto",
      })
    ),
    listCategories().catch(() => []),
    listTariffe().catch(() => []),
    listClients().catch(() => []),
  ]);

  if (devicesResult.error) {
    return (
      <div className="wrap wide">
        <header className="page-header">
          <h1>Magazzino</h1>
        </header>
        <div className="banner error" role="alert">
          <b>Il magazzino non si è caricato.</b> I dati sono al sicuro nel foglio Google, ma in questo momento non
          rispondono: {devicesResult.error}
        </div>
        {/* Un <a> e non un <Link>: serve proprio una nuova richiesta al server. */}
        <a className="btn primary mag-riprova" href="/admin">
          Riprova
        </a>
      </div>
    );
  }

  const clienti = clients.map((c) => ({ nome: c.nome, telefono: c.telefono || c.cellulare || null }));
  const codice = typeof params.codice === "string" ? params.codice : null;

  return (
    <AdminDevicesClient
      initialDevices={devicesResult.devices}
      initialFiltri={leggiFiltri(params)}
      initialCodice={codice}
      categories={categories}
      tariffe={tariffe}
      clienti={clienti}
    />
  );
}
