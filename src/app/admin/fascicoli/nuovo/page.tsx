import "@/app/styles/fascicoli.css";
import { listClients } from "@/lib/clients";
import { listFascicoli } from "@/lib/fascicoli";
import { listCommesse } from "@/lib/commesse";
import { listOperatori } from "@/lib/operatori";
import { toClienteRiga, toFascicoloRiga } from "@/lib/fascicoli-elenco";
import { FascicoloNuovoClient } from "@/components/FascicoloNuovoClient";

export const dynamic = "force-dynamic";

export default async function NuovoFascicoloPage({
  searchParams,
}: {
  searchParams: Promise<{ cliente?: string | string[] }>;
}) {
  const [{ cliente }, clients, fascicoli, commesse, operatori] = await Promise.all([
    searchParams,
    listClients().catch(() => null),
    listFascicoli().catch(() => []),
    listCommesse().catch(() => []),
    listOperatori().catch(() => []),
  ]);

  return (
    <FascicoloNuovoClient
      clients={(clients ?? []).map(toClienteRiga)}
      erroreClienti={clients === null}
      fascicoli={fascicoli.map(toFascicoloRiga)}
      commesse={commesse.map((c) => ({
        numero: c.numero,
        cliente: c.cliente,
        data: c.dataOrdine || c.creata,
        ritirata: c.stato === "ritirata",
      }))}
      operatori={operatori}
      initialClienteNome={Array.isArray(cliente) ? cliente[0] : cliente}
    />
  );
}
