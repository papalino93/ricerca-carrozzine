import { ClientsClient } from "@/components/ClientsClient";
import { caricaElencoClienti } from "@/lib/clients-page";

export const dynamic = "force-dynamic";

// Stessa anagrafica del banco (/clienti), con in più gli strumenti di
// manutenzione: import CSV e ricerca dei doppioni.
export default async function ClientiPage() {
  const { clients, noleggi } = await caricaElencoClienti();
  return <ClientsClient clients={clients} noleggi={noleggi} />;
}
