import "@/app/styles/fascicoli.css";
import { listFascicoli } from "@/lib/fascicoli";
import { listClients } from "@/lib/clients";
import { todayIso } from "@/lib/dates";
import { toClienteRiga, toFascicoloRiga } from "@/lib/fascicoli-elenco";
import { FascicoliDashboardClient } from "@/components/FascicoliDashboardClient";

export const dynamic = "force-dynamic";

export default async function FascicoliPage() {
  const [fascicoli, clients] = await Promise.all([
    listFascicoli().catch(() => null),
    listClients().catch(() => null),
  ]);
  return (
    <FascicoliDashboardClient
      fascicoli={(fascicoli ?? []).map(toFascicoloRiga)}
      clients={(clients ?? []).map(toClienteRiga)}
      erroreFascicoli={fascicoli === null}
      erroreClienti={clients === null}
      oggi={todayIso()}
    />
  );
}
