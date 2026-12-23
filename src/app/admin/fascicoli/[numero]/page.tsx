import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFascicolo } from "@/lib/fascicoli";
import { listFascicoloPdfLog } from "@/lib/fascicoli-pdf-log";
import { listClients, normalizeName, EMPTY_CLIENT_TEMPLATE } from "@/lib/clients";
import { listCommesse } from "@/lib/commesse";
import { listOperatori } from "@/lib/operatori";
import { FascicoloEditorClient } from "@/components/FascicoloEditorClient";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ numero: string }> };

// Con più fascicolazioni aperte, le schede del browser si distinguono.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${(await params).numero} · Medical Center` };
}

export default async function FascicoloPage({ params }: Props) {
  const { numero } = await params;

  let fascicolo;
  try {
    fascicolo = await getFascicolo(numero);
  } catch (err) {
    return (
      <div className="wrap">
        <div className="banner error">Impossibile leggere la fascicolazione da Google Sheets: {(err as Error).message}</div>
      </div>
    );
  }
  if (!fascicolo) notFound();

  const [clients, commesse, operatori, stampe] = await Promise.all([
    // null (non un elenco vuoto) se la lettura fallisce: "non riesco a
    // leggere l'anagrafica" e "il cliente non c'è" sono due cose diverse.
    listClients().catch(() => null),
    listCommesse().catch(() => []),
    listOperatori().catch(() => []),
    listFascicoloPdfLog(numero).catch(() => []),
  ]);
  const trovato = clients?.find((c) => normalizeName(c.nome) === normalizeName(fascicolo.clienteNome));

  return (
    // key: forza il rimontaggio passando da un fascicolo all'altro, così
    // lo stato interno (useState(initialFascicolo)) non resta agganciato
    // al fascicolo precedente se la navigazione avviene lato client.
    <FascicoloEditorClient
      key={fascicolo.numero}
      initialFascicolo={fascicolo}
      initialCliente={trovato ?? EMPTY_CLIENT_TEMPLATE(fascicolo.clienteNome, fascicolo.clienteCF)}
      statoCliente={trovato ? "trovato" : clients ? "assente" : "non_letto"}
      commesse={commesse.map((c) => ({ numero: c.numero, cliente: c.cliente }))}
      operatori={operatori}
      stampe={stampe}
    />
  );
}
