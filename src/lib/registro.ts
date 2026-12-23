import type { HistoryEvent } from "./history";
import type { Device } from "./device-types";
import type { DocumentLogEntry } from "./documentLog";
import { daysBetweenIso } from "./dates";

/** "sconosciuto": rientro mai registrato e ausilio non più in magazzino (es.
 * eliminato), quindi non c'è modo di sapere com'è finito. Lo si dichiara,
 * invece di tirare a indovinare. */
export type StatoNoleggio = "in_corso" | "rientrato" | "sconosciuto";

/** Una riga del Registro noleggi: il noleggio con il suo rientro e i suoi
 * verbali già affiancati, invece di tre elenchi da incrociare a mano. */
export interface NoleggioRegistro {
  id: string;
  contratto: string | null;
  data: string;
  codice: string;
  categoria: string | null;
  marca: string | null;
  modello: string | null;
  cliente: string | null;
  telefono: string | null;
  stato: StatoNoleggio;
  /** Data del rientro, se è stato registrato nello storico. */
  rientratoIl: string | null;
  /** Durata: fino al rientro, o fino a oggi se è ancora in corso. */
  giorni: number | null;
  /** L'ausilio esiste ancora in magazzino (non eliminato né archiviato). */
  inMagazzino: boolean;
  verbaleConsegna: string | null;
  verbaleRestituzione: string | null;
}

type DatiDispositivo = Pick<Device, "codice" | "categoria" | "marca" | "modello" | "stato" | "archiviato">;

/** Collega i verbali firmati al noleggio a cui appartengono.
 *
 * Chiave codice+numero noleggio: è la coppia che identifica un noleggio
 * specifico (il numero da solo già basterebbe, essendo progressivo e unico,
 * ma il codice in più costa nulla ed evita ambiguità sui pochi noleggi più
 * vecchi con numeri di contratto manuali non garantiti unici).
 *
 * I verbali SENZA numero di noleggio vengono ignorati di proposito: senza
 * quel numero la chiave sarebbe solo il codice del dispositivo, e due
 * noleggi diversi dello stesso ausilio finirebbero sulla stessa chiave — col
 * rischio di mostrare a un cliente il verbale firmato di un altro. Meglio
 * nessun collegamento che un collegamento sbagliato.
 *
 * In caso di più firme dello stesso tipo (un verbale rifatto) vince la più
 * recente: listDocumentLog restituisce dal più nuovo al più vecchio, quindi
 * si tiene la prima incontrata e si ignorano le successive. */
function indicizzaVerbali(documentLog: DocumentLogEntry[]) {
  const map = new Map<string, { consegna?: string; restituzione?: string }>();
  for (const d of documentLog) {
    // Diventa un link cliccabile: si accettano solo indirizzi web veri.
    if (!d.driveUrl || !/^https:\/\//i.test(d.driveUrl) || !d.numeroContratto) continue;
    const key = `${d.codice}::${d.numeroContratto}`;
    const entry = map.get(key) ?? {};
    entry[d.tipo] ??= d.driveUrl;
    map.set(key, entry);
  }
  return map;
}

/**
 * Costruisce il registro dallo Storico (più recenti prima, come lo
 * restituisce listHistory), dal magazzino e dai verbali firmati.
 *
 * Gira sul server: al browser arrivano solo i campi mostrati, non l'intero
 * magazzino con foto, prezzi e note.
 */
export function buildRegistro(
  history: HistoryEvent[],
  devices: DatiDispositivo[],
  documentLog: DocumentLogEntry[],
  oggi: string
): NoleggioRegistro[] {
  const deviceByCodice = new Map(devices.map((d) => [d.codice, d]));
  const verbali = indicizzaVerbali(documentLog);

  const registro: NoleggioRegistro[] = [];
  const aperti = new Map<string, NoleggioRegistro[]>();
  const ultimoPerCodice = new Map<string, NoleggioRegistro>();

  // Dal più vecchio al più nuovo: un rientro chiude un noleggio aperto prima.
  for (let i = history.length - 1; i >= 0; i--) {
    const e = history[i];
    if (e.evento === "noleggio") {
      const d = deviceByCodice.get(e.codice);
      const firme = e.contratto ? verbali.get(`${e.codice}::${e.contratto}`) : undefined;
      const noleggio: NoleggioRegistro = {
        // La posizione dall'inizio dello storico non cambia quando si
        // aggiungono righe: resta un identificativo stabile fra due letture.
        id: String(history.length - 1 - i),
        contratto: e.contratto,
        data: e.data,
        codice: e.codice,
        // Le righe scritte prima che lo storico registrasse categoria/marca/
        // modello propri (vedi history.ts) ricadono sul dispositivo attuale.
        categoria: e.categoria ?? (d?.categoria || null),
        marca: e.marca ?? (d?.marca || null),
        modello: e.modello ?? (d?.modello || null),
        cliente: e.cliente,
        telefono: e.telefono,
        stato: "sconosciuto",
        rientratoIl: null,
        giorni: null,
        inMagazzino: Boolean(d && !d.archiviato),
        verbaleConsegna: firme?.consegna ?? null,
        verbaleRestituzione: firme?.restituzione ?? null,
      };
      registro.push(noleggio);
      ultimoPerCodice.set(e.codice, noleggio);
      aperti.set(e.codice, [...(aperti.get(e.codice) ?? []), noleggio]);
    } else if (e.evento === "restituzione") {
      const candidati = aperti.get(e.codice) ?? [];
      const chiuso = candidati.findLast((n) => n.contratto === e.contratto);
      if (!chiuso) continue;
      chiuso.stato = "rientrato";
      chiuso.rientratoIl = e.data;
      chiuso.giorni = daysBetweenIso(chiuso.data, e.data);
      aperti.set(e.codice, candidati.filter((n) => n !== chiuso));
    }
  }

  // Noleggi senza un rientro registrato: l'ultimo di un ausilio che risulta
  // ancora fuori è in corso; gli altri sono per forza finiti (l'ausilio è
  // stato noleggiato di nuovo, oppure è tornato in magazzino), anche se non
  // si sa quando.
  for (const [codice, noleggi] of aperti) {
    const d = deviceByCodice.get(codice);
    for (const n of noleggi) {
      const ultimo = ultimoPerCodice.get(codice) === n;
      if (ultimo && d?.stato === "noleggiato") {
        n.stato = "in_corso";
        n.giorni = daysBetweenIso(n.data, oggi);
      } else if (!ultimo || d) {
        n.stato = "rientrato";
      }
    }
  }

  for (const n of registro) if (n.giorni != null && n.giorni < 0) n.giorni = null;

  return registro.reverse();
}
