import Link from "next/link";
import { listClients } from "@/lib/clients";
import { findClientIndex, normalizeName, samePerson } from "@/lib/client-names";
import { listHistory } from "@/lib/history";
import { listDevices } from "@/lib/devices";
import { listFascicoliCliente } from "@/lib/fascicoli";
import { listCommesse } from "@/lib/commesse";
import { getSettingsSafe } from "@/lib/settings";
import { FrontBar } from "@/components/FrontBar";
import { ClientDetailClient } from "@/components/ClientDetailClient";

export const dynamic = "force-dynamic";

function decodifica(nome: string): string {
  try {
    return decodeURIComponent(nome);
  } catch {
    return nome;
  }
}

/** Una delle letture di contorno non è riuscita: la scheda si apre lo stesso,
 * ma si dice cosa manca invece di mostrare "nessuna commessa". */
async function oVuoto<T>(area: string, lettura: Promise<T[]>, mancanti: string[]): Promise<T[]> {
  try {
    return await lettura;
  } catch {
    mancanti.push(area);
    return [];
  }
}

// Hub di un singolo cliente: prima i suoi dati erano sparsi (anagrafica solo
// nella riga espansa di /clienti, fascicoli plantari solo nell'archivio
// fascicoli filtrato a mano, storico noleggi anche lì) — con l'anagrafica
// cresciuta (CF, nascita, indirizzo) per servire anche i Fascicoli Plantari,
// una riga di tabella non bastava più. Raggiungibile sia dal banco
// (/clienti) sia dall'amministrazione (/admin/clienti): un solo livello di
// accesso in tutta l'app (vedi proxy.ts), stessa pagina per entrambi.
export default async function ClienteDetailPage({ params }: { params: Promise<{ nome: string }> }) {
  const nome = decodifica((await params).nome);

  const nonLetti: string[] = [];
  const [clients, history, devices, fascicoli, commesse, settings] = await Promise.all([
    // Senza .catch: se l'anagrafica non si legge l'errore va a error.tsx, che
    // offre "Riprova". Dire "non è in anagrafica" sarebbe falso.
    listClients(),
    oVuoto("storico", listHistory(), nonLetti),
    oVuoto("noleggi in corso", listDevices(), nonLetti),
    oVuoto("fascicolazioni", listFascicoliCliente(nome), nonLetti),
    oVuoto("commesse", listCommesse(), nonLetti),
    getSettingsSafe(),
  ]);

  const client = clients[findClientIndex(clients, nome)];
  if (!client) {
    return (
      <>
        <FrontBar />
        <div className="wrap">
          <div className="panel empty">
            <b>«{nome}» non è in anagrafica</b>
            Forse la scheda è stata rinominata, unita a un&apos;altra o eliminata.
            <div className="card-actions" style={{ justifyContent: "center", marginTop: 16 }}>
              <Link className="btn primary" href={`/clienti?q=${encodeURIComponent(nome)}`}>
                Cerca un nome simile
              </Link>
              <Link className="btn" href="/clienti">
                Tutti i clienti
              </Link>
            </div>
          </div>
        </div>
      </>
    );
  }

  const suo = (altro: string | null) => normalizeName(altro ?? "") === normalizeName(client.nome);

  // Alla scheda (che gira nel browser) arriva solo ciò che mostra: niente
  // foto degli ausili né contenuto clinico delle fascicolazioni.
  return (
    <>
      <FrontBar />
      <ClientDetailClient
        // Forza il rimontaggio quando si passa da un cliente all'altro:
        // senza, una navigazione lato client fra due URL di questa stessa
        // pagina riuserebbe l'istanza esistente, con lo stato interno
        // (useState(initialClient)) ancora legato al cliente precedente.
        key={client.nome}
        initialClient={client}
        history={history
          .filter((e) => suo(e.cliente))
          .map(({ data, codice, evento, contratto, categoria, marca, modello }) => ({
            data,
            codice,
            evento,
            contratto,
            ausilio: [categoria, marca, modello].filter(Boolean).join(" "),
          }))}
        noleggi={devices
          .filter((d) => d.stato === "noleggiato" && suo(d.cliente))
          .map((d) => ({
            codice: d.codice,
            ausilio: [d.categoria, d.marca, d.modello].filter(Boolean).join(" "),
            dal: d.dal,
            contratto: d.contratto,
          }))}
        fascicoli={fascicoli.map(({ numero, stato, tipoDispositivo, dataCreazione }) => ({
          numero,
          stato,
          tipoDispositivo,
          dataCreazione,
        }))}
        commesse={commesse
          .filter((c) => suo(c.cliente))
          .map(({ numero, stato, vendita, riparazione, dataOrdine, richiesteParticolari }) => ({
            numero,
            stato,
            vendita,
            riparazione,
            dataOrdine,
            richiesteParticolari,
          }))}
        doppioni={clients
          .filter((c) => c !== client && samePerson(c, client))
          .map((c) => ({ nome: c.nome, telefono: c.telefono || c.cellulare, fidelity: c.fidelity }))}
        premio={
          settings.sogliaPremioPunti > 0
            ? { punti: settings.sogliaPremioPunti, euro: settings.sogliaPremioEuro }
            : null
        }
        nonLetti={nonLetti}
      />
    </>
  );
}
