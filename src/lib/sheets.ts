import "server-only";
import { google, sheets_v4 } from "googleapis";
import { revalidateTag, unstable_cache } from "next/cache";
import { headers } from "next/headers";

let cachedAuth: InstanceType<typeof google.auth.JWT> | null = null;
// Tab già verificate/create in questa istanza (evita una chiamata
// spreadsheets.get extra ad ogni scrittura mentre l'istanza serverless resta
// calda). Chiave "spreadsheetId::tab": con due fogli diversi (principale e
// backup, vedi getBackupSpreadsheetId) lo stesso nome tab esiste in entrambi
// ma è una tab diversa in ognuno — una cache per solo nome li confonderebbe.
const knownTabs = new Set<string>();

function getAuth() {
  if (cachedAuth) return cachedAuth;

  const email = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const key = process.env.GOOGLE_SHEETS_PRIVATE_KEY;
  if (!email || !key) {
    throw new Error(
      "Credenziali Google Sheets mancanti: imposta GOOGLE_SHEETS_CLIENT_EMAIL e GOOGLE_SHEETS_PRIVATE_KEY (vedi README)."
    );
  }

  cachedAuth = new google.auth.JWT({
    email,
    // Vercel/most .env systems store multi-line keys with literal "\n"
    key: key.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  return cachedAuth;
}

function getSpreadsheetId() {
  const id = process.env.GOOGLE_SHEETS_SPREADSHEET_ID;
  if (!id) {
    throw new Error(
      "GOOGLE_SHEETS_SPREADSHEET_ID non impostato (vedi README)."
    );
  }
  return id;
}

/**
 * ID di un secondo foglio Google, separato da quello principale, usato solo
 * come destinazione di backup (vedi snapshot.ts): se il file principale si
 * danneggia o viene eliminato, un backup nella STESSA cartella/file non
 * serve a nulla. Facoltativo (a differenza di GOOGLE_SHEETS_SPREADSHEET_ID):
 * ritorna null invece di lanciare un errore se non è ancora configurato, così
 * il backup "vecchio" (stessa cartella) continua a funzionare comunque.
 */
export function getBackupSpreadsheetId(): string | null {
  return process.env.GOOGLE_SHEETS_BACKUP_SPREADSHEET_ID || null;
}

function getSheetsApi() {
  return google.sheets({ version: "v4", auth: getAuth() });
}

/**
 * Vero per gli errori che passano da soli: quota superata, un 5xx di
 * Google, la connessione caduta a metà. Riprovare ha senso solo per
 * questi — su un problema di permessi o su un foglio inesistente, il
 * secondo tentativo fallirebbe esattamente come il primo, e nel frattempo
 * chi sta aspettando la pagina aspetta il doppio.
 */
function isTransientError(err: unknown): boolean {
  const e = err as { code?: number | string; status?: number; message?: string } | undefined;
  const code = Number(e?.code ?? e?.status);
  if (code === 429 || (code >= 500 && code < 600)) return true;
  const message = e?.message ?? "";
  return /quota exceeded|rate limit|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|network|backend error|internal error/i.test(
    message
  );
}

function isQuotaError(err: unknown): boolean {
  const e = err as { code?: number | string; status?: number; message?: string } | undefined;
  return Number(e?.code ?? e?.status) === 429 || /quota exceeded|rate limit/i.test(e?.message ?? "");
}

/**
 * Esegue un'operazione su Google Sheets riprovando quando l'errore è di
 * quelli passeggeri.
 *
 * Il motivo: ogni pagina fa più letture, e un singolo intoppo di Google
 * diventava una pagina di errore in faccia all'operatore. Pochi tentativi
 * ravvicinati coprono praticamente tutti i casi senza far percepire attesa
 * a chi guarda lo schermo.
 *
 * Per le scritture che NON si possono ripetere alla cieca (accodare una
 * riga: se Google l'ha scritta ma la risposta si è persa, riprovare la
 * duplica) si passa `riprovabile: isQuotaError`: con un 429 Google ha
 * rifiutato la richiesta prima di eseguirla, quindi ripeterla è sicuro.
 */
async function conRiprova<T>(
  operazione: () => Promise<T>,
  riprovabile: (err: unknown) => boolean = isTransientError
): Promise<T> {
  const attese = [250, 750, 1500];
  for (let tentativo = 0; ; tentativo++) {
    try {
      return await operazione();
    } catch (err) {
      if (tentativo >= attese.length || !riprovabile(err)) throw err;
      await new Promise((r) => setTimeout(r, attese[tentativo]));
    }
  }
}

// googleapis riprova già per conto suo le GET (tre volte): sommato a
// conRiprova faceva fino a dodici richieste per una sola lettura, proprio
// mentre Google stava dicendo "troppe richieste". Il timeout evita che una
// connessione appesa tenga ferma la pagina fino al limite della funzione.
const OPZIONI_LETTURA = { retry: false, timeout: 20_000 };
// Le scritture sulla stessa tab vanno in fila (vedi inFila): una appesa senza
// scadenza bloccherebbe anche tutte quelle dopo.
const OPZIONI_SCRITTURA = { retry: false, timeout: 30_000 };

function isMissingRangeError(err: unknown): boolean {
  const message = (err as { message?: string } | undefined)?.message ?? "";
  return message.includes("Unable to parse range");
}

function isGridLimitError(err: unknown): boolean {
  const message = (err as { message?: string } | undefined)?.message ?? "";
  return /exceeds grid limits|tried writing to (row|column)/i.test(message);
}

/**
 * Lanciato quando, fra la lettura e la scrittura di questa richiesta,
 * qualcun altro ha modificato proprio gli stessi dati (vedi writeSheet).
 * Nulla è stato scritto nella tab in questione.
 */
export class SheetConflictError extends Error {
  constructor(tab: string) {
    super(
      `Qualcun altro ha appena modificato gli stessi dati (${tab}): per non cancellare quella modifica il salvataggio si è fermato. Ricarica la pagina, controlla e riprova.`
    );
    this.name = "SheetConflictError";
  }
}

// Una lettura fallita dentro una scrittura arriva già tradotta ("riprova"):
// ritradurla farebbe credere che il salvataggio potrebbe essere avvenuto.
const giaTradotti = new WeakSet<Error>();

/**
 * Traduce in italiano gli errori tecnici più comuni dell'API di Google
 * Sheets; lascia il messaggio originale per tutto il resto, per non
 * nascondere errori applicativi reali sotto un testo generico.
 *
 * Restituisce sempre un errore NUOVO, mai quello di Google: l'originale si
 * porta dietro l'intera richiesta, quindi anche le righe che si stavano
 * scrivendo (nomi, telefoni, dati sanitari). Le rotte lo passano a
 * console.error, e finiva tutto in chiaro nei log di Vercel.
 */
function friendlyError(err: unknown, scrittura = false): Error {
  if (err instanceof SheetConflictError || (err instanceof Error && giaTradotti.has(err))) return err;
  const message = (err as { message?: string } | undefined)?.message ?? "";
  const code = (err as { code?: number | string } | undefined)?.code;
  const status = Number(code);
  let testo = message || "Errore imprevisto";
  if (isQuotaError(err)) {
    testo = "Troppe richieste a Google Sheets in questo momento: riprova tra qualche secondo.";
  } else if (isTransientError(err) || code === "TimeoutError" || /timeout/i.test(message)) {
    testo = scrittura
      ? "Google Sheets non ha confermato il salvataggio: ricarica la pagina e controlla se la modifica c'è già prima di ripeterla."
      : "Google Sheets non risponde in questo momento: riprova tra qualche secondo.";
  } else if (status === 403) {
    testo =
      "Google ha rifiutato l'accesso al foglio: controlla che sia ancora condiviso, come Editor, con l'account di servizio (vedi README).";
  }
  const tradotto = Object.assign(new Error(testo), code !== undefined ? { code } : {});
  giaTradotti.add(tradotto);
  return tradotto;
}

// Le pagine del gestionale leggono spesso le stesse tab nello spazio di pochi
// secondi. Questa cache condivisa da Vercel evita di ripetere ogni volta la
// stessa chiamata a Google Sheets. Le scritture effettuate dal gestionale
// invalidano subito il tag; le modifiche fatte a mano nel foglio si vedono
// alla prima lettura dopo 15 secondi o, al più tardi, a quella successiva:
// scaduti i 15 secondi unstable_cache restituisce ancora il dato vecchio e lo
// aggiorna in sottofondo.
const SHEETS_DATA_CACHE_TAG = "medical-center-sheets-data";

// Oltre questa età il dato vecchio non si usa più e si aspetta Google. Senza
// un tetto, la prima lettura della mattina (o il backup delle 3 di notte)
// riceveva il foglio com'era all'ultima visita, anche di molte ore prima.
const ETA_MASSIMA_MS = 5 * 60 * 1000;

interface Lettura {
  /** Quando è PARTITA la richiesta a Google: tutto ciò che è stato scritto
   * dopo questo istante potrebbe mancare. */
  letto: number;
  valori: string[][];
}

interface StatoIstanza {
  /** Ultima scrittura fatta da questa istanza: una lettura partita prima può
   * finire in cache DOPO l'invalidazione del tag, e ripresentare per 15
   * secondi i dati di prima della scrittura. */
  ultimaScrittura: number;
  lettureInCorso: Map<string, { inizio: number; promessa: Promise<Lettura> }>;
  /** Coda delle scritture per tab, vedi inFila. */
  code: Map<string, Promise<unknown>>;
}

// Su globalThis e non in variabili del modulo: Next.js può caricare questo
// file più volte nello stesso processo (pagine, rotte API, proxy), e ogni
// copia avrebbe le sue.
const globale = globalThis as typeof globalThis & { __sheetsStato?: StatoIstanza };
const stato = (globale.__sheetsStato ??= {
  ultimaScrittura: 0,
  lettureInCorso: new Map(),
  code: new Map(),
});

/** Lettura diretta da Google, senza cache. */
function leggiDaGoogle(spreadsheetId: string, range: string): Promise<Lettura> {
  const chiave = `${spreadsheetId}::${range}`;
  const inizio = Date.now();
  const promessa = (async () => {
    const sheets = getSheetsApi();
    try {
      const res = await conRiprova(() =>
        sheets.spreadsheets.values.get({ spreadsheetId, range }, OPZIONI_LETTURA)
      );
      return { letto: inizio, valori: (res.data.values as string[][] | undefined) ?? [] };
    } catch (err) {
      if (isMissingRangeError(err)) return { letto: inizio, valori: [] };
      throw friendlyError(err);
    }
  })();
  const voce = { inizio, promessa };
  stato.lettureInCorso.set(chiave, voce);
  const togli = () => {
    if (stato.lettureInCorso.get(chiave) === voce) stato.lettureInCorso.delete(chiave);
  };
  promessa.then(togli, togli);
  return promessa;
}

const readValuesCached = unstable_cache(
  (spreadsheetId: string, range: string): Promise<Lettura> => leggiDaGoogle(spreadsheetId, range),
  ["medical-center-sheets-values-v2"],
  { revalidate: 15, tags: [SHEETS_DATA_CACHE_TAG] }
);

async function leggiValori(spreadsheetId: string, range: string): Promise<string[][]> {
  const dato = await readValuesCached(spreadsheetId, range);
  const superato = dato.letto <= stato.ultimaScrittura;
  if (!superato && Date.now() - dato.letto <= ETA_MASSIMA_MS) return dato.valori;

  // Se il dato era scaduto, unstable_cache ha già fatto partire
  // l'aggiornamento in sottofondo: si aspetta quello, non se ne fa un altro.
  const inCorso = stato.lettureInCorso.get(`${spreadsheetId}::${range}`);
  try {
    const fresco =
      inCorso && inCorso.inizio > stato.ultimaScrittura
        ? await inCorso.promessa
        : await leggiDaGoogle(spreadsheetId, range);
    return fresco.valori;
  } catch (err) {
    // Google non risponde: un dato vecchio (ma non superato da una nostra
    // scrittura) è comunque meglio di una pagina di errore. Le scritture
    // restano protette dal confronto in writeSheet.
    if (!superato) return dato.valori;
    throw err;
  }
}

function invalidateSheetsData(): void {
  stato.ultimaScrittura = Date.now();
  // Nei Route Handler updateTag non è consentito; expire: 0 rende non valido
  // immediatamente il dato per la richiesta successiva.
  revalidateTag(SHEETS_DATA_CACHE_TAG, { expire: 0 });
}

// --- Scritture concorrenti ---------------------------------------------------
//
// Quasi tutto il gestionale salva così: legge l'intera tab, cambia una riga,
// riscrive l'intera tab. Se due postazioni lo fanno nello stesso momento, la
// seconda riscrive anche la riga cambiata dalla prima, com'era prima: un
// noleggio o una commessa appena registrati sparivano senza alcun avviso.
//
// Qui si ricorda, per ogni richiesta, com'era la tab quando la richiesta l'ha
// letta. Al momento di scrivere si rilegge la tab vera e, se è cambiata, si
// applicano solo le righe toccate da QUESTA richiesta sopra i dati attuali.
// Se la stessa riga è stata cambiata da entrambi non c'è un modo giusto di
// decidere: SheetConflictError, e decide l'operatore.
//
// Resta scoperto solo l'istante (decimi di secondo) fra la rilettura e la
// scrittura quando le due richieste girano su istanze diverse: Google Sheets
// non offre transazioni. Sulla stessa istanza ci pensa inFila.

interface Riferimento {
  righe: string[][];
  /** Vero dopo una nostra scrittura: la prossima lettura lo può rimpiazzare. */
  sostituibile: boolean;
}

interface MemoriaRichiesta {
  /** Tab lette per intero, com'erano. */
  tab: Map<string, Riferimento>;
  /** Solo la colonna A: basta a riconoscere le righe da eliminare. */
  colonnaA: Map<string, string[]>;
}

const memorie = new WeakMap<object, MemoriaRichiesta>();

/** Memoria legata alla richiesta HTTP in corso (l'oggetto headers è unico per
 * richiesta). null fuori da una richiesta: lì le scritture non si controllano. */
async function memoriaRichiesta(): Promise<MemoriaRichiesta | null> {
  let chiave: object;
  try {
    chiave = await headers();
  } catch (err) {
    // Gli errori con "digest" sono segnali interni di Next.js (es. "questa
    // pagina non si può prerenderizzare"): vanno lasciati passare.
    if ((err as { digest?: string } | undefined)?.digest) throw err;
    return null;
  }
  let memoria = memorie.get(chiave);
  if (!memoria) {
    memoria = { tab: new Map(), colonnaA: new Map() };
    memorie.set(chiave, memoria);
  }
  return memoria;
}

function dimentica(memoria: MemoriaRichiesta | null, chiave: string): void {
  memoria?.tab.delete(chiave);
  memoria?.colonnaA.delete(chiave);
}

/** Esegue una alla volta le operazioni sulla stessa tab in questa istanza. */
function inFila<T>(chiave: string, operazione: () => Promise<T>): Promise<T> {
  const precedente = stato.code.get(chiave) ?? Promise.resolve();
  const mia = precedente.then(operazione, operazione);
  const coda = mia.catch(() => {});
  stato.code.set(chiave, coda);
  coda.then(() => {
    if (stato.code.get(chiave) === coda) stato.code.delete(chiave);
  });
  return mia;
}

/** Riga confrontabile: stessa larghezza, celle mancanti = vuote (Google non
 * restituisce le celle vuote in coda). */
function comparabile(riga: string[] | undefined, larghezza: number): string {
  return JSON.stringify(Array.from({ length: larghezza }, (_, i) => String(riga?.[i] ?? "")));
}

/** Righe per chiave (colonna A), o null se la colonna A non identifica una
 * riga sola (es. Tariffe, dove si ripete la categoria). */
function perChiave(righe: string[][]): Map<string, string[]> | null {
  const mappa = new Map<string, string[]>();
  for (const riga of righe.slice(1)) {
    const chiave = String(riga[0] ?? "");
    if (!chiave) continue;
    if (mappa.has(chiave)) return null;
    mappa.set(chiave, riga);
  }
  return mappa;
}

/**
 * Applica a `attuali` (il foglio adesso) solo ciò che questa richiesta ha
 * cambiato passando da `lette` a `nuove`. Lancia SheetConflictError se le due
 * modifiche toccano la stessa riga, anche quando il risultato coincide: due
 * conferme simultanee portano entrambe un contatore da 10 a 11, ed è proprio
 * il caso in cui due noleggi prenderebbero lo stesso numero.
 */
function unisci(tab: string, lette: string[][], attuali: string[][], nuove: string[][]): string[][] {
  const larghezza = Math.max(...nuove.map((r) => r.length));
  const uguali = (a: string[] | undefined, b: string[] | undefined) =>
    comparabile(a, larghezza) === comparabile(b, larghezza);

  const righeTotali = Math.max(lette.length, attuali.length);
  let invariata = true;
  for (let i = 0; i < righeTotali && invariata; i++) invariata = uguali(lette[i], attuali[i]);
  if (invariata) return nuove;

  const [prima, adesso, dopo] = [perChiave(lette), perChiave(attuali), perChiave(nuove)];
  const intestazioneCambiata = lette.length > 0 && attuali.length > 0 && !uguali(lette[0], attuali[0]);
  if (!prima || !adesso || !dopo || intestazioneCambiata) throw new SheetConflictError(tab);

  const risultato: string[][] = [nuove[0]];
  for (const [chiave, riga] of adesso) {
    const originale = prima.get(chiave);
    const nostra = dopo.get(chiave);
    if (!originale) {
      if (nostra) throw new SheetConflictError(tab);
      risultato.push(riga);
      continue;
    }
    const cambiataDaAltri = !uguali(originale, riga);
    const cambiataDaNoi = !nostra || !uguali(originale, nostra);
    if (cambiataDaAltri && cambiataDaNoi) throw new SheetConflictError(tab);
    if (!cambiataDaNoi) risultato.push(riga);
    else if (nostra) risultato.push(nostra);
  }
  for (const [chiave, nostra] of dopo) {
    if (adesso.has(chiave)) continue;
    const originale = prima.get(chiave);
    if (!originale) risultato.push(nostra);
    else if (!uguali(originale, nostra)) throw new SheetConflictError(tab);
  }
  // Righe senza chiave (es. un ausilio aggiunto a mano, ancora senza codice):
  // se il chiamante le conserva, non devono sparire proprio qui.
  const senzaChiave = (righe: string[][]) => righe.slice(1).filter((r) => !r[0] && r.some((c) => c));
  if (senzaChiave(nuove).length >= senzaChiave(lette).length) risultato.push(...senzaChiave(attuali));
  return risultato;
}

/** Nome tab fra apici: senza, una tab chiamata "2026" o "A1" verrebbe letta
 * come una cella. */
function nomeTab(tab: string): string {
  return `'${tab.replace(/'/g, "''")}'`;
}

const MAX_CARATTERI_CELLA = 50_000;

/** Celle mancanti a "" (con null Google lascia il valore PRECEDENTE della
 * cella) e controllo del limite di Google prima di scrivere qualunque cosa. */
function preparaRighe(tab: string, rows: string[][], larghezza = 0): string[][] {
  return rows.map((row) => {
    const riga = Array.from({ length: Math.max(row.length, larghezza) }, (_, i) => row[i] ?? "");
    if (riga.some((c) => String(c).length > MAX_CARATTERI_CELLA)) {
      throw new Error(
        `Un testo è troppo lungo per essere salvato (${tab}, massimo ${MAX_CARATTERI_CELLA} caratteri): abbrevialo e riprova.`
      );
    }
    return riga;
  });
}

/** Crea la tab se non esiste ancora (idempotente, con cache in memoria). */
async function ensureTab(sheets: sheets_v4.Sheets, spreadsheetId: string, tab: string): Promise<void> {
  const cacheKey = `${spreadsheetId}::${tab}`;
  if (knownTabs.has(cacheKey)) return;

  if (!(await getTabProperties(sheets, spreadsheetId, tab))) {
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: [{ addSheet: { properties: { title: tab } } }] },
      }, OPZIONI_SCRITTURA);
    } catch (err) {
      // Un'altra richiesta l'ha creata nel frattempo: è ciò che volevamo.
      if (!/already exists/i.test((err as { message?: string } | undefined)?.message ?? "")) throw err;
    }
  }
  knownTabs.add(cacheKey);
}

function ricordaColonnaA(memoria: MemoriaRichiesta, chiave: string, righe: string[][]): void {
  if (!memoria.colonnaA.has(chiave)) memoria.colonnaA.set(chiave, righe.map((r) => String(r[0] ?? "")));
}

/**
 * Legge un intervallo specifico (es. "Foto!A:C"), invece dell'intera tab.
 *
 * Serve per non scaricare colonne pesanti quando non servono: la colonna
 * delle immagini della tab Foto contiene data URI da ~45.000 caratteri
 * ciascuno, e leggerla per elencare i metadati significherebbe scaricare
 * decine di MB per mostrare qualche etichetta.
 */
export async function readRange(range: string, spreadsheetIdOverride?: string): Promise<string[][]> {
  const spreadsheetId = spreadsheetIdOverride ?? getSpreadsheetId();
  const [memoria, valori] = await Promise.all([memoriaRichiesta(), leggiValori(spreadsheetId, range)]);
  const dallaColonnaA = /^'?([^!]+?)'?!A:[A-Z]+$/.exec(range);
  if (memoria && dallaColonnaA) {
    ricordaColonnaA(memoria, `${spreadsheetId}::${dallaColonnaA[1]}`, valori);
  }
  return valori;
}

/**
 * Elenca i nomi di tutte le tab del foglio.
 *
 * Serve al backup: le tab da salvare si scoprono a runtime invece di
 * essere elencate nel codice, così una tab aggiunta in futuro finisce nel
 * backup da sola. Un elenco scritto a mano è esattamente il tipo di cosa
 * che ci si dimentica di aggiornare, e ce ne si accorge il giorno in cui
 * serve il backup.
 */
export async function listTabNames(spreadsheetIdOverride?: string): Promise<string[]> {
  const sheets = getSheetsApi();
  try {
    const meta = await conRiprova(() =>
      sheets.spreadsheets.get(
        { spreadsheetId: spreadsheetIdOverride ?? getSpreadsheetId(), fields: "sheets.properties" },
        OPZIONI_LETTURA
      )
    );
    return (meta.data.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t));
  } catch (err) {
    throw friendlyError(err);
  }
}

/** Proprietà di una tab (id numerico, dimensioni), o null se non esiste. */
async function getTabProperties(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tab: string
): Promise<sheets_v4.Schema$SheetProperties | null> {
  const meta = await conRiprova(() =>
    sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" }, OPZIONI_LETTURA)
  );
  return (meta.data.sheets ?? []).find((s) => s.properties?.title === tab)?.properties ?? null;
}

/**
 * Elimina righe specifiche di una tab (indici in base 1, intestazione = 1).
 *
 * Alternativa mirata alla riscrittura completa: togliere una foto dalla
 * galleria non deve comportare la rilettura e riscrittura di tutte le
 * immagini di tutti i dispositivi.
 *
 * I numeri di riga vengono da una lettura precedente: se nel frattempo
 * qualcuno ha eliminato o inserito righe, indicano altro. Prima di eliminare
 * si controlla quindi che la colonna A di quelle righe sia ancora la stessa.
 */
export async function deleteRows(tab: string, rowNumbers: number[], spreadsheetIdOverride?: string): Promise<void> {
  if (rowNumbers.length === 0) return;
  try {
    const sheets = getSheetsApi();
    const spreadsheetId = spreadsheetIdOverride ?? getSpreadsheetId();
    const chiave = `${spreadsheetId}::${tab}`;
    const memoria = await memoriaRichiesta();

    await inFila(chiave, async () => {
      const tabId = (await getTabProperties(sheets, spreadsheetId, tab))?.sheetId;
      if (tabId == null) return;

      const attese = memoria?.colonnaA.get(chiave);
      if (attese) {
        const { valori } = await leggiDaGoogle(spreadsheetId, `${nomeTab(tab)}!A:A`);
        if (rowNumbers.some((n) => String(valori[n - 1]?.[0] ?? "") !== (attese[n - 1] ?? ""))) {
          dimentica(memoria, chiave);
          invalidateSheetsData();
          throw new SheetConflictError(tab);
        }
      }

      // Dal basso verso l'alto: eliminare una riga sposta in su quelle
      // successive, quindi partire dalle ultime mantiene validi gli indici.
      const ordered = [...new Set(rowNumbers)].sort((a, b) => b - a);
      try {
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: ordered.map((row) => ({
              deleteDimension: {
                range: {
                  sheetId: tabId,
                  dimension: "ROWS",
                  startIndex: row - 1, // l'API usa indici in base 0
                  endIndex: row,
                },
              },
            })),
          },
        }, OPZIONI_SCRITTURA);
      } finally {
        dimentica(memoria, chiave);
        invalidateSheetsData();
      }
    });
  } catch (err) {
    throw friendlyError(err, true);
  }
}

/**
 * Legge tutte le righe popolate di una tab, intestazione inclusa.
 * Se la tab non esiste ancora restituisce un elenco vuoto invece di errore.
 */
export async function readSheet(tab: string, spreadsheetIdOverride?: string): Promise<string[][]> {
  const spreadsheetId = spreadsheetIdOverride ?? getSpreadsheetId();
  const [memoria, righe] = await Promise.all([
    memoriaRichiesta(),
    leggiValori(spreadsheetId, nomeTab(tab)),
  ]);
  if (memoria) {
    const chiave = `${spreadsheetId}::${tab}`;
    // Vale la PRIMA lettura della richiesta: è quella su cui il chiamante può
    // aver già iniziato a lavorare.
    if (memoria.tab.get(chiave)?.sostituibile ?? true) {
      // Una copia: se il chiamante modifica sul posto le righe ricevute, il
      // termine di paragone cambierebbe con loro e writeSheet, non vedendo
      // più nessuna differenza, scarterebbe la modifica senza dirlo.
      memoria.tab.set(chiave, { righe: righe.map((r) => [...r]), sostituibile: false });
    }
    ricordaColonnaA(memoria, chiave, righe);
  }
  return righe;
}

/**
 * Sostituisce l'intero contenuto di una tab (intestazione inclusa), creandola se manca.
 *
 * IMPORTANTE: scrive prima i dati nuovi e solo dopo elimina le righe residue
 * più lunghe del contenuto precedente — non il contrario. Con un "clear" prima
 * dell'"update" (come faceva questa funzione originariamente) qualsiasi errore
 * nella scrittura (una cella oltre il limite di 50.000 caratteri di Google,
 * quota di scrittura superata, timeout della funzione) lascia la tab
 * completamente vuota: l'intero magazzino perso per un singolo salvataggio
 * fallito. Scrivendo prima, un errore lascia semplicemente il contenuto
 * precedente intatto.
 *
 * Se questa richiesta aveva letto la tab, la scrittura tiene conto di ciò che
 * altri hanno salvato nel frattempo (vedi "Scritture concorrenti" sopra).
 */
export async function writeSheet(tab: string, rows: string[][], spreadsheetIdOverride?: string): Promise<void> {
  try {
    const sheets = getSheetsApi();
    const spreadsheetId = spreadsheetIdOverride ?? getSpreadsheetId();
    const chiave = `${spreadsheetId}::${tab}`;
    const memoria = await memoriaRichiesta();

    await inFila(chiave, async () => {
      await ensureTab(sheets, spreadsheetId, tab);

      if (rows.length === 0) {
        // Nessun contenuto nuovo da proteggere: qui svuotare è l'operazione richiesta.
        await sheets.spreadsheets.values.clear({ spreadsheetId, range: nomeTab(tab) }, OPZIONI_SCRITTURA);
        dimentica(memoria, chiave);
        invalidateSheetsData();
        return;
      }

      const larghezza = Math.max(...rows.map((r) => r.length));
      const riferimento = memoria?.tab.get(chiave);
      let finali = preparaRighe(tab, rows, larghezza);
      let righeAttuali: number | null = null;
      if (riferimento) {
        const { valori: attuali } = await leggiDaGoogle(spreadsheetId, nomeTab(tab));
        righeAttuali = attuali.length;
        try {
          finali = preparaRighe(tab, unisci(tab, riferimento.righe, attuali, finali), larghezza);
        } catch (err) {
          // Chi riprova deve ripartire dai dati veri, non da quelli in cache.
          dimentica(memoria, chiave);
          invalidateSheetsData();
          throw err;
        }
      }

      // Le righe rimaste in più si svuotano nella stessa chiamata che scrive
      // le altre: o passa tutto o non passa niente.
      const daSvuotare = Math.max(0, (righeAttuali ?? 0) - finali.length);
      const vuota = Array.from({ length: larghezza }, () => "");
      const values = [...finali, ...Array.from({ length: daSvuotare }, () => vuota)];
      const scrivi = () =>
        conRiprova(() =>
          sheets.spreadsheets.values.update(
            {
              spreadsheetId,
              range: `${nomeTab(tab)}!A1`,
              valueInputOption: "RAW",
              requestBody: { values },
            },
            OPZIONI_SCRITTURA
          )
        );

      try {
        try {
          await scrivi();
        } catch (err) {
          if (!isGridLimitError(err)) throw err;
          await allargaTab(sheets, spreadsheetId, tab, values.length, larghezza);
          await scrivi();
        }
        memoria?.tab.set(chiave, { righe: finali, sostituibile: true });
        memoria?.colonnaA.delete(chiave);

        if (righeAttuali === null) {
          // Senza una lettura non si sa quante righe c'erano prima: si svuota
          // tutto ciò che segue. Se la tab finisce esattamente lì, Google
          // risponde "exceeds grid limits": non c'era niente da svuotare.
          await conRiprova(() =>
            sheets.spreadsheets.values.clear(
              { spreadsheetId, range: `${nomeTab(tab)}!A${rows.length + 1}:ZZ` },
              OPZIONI_SCRITTURA
            )
          ).catch((err) => {
            if (!isGridLimitError(err)) throw err;
          });
        }
      } finally {
        // Anche se qualcosa è andato storto: la scrittura può essere passata
        // comunque, e la cache non deve nasconderlo.
        invalidateSheetsData();
      }
    });
  } catch (err) {
    throw friendlyError(err, true);
  }
}

/** Aggiunge righe/colonne a una tab troppo piccola per ciò che va scritto. */
async function allargaTab(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  tab: string,
  righe: number,
  colonne: number
): Promise<void> {
  const prop = await getTabProperties(sheets, spreadsheetId, tab);
  if (prop?.sheetId == null) return;
  const mancanti = [
    { dimension: "ROWS", length: righe - (prop.gridProperties?.rowCount ?? righe) },
    { dimension: "COLUMNS", length: colonne - (prop.gridProperties?.columnCount ?? colonne) },
  ].filter((d) => d.length > 0);
  if (mancanti.length === 0) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: mancanti.map((d) => ({ appendDimension: { sheetId: prop.sheetId, ...d } })),
    },
  }, OPZIONI_SCRITTURA);
}

/**
 * Accoda più righe in fondo a una tab in una sola chiamata (creandola con
 * l'intestazione se manca).
 *
 * Serve dove appendRow, chiamata una volta per riga, costerebbe una
 * richiesta HTTP per riga: il backup completo scrive una decina di righe
 * (una o più per ciascuna tab del gestionale) e farlo con una singola
 * chiamata invece di dieci evita sia la lentezza sia il rischio di quota,
 * oltre a rendere la scrittura tutta-o-niente invece che a metà se una
 * delle dieci chiamate fallisse a metà del giro.
 */
export async function appendRows(
  tab: string,
  rows: string[][],
  header?: string[],
  spreadsheetIdOverride?: string,
  /** mantieniCache: per le scritture che non toccano nessun dato mostrato
   * nelle altre pagine (vedi attivita.ts): non svuota la cache delle letture. */
  opzioni?: { mantieniCache?: boolean }
): Promise<void> {
  if (rows.length === 0) return;
  try {
    const sheets = getSheetsApi();
    const spreadsheetId = spreadsheetIdOverride ?? getSpreadsheetId();
    const chiave = `${spreadsheetId}::${tab}`;
    const memoria = await memoriaRichiesta();
    const values = preparaRighe(tab, rows);

    await inFila(chiave, async () => {
      const isNewTab = !knownTabs.has(chiave);
      await ensureTab(sheets, spreadsheetId, tab);

      if (isNewTab && header) {
        // Solo la prima riga: per la tab Foto leggere tutto significava
        // scaricare ogni immagine per sapere se la tab era vuota.
        const { valori } = await leggiDaGoogle(spreadsheetId, `${nomeTab(tab)}!1:1`);
        if (valori.length === 0) {
          await sheets.spreadsheets.values.update(
            {
              spreadsheetId,
              range: `${nomeTab(tab)}!A1`,
              valueInputOption: "RAW",
              requestBody: { values: [header] },
            },
            OPZIONI_SCRITTURA
          );
        }
      }

      try {
        await conRiprova(
          () =>
            sheets.spreadsheets.values.append(
              {
                spreadsheetId,
                range: nomeTab(tab),
                valueInputOption: "RAW",
                insertDataOption: "INSERT_ROWS",
                requestBody: { values },
              },
              OPZIONI_SCRITTURA
            ),
          isQuotaError
        );
      } finally {
        dimentica(memoria, chiave);
        if (!opzioni?.mantieniCache) invalidateSheetsData();
      }
    });
  } catch (err) {
    throw friendlyError(err, true);
  }
}

/**
 * Accoda una riga in fondo a una tab (creandola con l'intestazione se manca),
 * senza dover rileggere/riscrivere tutto il contenuto esistente.
 */
export async function appendRow(
  tab: string,
  row: string[],
  header?: string[],
  spreadsheetIdOverride?: string,
  opzioni?: { mantieniCache?: boolean }
): Promise<void> {
  return appendRows(tab, [row], header, spreadsheetIdOverride, opzioni);
}
