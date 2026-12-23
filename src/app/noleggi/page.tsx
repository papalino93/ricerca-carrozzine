import { listDevices } from "@/lib/devices";
import { listCategories } from "@/lib/categories";
import { listTariffe } from "@/lib/tariffe";
import { listClients } from "@/lib/clients";
import { SearchClient } from "@/components/SearchClient";
import { FrontBar } from "@/components/FrontBar";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; cliente?: string | string[] }>;
}) {
  // ?q=a&q=b arriva come elenco: senza questo la pagina andrebbe in errore.
  const { q: rawQ, cliente: rawCliente } = await searchParams;
  const q = Array.isArray(rawQ) ? rawQ[0] : rawQ;
  const cliente = Array.isArray(rawCliente) ? rawCliente[0] : rawCliente;
  // Le letture sono indipendenti fra loro: eseguirle in parallelo invece
  // che in serie evita di sommare più round-trip verso Google Sheets a
  // ogni apertura della pagina.
  const [devicesResult, categories, tariffe, clients] = await Promise.all([
    listDevices().then(
      (d) => ({ devices: d, error: null as string | null }),
      (err: Error) => ({
        devices: [] as Awaited<ReturnType<typeof listDevices>>,
        error: err.message,
      })
    ),
    listCategories().catch(() => []),
    listTariffe().catch(() => []),
    listClients().catch(() => []),
  ]);
  const clienti = clients.map((c) => ({ nome: c.nome, telefono: c.telefono || c.cellulare || null }));

  if (devicesResult.error) {
    // Anche qui la FrontBar: senza, da una pagina in errore non ci sarebbe
    // modo di tornare alla home se non con il tasto indietro del browser.
    return (
      <>
        <FrontBar />
        <div className="wrap">
          <div className="banner error" role="alert">
            Impossibile leggere il magazzino in questo momento: {devicesResult.error}
          </div>
          {/* Un form e non un Link: ricarica davvero la pagina dal server. */}
          <form action="/noleggi">
            {q ? <input type="hidden" name="q" value={q} /> : null}
            <button className="btn primary" type="submit">
              Riprova
            </button>
          </form>
        </div>
      </>
    );
  }

  // Un dispositivo venduto/rottamato non è più noleggiabile: non deve
  // comparire nella ricerca pubblica, solo in admin (dietro conferma).
  const devices = devicesResult.devices.filter((d) => !d.archiviato);

  return (
    <>
      <FrontBar />
      <SearchClient
        initialDevices={devices}
        categories={categories}
        tariffe={tariffe}
        initialQuery={q}
        initialCliente={cliente}
        clienti={clienti}
      />
    </>
  );
}
