import "server-only";
import { listClients, type ClientRecord } from "./clients";
import { listDevices } from "./devices";

/** Dati per l'elenco clienti (banco e amministrazione). Se l'anagrafica non
 * si riesce a leggere l'errore passa a error.tsx, che offre "Riprova": un
 * elenco vuoto farebbe credere di aver perso tutti i clienti. I noleggi in
 * corso invece sono contorno, senza si lavora lo stesso. */
export async function caricaElencoClienti(): Promise<{
  clients: ClientRecord[];
  noleggi: { codice: string; cliente: string }[];
}> {
  const [clients, devices] = await Promise.all([listClients(), listDevices().catch(() => [])]);
  return {
    clients,
    noleggi: devices.flatMap((d) =>
      d.stato === "noleggiato" && d.cliente ? [{ codice: d.codice, cliente: d.cliente }] : []
    ),
  };
}
