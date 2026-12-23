import "server-only";
import { after, type NextRequest } from "next/server";
import { appendRow, deleteRows, readRange, readSheet } from "./sheets";
import { readSessionToken, SESSION_COOKIE } from "./session";

/**
 * Registro delle attività: chi ha fatto cosa, e quando (tab "Attivita").
 *
 * Diverso dagli altri registri: "Storico" racconta la vita di un ausilio,
 * "Documenti" e "FascicoliPdf" i documenti generati — nessuno dei tre dice
 * con quale account è stata fatta l'operazione.
 *
 * Regola sui contenuti: qui finiscono solo il tipo di operazione e il
 * riferimento (numero di commessa o fascicolo, codice ausilio, nome in
 * anagrafica). MAI il contenuto di un fascicolo, dati sanitari, contatti o
 * password: per quelli c'è la scheda, e una copia qui sarebbe un secondo
 * posto da proteggere e da cancellare.
 */
export interface Attivita {
  /** ISO con orario, in UTC: chi mostra il dato lo porta sull'ora italiana. */
  quando: string;
  chi: string;
  azione: string;
  oggetto: string;
  dettaglio: string;
}

const TAB = "Attivita";
const HEADER = ["Quando", "Chi", "Azione", "Oggetto", "Dettaglio"];

/** Quanto si conserva: abbastanza per ricostruire un fatto, non per sempre. */
const MESI_CONSERVATI = 12;
/** Tetto di sicurezza sulle righe: la tab viene letta per intero. */
const MAX_RIGHE = 5000;

/** L'editor dei fascicoli salva da solo mentre si scrive: senza questo,
 * un quarto d'ora di compilazione diventerebbe decine di righe identiche.
 * In memoria per istanza, quindi "best effort": al peggio una riga in più. */
const FINESTRA_RIPETIZIONI_MS = 15 * 60 * 1000;
const recenti = new Map<string, number>();

function giaRegistrata(chiave: string): boolean {
  const ora = Date.now();
  for (const [k, scade] of recenti) if (scade <= ora) recenti.delete(k);
  if (recenti.has(chiave)) return true;
  recenti.set(chiave, ora + FINESTRA_RIPETIZIONI_MS);
  return false;
}

/** Account che sta facendo la richiesta. Va chiamata solo DOPO
 * requireBasicAuth: qui si legge il nome, non si verificano credenziali. */
function chiRichiede(req: NextRequest): string {
  const sessione = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (sessione) return sessione.username;
  const header = req.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    const testo = Buffer.from(header.slice(6), "base64").toString("utf8");
    const sep = testo.indexOf(":");
    if (sep > 0) return testo.slice(0, sep);
  }
  return "sconosciuto";
}

interface NuovaAttivita {
  azione: string;
  oggetto?: string;
  dettaglio?: string;
  /** Solo dove la sessione non c'è ancora (accesso, recupero password). */
  chi?: string;
  /** Accorpa le ripetizioni ravvicinate della stessa operazione. */
  accorpa?: boolean;
}

/**
 * Registra un'operazione GIÀ riuscita. La scrittura parte dopo la risposta
 * (after): chi lavora non aspetta. Un errore qui non annulla l'operazione,
 * ma va nei log — senza dati, solo il messaggio.
 */
export function registraAttivita(req: NextRequest, a: NuovaAttivita): void {
  // Minuscolo: il login non distingue maiuscole, e "Anna" e "anna" sono la
  // stessa persona anche quando si filtra per nome.
  const chi = (a.chi ?? chiRichiede(req)).trim().toLowerCase();
  const oggetto = a.oggetto ?? "";
  const dettaglio = a.dettaglio ?? "";
  if (a.accorpa && giaRegistrata([chi, a.azione, oggetto, dettaglio].join("|"))) return;
  const riga = [new Date().toISOString(), chi, a.azione, oggetto, dettaglio];

  after(async () => {
    try {
      // Senza svuotare la cache delle letture: il registro non cambia
      // nessun dato delle altre pagine, e svuotarla a ogni riga le
      // costringerebbe tutte a richiamare Google.
      await appendRow(TAB, riga, HEADER, undefined, { mantieniCache: true });
    } catch (err) {
      console.error("Registro attività non aggiornato:", (err as Error).message);
    }
  });
}

/** Registro completo, più recenti prima. */
export async function listAttivita(): Promise<Attivita[]> {
  const rows = await readSheet(TAB);
  return rows
    .slice(1)
    .filter((row) => row.length > 0 && row[0])
    .map(([quando, chi, azione, oggetto, dettaglio]) => ({
      quando,
      chi: chi ?? "",
      azione: azione ?? "",
      oggetto: oggetto ?? "",
      dettaglio: dettaglio ?? "",
    }))
    .sort((a, b) => b.quando.localeCompare(a.quando));
}

/** Toglie le righe oltre il periodo di conservazione (o oltre il tetto).
 * Gira insieme al backup notturno: nessun cron in più. */
export async function pulisciAttivita(): Promise<number> {
  const colonna = (await readRange(`${TAB}!A:A`)).slice(1).map((r) => r[0] ?? "");
  const limite = new Date();
  limite.setMonth(limite.getMonth() - MESI_CONSERVATI);
  const soglia = limite.toISOString();
  const eccedenza = colonna.length - MAX_RIGHE;
  const daEliminare: number[] = [];
  colonna.forEach((quando, i) => {
    if ((quando && quando < soglia) || i < eccedenza) daEliminare.push(i + 2); // +2: intestazione + righe da 1
  });
  await deleteRows(TAB, daEliminare);
  return daEliminare.length;
}
