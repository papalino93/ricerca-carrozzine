/** Regole sui nomi dei clienti condivise fra server (clients.ts) e schermate
 * (niente "server-only" qui): il nome è la chiave che lega l'anagrafica a
 * noleggi, commesse, storico e fascicolazioni, quindi il criterio con cui si
 * confrontano due nomi deve essere uno solo in tutta l'app. */

import type { ClientRecord } from "./clients";

/**
 * Forma con cui si confrontano due nomi cliente. Da usare SEMPRE su
 * entrambi i lati del confronto: se si normalizza solo il nome in ingresso,
 * una riga salvata con uno spazio di troppo (copiata a mano nel foglio, o
 * arrivata da un import) non viene riconosciuta e si finisce per creare un
 * secondo cliente con lo stesso nome — con punti e tessera separati.
 *
 * Anche gli spazi INTERNI vanno collassati: "Mario  Rossi" digitato con due
 * spazi è la stessa persona di "Mario Rossi", e senza questo diventerebbero
 * due clienti distinti con due saldi punti.
 *
 * Stesso discorso per due differenze che a occhio non si vedono: l'apostrofo
 * tipografico che la tastiera dell'iPhone mette da sola ("D’Angelo" al posto
 * di "D'Angelo") e le lettere accentate scritte come lettera + accento
 * separato invece che come carattere unico.
 */
export function normalizeName(nome: string): string {
  return nome.normalize("NFC").replace(/[’‘ʼ`´]/g, "'").trim().replace(/\s+/g, " ").toLowerCase();
}

/** "Via Roma 1, 50018 Scandicci (FI)", con le sole parti presenti. */
export function indirizzoCompleto(
  c: Pick<ClientRecord, "indirizzo" | "cap" | "localita"> & { provincia?: string | null }
): string {
  return [c.indirizzo, [c.cap, c.localita, c.provincia ? `(${c.provincia})` : null].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

/** Testo ridotto all'osso per cercare e per riconoscere i doppioni: senza
 * accenti, apostrofi e punteggiatura. Più largo di normalizeName, quindi mai
 * da usare come chiave: "Nicolò" e "Nicolo" qui coincidono. */
export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’‘ʼ`´']/g, "")
    .replace(/[^\p{L}\p{N}@]+/gu, " ")
    .trim();
}

/** Sole cifre di un numero di telefono, senza prefisso italiano: "+39 333
 * 1234567", "0039 333-1234567" e "3331234567" sono lo stesso numero. */
export function phoneDigits(s: string | null | undefined): string {
  const compatto = (s ?? "").replace(/[^\d+]/g, "");
  return compatto.replace(/^(\+|00)39/, "").replace(/\D/g, "");
}

/** Le stesse parole in qualunque ordine: "ROSSI Mario" e "Mario Rossi". */
function chiaveParole(nome: string): string {
  return foldText(nome).split(" ").sort().join(" ");
}

export function samePerson(a: ClientRecord, b: ClientRecord): boolean {
  const cfA = a.codiceFiscale?.trim().toUpperCase();
  const cfB = b.codiceFiscale?.trim().toUpperCase();
  // Due codici fiscali diversi chiudono la questione: sono omonimi, non un
  // doppione, e proporre di unirli sarebbe pericoloso.
  if (cfA && cfB) return cfA === cfB;
  const chiave = chiaveParole(a.nome);
  return chiave !== "" && chiave === chiaveParole(b.nome);
}

/** Clienti che hanno almeno una probabile copia in anagrafica, con le copie
 * una accanto all'altra. */
export function findDuplicates(clients: ClientRecord[]): ClientRecord[] {
  const gruppi = new Map<string, ClientRecord[]>();
  const aggiungi = (chiave: string, c: ClientRecord) => {
    const gruppo = gruppi.get(chiave);
    if (gruppo) gruppo.push(c);
    else gruppi.set(chiave, [c]);
  };
  for (const c of clients) {
    const parole = chiaveParole(c.nome);
    if (parole) aggiungi(`n:${parole}`, c);
    const cf = c.codiceFiscale?.trim().toUpperCase();
    if (cf) aggiungi(`c:${cf}`, c);
  }
  const trovati = new Set<ClientRecord>();
  for (const gruppo of gruppi.values()) {
    for (const c of gruppo) {
      if (gruppo.some((altro) => altro !== c && samePerson(c, altro))) trovati.add(c);
    }
  }
  return [...trovati];
}

/** Riga cercata per nome: prima quella scritta esattamente così, poi quella
 * equivalente. Con due righe quasi identiche in anagrafica ("D'Angelo" e
 * "D’Angelo") il solo confronto normalizzato aprirebbe, modificherebbe o
 * eliminerebbe sempre e solo la prima. */
export function findClientIndex(clients: { nome: string }[], nome: string): number {
  const esatto = clients.findIndex((c) => c.nome === nome);
  if (esatto !== -1) return esatto;
  const target = normalizeName(nome);
  return target ? clients.findIndex((c) => normalizeName(c.nome) === target) : -1;
}

/** Nome con cui il cliente compare in elenco e su noleggi e commesse, nella
 * forma già usata in tutta l'anagrafica: "COGNOME Nome". Senza nome proprio
 * (una ditta, una RSA) resta com'è stato scritto. */
export function composeNome(cognome: string, nomeProprio: string): string {
  const c = cognome.trim().replace(/\s+/g, " ");
  const n = nomeProprio.trim().replace(/\s+/g, " ");
  return n && c ? `${c.toLocaleUpperCase("it")} ${n}` : c || n;
}

/**
 * Nome per la testata della scheda. Con cognome e nome registrati a parte si
 * legge "Mario Rossi"; altrimenti si inverte solo quando la forma "COGNOME
 * Nome" è inequivocabile (due parole, solo la prima in maiuscolo). In ogni
 * altro caso si mostra il nome così com'è: indovinare trasformava "Mario
 * Rossi", scritto al banco, in "Rossi Mario". Solo per la visualizzazione:
 * l'identificativo resta sempre client.nome.
 */
export function displayFullName(c: Pick<ClientRecord, "nome" | "cognome" | "nomeProprio">): string {
  if (c.nomeProprio && c.cognome) return `${c.nomeProprio} ${c.cognome}`;
  const parole = c.nome.trim().split(/\s+/);
  if (parole.length === 2) {
    const [prima, seconda] = parole;
    const maiuscola = (s: string) => s === s.toLocaleUpperCase("it");
    if (prima.length > 1 && maiuscola(prima) && !maiuscola(seconda)) return `${seconda} ${prima}`;
  }
  return c.nome;
}

export function clientHref(nome: string): string {
  return `/clienti/${encodeURIComponent(nome)}`;
}

/** Collegamento per chiamare. In un campo capita di trovare due numeri ("055
 * 751234 / 333 1234567"): si chiama il primo, non le cifre tutte in fila. */
export function telHref(telefono: string): string {
  return `tel:${telefono.split(/[/;,]| - /)[0].replace(/[^\d+]/g, "")}`;
}

/** Numeri distinti di un cliente: lo stesso numero scritto in due modi nei
 * campi telefono e cellulare va mostrato una volta sola. */
export function clientPhones(c: Pick<ClientRecord, "telefono" | "cellulare">): string[] {
  const visti = new Set<string>();
  return [c.telefono, c.cellulare].filter((t): t is string => {
    if (!t) return false;
    const chiave = phoneDigits(t) || t;
    if (visti.has(chiave)) return false;
    visti.add(chiave);
    return true;
  });
}

/** "GG/MM/AAAA" (l'export di fedelta.store) o "AAAA-MM-GG" → "AAAA-MM-GG",
 * null se non è una data che esiste davvero. */
export function parseDataIso(s: string | null | undefined): string | null {
  const v = (s ?? "").trim();
  const it = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const iso = it ? `${it[3]}-${it[2].padStart(2, "0")}-${it[1].padStart(2, "0")}` : v.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Campi che si possono correggere dalla scheda, con la lunghezza massima.
 * Punti, tessera e dati dei noleggi restano fuori apposta: hanno le loro
 * regole e non devono poter cambiare insieme a un indirizzo. */
export const CAMPI_ANAGRAFICA = {
  telefono: 60,
  cognome: 100,
  nomeProprio: 100,
  sesso: 20,
  indirizzo: 200,
  cap: 20,
  localita: 100,
  provincia: 40,
  cellulare: 60,
  email: 150,
  dataNascita: 40,
  luogoNascita: 100,
  categoria: 100,
  codiceFiscale: 32,
} as const;

export type AnagraficaPatch = Partial<Record<keyof typeof CAMPI_ANAGRAFICA, string | null>>;
