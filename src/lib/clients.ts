import "server-only";
import { appendRow, readSheet, writeSheet } from "./sheets";
import { nextNumeroFidelity } from "./counter";
import { isIsoDay, todayIso } from "./dates";
import { parseNumero } from "./importo";
import { pulisciCodiceFiscale } from "./codice-fiscale";
import {
  CAMPI_ANAGRAFICA,
  findClientIndex,
  normalizeName,
  parseDataIso,
  phoneDigits,
  type AnagraficaPatch,
} from "./client-names";
import { leggiCsvClienti } from "./client-csv";

export { normalizeName } from "./client-names";

export interface ClientRecord {
  nome: string;
  telefono: string | null;
  ultimoContratto: string | null;
  ultimoNoleggio: string | null;
  /** Campi anagrafica: valorizzati solo da import CSV o inserimento manuale,
   * mai dai noleggi (che conoscono solo nome e telefono). */
  cognome: string | null;
  nomeProprio: string | null;
  sesso: string | null;
  indirizzo: string | null;
  cap: string | null;
  localita: string | null;
  provincia: string | null;
  cellulare: string | null;
  email: string | null;
  dataNascita: string | null;
  luogoNascita: string | null;
  /** Numero della tessera fedeltà nel programma punti (gestito ancora fuori
   * da questo sito, vedi fedelta.store): qui solo tracciato come riferimento. */
  fidelity: string | null;
  categoria: string | null;
  /** Punti fedeltà accumulati qui (non sincronizzati con fedelta.store):
   * 1 punto per ogni euro di saldo su una commessa ritirata, stesso rapporto
   * osservato nel sistema attuale, più eventuali rettifiche manuali. */
  punti: number;
  /** Codice fiscale: richiesto dai Fascicoli Plantari (dichiarazione di
   * conformità, detrazione fiscale), facoltativo altrove. Colonna aggiunta
   * in coda apposta: le righe già scritte nel foglio hanno le colonne
   * precedenti in quelle posizioni esatte, spostarle romperebbe tutta
   * l'anagrafica esistente. */
  codiceFiscale: string | null;
  /** Giorno (ISO) in cui ha firmato il foglio privacy, null se non l'ha
   * ancora fatto: decide se il foglio esce insieme a contratti e commesse. */
  privacyFirmata: string | null;
  /** Vuole gli avvisi (commesse, scadenze, plantari) su WhatsApp; null = mai chiesto. */
  avvisiWhatsapp: boolean | null;
}

/** Via, CAP e città raccolti al momento del noleggio. */
export interface Recapito {
  indirizzo: string | null;
  cap: string | null;
  localita: string | null;
}

const TAB = "Clienti";
const HEADER = [
  "Nome",
  "Telefono",
  "UltimoContratto",
  "UltimoNoleggio",
  "Cognome",
  "NomeProprio",
  "Sesso",
  "Indirizzo",
  "Cap",
  "Localita",
  "Provincia",
  "Cellulare",
  "Email",
  "DataNascita",
  "LuogoNascita",
  "Fidelity",
  "Categoria",
  "Punti",
  "CodiceFiscale",
  "PrivacyFirmata",
  "AvvisiWhatsapp",
];

function toClient(row: string[]): ClientRecord {
  const [
    nome,
    telefono,
    ultimoContratto,
    ultimoNoleggio,
    cognome,
    nomeProprio,
    sesso,
    indirizzo,
    cap,
    localita,
    provincia,
    cellulare,
    email,
    dataNascita,
    luogoNascita,
    fidelity,
    categoria,
    punti,
    codiceFiscale,
    privacyFirmata,
    avvisiWhatsapp,
  ] = row;
  return {
    nome: nome ?? "",
    telefono: telefono || null,
    ultimoContratto: ultimoContratto || null,
    ultimoNoleggio: ultimoNoleggio || null,
    cognome: cognome || null,
    nomeProprio: nomeProprio || null,
    sesso: sesso || null,
    indirizzo: indirizzo || null,
    cap: cap || null,
    localita: localita || null,
    provincia: provincia || null,
    cellulare: cellulare || null,
    email: email || null,
    // L'export di fedelta.store scrive "GG/MM/AAAA", il resto dell'app
    // "AAAA-MM-GG": letta così com'era, nei campi data (qui e nella
    // fascicolazione) sembrava mancante pur essendoci.
    dataNascita: parseDataIso(dataNascita) ?? (dataNascita || null),
    luogoNascita: luogoNascita || null,
    fidelity: fidelity || null,
    categoria: categoria || null,
    // parseNumero, non Number(): una cifra scritta a mano con la virgola
    // (es. "150,00") azzererebbe altrimenti in silenzio il saldo punti,
    // che poi resta perso per sempre alla prima riscrittura del foglio.
    punti: parseNumero(punti) ?? 0,
    codiceFiscale: codiceFiscale || null,
    privacyFirmata: parseDataIso(privacyFirmata) ?? null,
    avvisiWhatsapp: avvisiWhatsapp ? /^s/i.test(avvisiWhatsapp.trim()) : null,
  };
}

function toRow(c: ClientRecord): string[] {
  return [
    c.nome,
    c.telefono ?? "",
    c.ultimoContratto ?? "",
    c.ultimoNoleggio ?? "",
    c.cognome ?? "",
    c.nomeProprio ?? "",
    c.sesso ?? "",
    c.indirizzo ?? "",
    c.cap ?? "",
    c.localita ?? "",
    c.provincia ?? "",
    c.cellulare ?? "",
    c.email ?? "",
    c.dataNascita ?? "",
    c.luogoNascita ?? "",
    c.fidelity ?? "",
    c.categoria ?? "",
    String(c.punti),
    c.codiceFiscale ?? "",
    c.privacyFirmata ?? "",
    c.avvisiWhatsapp == null ? "" : c.avvisiWhatsapp ? "Sì" : "No",
  ];
}

async function readClients(): Promise<ClientRecord[]> {
  const rows = await readSheet(TAB);
  return rows.slice(1).filter((row) => row.length > 0 && row[0]).map(toClient);
}

/** Errore da mostrare all'operatore così com'è, con lo stato HTTP giusto (di
 * default 400: una richiesta sbagliata, non un guasto del server). */
export class ClientiError extends Error {
  constructor(
    message: string,
    public status = 400,
    /** Nome del cliente già presente che ha causato il rifiuto, se c'è:
     * l'interfaccia lo usa per proporre di aprire quella scheda. */
    public esistente: string | null = null
  ) {
    super(message);
  }
}

/**
 * Le modifiche all'anagrafica leggono tutta la tab, cambiano una riga e
 * riscrivono: due richieste sovrapposte (un doppio clic, una commessa salvata
 * mentre si corregge un indirizzo) si cancellerebbero a vicenda. Qui si
 * mettono in fila. Vale solo dentro la stessa istanza del server: fra istanze
 * diverse Google Sheets non offre transazioni.
 *
 * L'attesa ha un limite, altrimenti una sola scrittura rimasta appesa
 * bloccherebbe per sempre tutte le successive.
 */
let ultimaScrittura: Promise<unknown> = Promise.resolve();
const ATTESA_MASSIMA_MS = 10_000;

function inFila<T>(operazione: () => Promise<T>): Promise<T> {
  const precedente = ultimaScrittura;
  const turno = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      precedente,
      new Promise((resolve) => {
        timer = setTimeout(resolve, ATTESA_MASSIMA_MS);
      }),
    ]);
    clearTimeout(timer);
    return operazione();
  })();
  ultimaScrittura = turno.catch(() => undefined);
  return turno;
}

async function saveClients(clients: ClientRecord[]): Promise<void> {
  await writeSheet(TAB, [HEADER, ...clients.map(toRow)]);
}

const ETICHETTE: Partial<Record<keyof typeof CAMPI_ANAGRAFICA, string>> = {
  nomeProprio: "nome",
  localita: "comune",
  dataNascita: "data di nascita",
  luogoNascita: "luogo di nascita",
  codiceFiscale: "codice fiscale",
};

const NOME_MAX = 120;

function pulisciNome(nome: unknown): string {
  const v = typeof nome === "string" ? nome.trim().replace(/\s+/g, " ") : "";
  // Almeno una lettera o cifra: il nome finisce nell'indirizzo della scheda,
  // e "." o "/" non porterebbero da nessuna parte.
  if (!/[\p{L}\p{N}]/u.test(v)) throw new ClientiError("Il nome è obbligatorio");
  if (v.length > NOME_MAX) throw new ClientiError(`Il nome è troppo lungo (massimo ${NOME_MAX} caratteri)`);
  return v;
}

/** Tiene solo i campi modificabili, ripuliti. Chi non manda un campo non lo
 * tocca; mandarlo vuoto lo cancella. */
export function pulisciAnagrafica(input: unknown): AnagraficaPatch {
  const patch: AnagraficaPatch = {};
  if (!input || typeof input !== "object") return patch;
  const valori = input as Record<string, unknown>;
  for (const campo of Object.keys(CAMPI_ANAGRAFICA) as (keyof typeof CAMPI_ANAGRAFICA)[]) {
    const v = valori[campo];
    if (v === undefined) continue;
    if (v !== null && typeof v !== "string") throw new ClientiError(`Valore non valido per ${ETICHETTE[campo] ?? campo}`);
    let testo = (v ?? "").trim().replace(/\s+/g, " ");
    if (campo === "codiceFiscale") testo = pulisciCodiceFiscale(testo);
    if (campo === "dataNascita") testo = parseDataIso(testo) ?? testo;
    if (testo.length > CAMPI_ANAGRAFICA[campo]) {
      throw new ClientiError(`Il campo ${ETICHETTE[campo] ?? campo} è troppo lungo (massimo ${CAMPI_ANAGRAFICA[campo]} caratteri)`);
    }
    patch[campo] = testo || null;
  }
  return patch;
}

/**
 * Cliente "segnaposto" con solo nome e CF, usato dalla generazione PDF dei
 * fascicoli plantari nel raro caso in cui il cliente collegato non venga
 * più trovato in anagrafica (es. cancellato per errore dopo la creazione
 * del fascicolo): meglio un PDF con i campi anagrafici vuoti che un errore
 * che impedisce di generarlo del tutto.
 */
export function EMPTY_CLIENT_TEMPLATE(nome: string, codiceFiscale: string | null = null): ClientRecord {
  return {
    nome,
    telefono: null,
    ultimoContratto: null,
    ultimoNoleggio: null,
    cognome: null,
    nomeProprio: null,
    sesso: null,
    indirizzo: null,
    cap: null,
    localita: null,
    provincia: null,
    cellulare: null,
    email: null,
    dataNascita: null,
    luogoNascita: null,
    fidelity: null,
    categoria: null,
    punti: 0,
    codiceFiscale,
    privacyFirmata: null,
    avvisiWhatsapp: null,
  };
}

/** Anagrafica clienti: popolata automaticamente a ogni noleggio, più i campi
 * aggiuntivi importati da CSV o inseriti a mano (vedi importClientsCsv). */
export async function listClients(): Promise<ClientRecord[]> {
  return readClients();
}

/**
 * Crea un nuovo cliente da zero (iscrizione manuale al banco o alla
 * fidelity card): a differenza di upsertClient, qui un nome già esistente è
 * un errore, non un aggiornamento — evita di creare per sbaglio un
 * duplicato quando si intendeva invece cercare il cliente già in anagrafica.
 *
 * I campi oltre al nome sono facoltativi: chi non li passa crea una scheda
 * da completare poi.
 */
export async function createClient(
  input: { nome: string } & AnagraficaPatch
): Promise<{ client: ClientRecord; clients: ClientRecord[] }> {
  const nome = pulisciNome(input.nome);
  const anagrafica = pulisciAnagrafica(input);
  return inFila(async () => {
    const clients = await readClients();
    const idx = findClientIndex(clients, nome);
    if (idx !== -1) {
      throw new ClientiError(`"${clients[idx].nome}" esiste già in anagrafica`, 409, clients[idx].nome);
    }
    const client: ClientRecord = {
      ...EMPTY_CLIENT_TEMPLATE(nome),
      ...anagrafica,
      // Il numero di tessera è assegnato qui, mai digitato dall'operatore:
      // deve restare univoco (vedi counter.ts).
      fidelity: await nextNumeroFidelity(clients.map((c) => c.fidelity)),
    };
    // Una riga in coda, non tutta la tab: non può sovrascrivere quello che
    // un'altra postazione sta salvando nello stesso momento.
    await appendRow(TAB, toRow(client), HEADER);
    return { client, clients: [...clients, client] };
  });
}

/**
 * Aggiorna i campi anagrafici di un cliente GIÀ esistente (es. si scopre il
 * codice fiscale mentre si compila un fascicolo, o si corregge un
 * indirizzo). A differenza di upsertClient (pensato per i noleggi, che
 * aggiorna solo nome/telefono/noleggio) qui il chiamante può correggere
 * qualunque campo anagrafico esplicitamente — usata dal modulo Fascicoli
 * Plantari e dalla scheda cliente.
 *
 * Con `nuovoNome` corregge anche il nome. Il nome è la chiave con cui
 * noleggi/commesse/storico/fascicoli si collegano al cliente: chi chiama deve
 * averlo già propagato (vedi PATCH in api/clienti), qui cambia solo la riga
 * anagrafica.
 */
export async function updateClientAnagrafica(
  nomeAttuale: string,
  patch: AnagraficaPatch,
  nuovoNome?: string
): Promise<ClientRecord> {
  return inFila(async () => {
    const clients = await readClients();
    const idx = trovaOErrore(clients, nomeAttuale);
    const nome = nuovoNome ? verificaNuovoNome(clients, idx, nuovoNome) : clients[idx].nome;
    clients[idx] = { ...clients[idx], ...patch, nome };
    await saveClients(clients);
    return clients[idx];
  });
}

function trovaOErrore(clients: ClientRecord[], nome: string): number {
  const idx = findClientIndex(clients, nome);
  if (idx === -1) throw new ClientiError(`Cliente "${nome}" non trovato: forse è stato rinominato o eliminato da un'altra postazione`, 404);
  return idx;
}

function verificaNuovoNome(clients: ClientRecord[], idx: number, nuovoNome: string): string {
  const nuovo = pulisciNome(nuovoNome);
  if (normalizeName(nuovo) !== normalizeName(clients[idx].nome)) {
    const altro = clients.find((c, i) => i !== idx && normalizeName(c.nome) === normalizeName(nuovo));
    if (altro) throw new ClientiError(`Esiste già un cliente chiamato "${altro.nome}"`, 409, altro.nome);
  }
  return nuovo;
}

/** Controlla che una rinomina sia possibile PRIMA di toccare noleggi e
 * commesse, e restituisce il nome nuovo già ripulito. */
export async function checkRename(nomeAttuale: string, nuovoNome: string): Promise<string> {
  const clients = await readClients();
  return verificaNuovoNome(clients, trovaOErrore(clients, nomeAttuale), nuovoNome);
}

/** Le due schede da unire, controllate: `origine` sparirà, `destinazione`
 * resta. */
function coppiaDaUnire(clients: ClientRecord[], origine: string, destinazione: string): [number, number] {
  const da = trovaOErrore(clients, origine);
  // Con due righe dallo stesso nome la seconda si trova solo escludendo la prima.
  const esatta = clients.findIndex((c, i) => i !== da && c.nome === destinazione);
  const a =
    esatta !== -1 ? esatta : clients.findIndex((c, i) => i !== da && normalizeName(c.nome) === normalizeName(destinazione));
  if (a === -1) throw new ClientiError(`Cliente "${destinazione}" non trovato`, 404);
  const [cfDa, cfA] = [clients[da].codiceFiscale, clients[a].codiceFiscale];
  if (cfDa && cfA && cfDa !== cfA) {
    throw new ClientiError(
      "Le due schede hanno codici fiscali diversi: sembrano due persone diverse. Se una delle due è sbagliata, correggi prima il codice fiscale.",
      409
    );
  }
  return [da, a];
}

export async function checkMerge(origine: string, destinazione: string): Promise<string> {
  const clients = await readClients();
  return clients[coppiaDaUnire(clients, origine, destinazione)[1]].nome;
}

/**
 * Unisce una scheda doppia in un'altra: la destinazione tiene i suoi dati, si
 * completa con quelli che le mancano, somma i punti; la riga di origine
 * sparisce. Come per la rinomina, noleggi/commesse/storico/fascicoli vanno
 * spostati prima, da chi chiama.
 */
export async function mergeClients(origine: string, destinazione: string): Promise<ClientRecord> {
  return inFila(async () => {
    const clients = await readClients();
    const [da, a] = coppiaDaUnire(clients, origine, destinazione);
    const doppia = clients[da];
    const unita: ClientRecord = { ...clients[a] };
    for (const campo of ["fidelity", ...Object.keys(CAMPI_ANAGRAFICA)] as ("fidelity" | keyof AnagraficaPatch)[]) {
      unita[campo] = unita[campo] || doppia[campo];
    }
    // Un secondo numero di telefono non va perso se c'è un posto libero.
    if (!unita.cellulare && doppia.telefono && phoneDigits(doppia.telefono) !== phoneDigits(unita.telefono)) {
      unita.cellulare = doppia.telefono;
    }
    unita.punti += doppia.punti;
    // Vale il foglio firmato per ultimo, con la scelta fatta su quello.
    if ((doppia.privacyFirmata ?? "") > (unita.privacyFirmata ?? "")) {
      unita.privacyFirmata = doppia.privacyFirmata;
      unita.avvisiWhatsapp = doppia.avvisiWhatsapp;
    }
    if ((doppia.ultimoNoleggio ?? "") > (unita.ultimoNoleggio ?? "")) {
      unita.ultimoNoleggio = doppia.ultimoNoleggio;
      unita.ultimoContratto = doppia.ultimoContratto;
    }
    clients[a] = unita;
    clients.splice(da, 1);
    await saveClients(clients);
    return unita;
  });
}

/** Segna (o toglie, con `firmata` null) il foglio privacy firmato. */
export async function segnaPrivacy(nome: string, firmata: unknown, avvisiWhatsapp: unknown): Promise<ClientRecord> {
  if (firmata !== null && (typeof firmata !== "string" || !isIsoDay(firmata) || firmata > todayIso())) {
    throw new ClientiError("Indica il giorno in cui il cliente ha firmato (non nel futuro)");
  }
  return inFila(async () => {
    const clients = await readClients();
    const idx = trovaOErrore(clients, nome);
    clients[idx] = {
      ...clients[idx],
      privacyFirmata: firmata,
      avvisiWhatsapp: firmata ? avvisiWhatsapp === true : null,
    };
    await saveClients(clients);
    return clients[idx];
  });
}

/**
 * Assegna un numero di tessera a un cliente GIÀ in anagrafica che ancora non
 * ne ha uno. Serve perché l'anagrafica si popola anche da sola: chi arriva
 * da un noleggio o dai punti di una commessa esiste già come riga, quindi
 * createClient lo rifiuterebbe come duplicato e non ci sarebbe altro modo
 * di iscriverlo alla fidelity card.
 *
 * Se la tessera c'è già viene restituita invariata, senza consumare un
 * numero nuovo: così un doppio click non genera due tessere.
 */
export async function assignFidelity(
  nome: string
): Promise<{ client: ClientRecord; clients: ClientRecord[] }> {
  return inFila(async () => {
    const clients = await readClients();
    const idx = trovaOErrore(clients, nome);
    if (clients[idx].fidelity) return { client: clients[idx], clients };
    clients[idx] = { ...clients[idx], fidelity: await nextNumeroFidelity(clients.map((c) => c.fidelity)) };
    await saveClients(clients);
    return { client: clients[idx], clients };
  });
}

/**
 * Crea o aggiorna la riga del cliente con i dati più recenti noti (stesso
 * nome, case-insensitive). Chiamata da rentDevice: aggiorna solo i campi che
 * conosce (nome/telefono/noleggio), lasciando intatta l'eventuale anagrafica
 * più ricca già presente (importata da CSV o inserita a mano).
 */
export async function upsertClient(input: {
  nome: string;
  telefono: string | null;
  contratto: string | null;
  dal: string | null;
  /** Dal modulo di noleggio; i campi lasciati vuoti non cancellano nulla. */
  recapito?: Recapito | null;
}): Promise<void> {
  const nome = input.nome.trim().replace(/\s+/g, " ");
  if (!nome) return;
  await inFila(async () => {
    const clients = await readClients();
    const idx = findClientIndex(clients, nome);
    const prev = idx >= 0 ? clients[idx] : EMPTY_CLIENT_TEMPLATE(nome);
    const telefono = input.telefono?.trim() || null;
    // Il numero scritto sul noleggio è spesso il cellulare già in scheda, o
    // lo stesso fisso con gli spazi messi diversamente: in quei casi non deve
    // prendere il posto dell'altro numero.
    const giaNoto =
      telefono != null &&
      [prev.telefono, prev.cellulare].some((t) => t && phoneDigits(t) === phoneDigits(telefono));
    const next: ClientRecord = {
      // Il nome resta quello della scheda: "rossi mario" scritto di fretta al
      // banco non deve sovrascrivere "ROSSI Mario" sistemato in anagrafica.
      ...prev,
      telefono: giaNoto ? prev.telefono : telefono || prev.telefono,
      // Numero nuovo al posto del vecchio: se c'è posto, il vecchio si
      // conserva invece di sparire.
      cellulare: prev.cellulare || (telefono && !giaNoto ? prev.telefono : null),
    };
    const { indirizzo, cap, localita } = input.recapito ?? {};
    if (indirizzo) next.indirizzo = indirizzo;
    if (localita && normalizeName(localita) !== normalizeName(prev.localita ?? "")) {
      // Altra città: CAP e provincia di prima non valgono più.
      next.localita = localita;
      next.cap = null;
      next.provincia = null;
    }
    if (cap) next.cap = cap;
    // Un noleggio registrato in ritardo, con una data passata, non è l'ultimo.
    if (input.dal && input.dal >= (prev.ultimoNoleggio ?? "")) {
      next.ultimoNoleggio = input.dal;
      next.ultimoContratto = input.contratto || prev.ultimoContratto;
    }
    if (idx < 0) {
      await appendRow(TAB, toRow(next), HEADER);
      return;
    }
    if (toRow(next).join("\u0000") === toRow(prev).join("\u0000")) return;
    clients[idx] = next;
    await saveClients(clients);
  });
}

/**
 * Aggiunge (o toglie, con delta negativo) punti fedeltà al saldo di un
 * cliente, creandolo se non esiste ancora in anagrafica (es. committente di
 * una commessa mai noleggiante prima). Il saldo non scende mai sotto zero.
 *
 * Con `creaSeManca: false` (rettifica a mano da una scheda già aperta) un nome
 * che non c'è più è un errore: la pagina è rimasta indietro rispetto a una
 * rinomina, e creare la riga farebbe nascere un doppione.
 */
export async function adjustClientPunti(
  nome: string,
  delta: number,
  { creaSeManca = true }: { creaSeManca?: boolean } = {}
): Promise<ClientRecord[]> {
  const trimmed = nome.trim().replace(/\s+/g, " ");
  if (!trimmed || !delta) return readClients();
  return inFila(async () => {
    const clients = await readClients();
    const idx = findClientIndex(clients, trimmed);
    if (idx < 0) {
      if (!creaSeManca) trovaOErrore(clients, trimmed);
      const nuovo = { ...EMPTY_CLIENT_TEMPLATE(trimmed), punti: Math.max(0, delta) };
      await appendRow(TAB, toRow(nuovo), HEADER);
      return [...clients, nuovo];
    }
    clients[idx] = { ...clients[idx], punti: Math.max(0, clients[idx].punti + delta) };
    await saveClients(clients);
    return clients;
  });
}

/**
 * Rimuove una riga dall'anagrafica (es. cliente creato per errore). Non
 * tocca dispositivi o storico: l'anagrafica è solo una vista di comodo,
 * la fonte di verità di un noleggio in corso resta il dispositivo stesso.
 *
 * Una riga sola: con due schede dal nome equivalente, eliminare il doppione
 * non deve portarsi via anche quella buona.
 */
export async function deleteClient(nome: string): Promise<ClientRecord[]> {
  return inFila(async () => {
    const clients = await readClients();
    clients.splice(trovaOErrore(clients, nome), 1);
    await saveClients(clients);
    return clients;
  });
}

export interface ImportResult {
  nuovi: number;
  aggiornati: number;
  /** Già in anagrafica, il file non aggiunge niente. */
  invariati: number;
  /** Righe senza un nome utilizzabile. */
  scartati: number;
  /** Nomi saltati perché, a parità di nome, tessera/CF/data di nascita dicono
   * che è un'altra persona: mescolarli in una scheda sola farebbe più danni. */
  omonimi: string[];
  colonneIgnorate: string[];
  totale: number;
}

/**
 * Importa/aggiorna l'anagrafica da un export CSV (vedi client-csv.ts per il
 * formato). Abbina i clienti esistenti per nome completo (stesso criterio dei
 * noleggi) o, se il nome qui è stato corretto, per numero di tessera: un
 * cliente già noto viene arricchito, mai duplicato.
 *
 * Con `sovrascrivi` i dati del file vincono su quelli in scheda, altrimenti
 * riempiono solo i campi vuoti. Con `anteprima` non scrive niente: conta e
 * basta, così l'operatore vede cosa sta per succedere.
 */
export async function importClientsCsv(
  csvText: string,
  { anteprima = false, sovrascrivi = false }: { anteprima?: boolean; sovrascrivi?: boolean } = {}
): Promise<ImportResult> {
  const { righe, scartati, colonneIgnorate, errore } = leggiCsvClienti(csvText);
  if (errore) throw new ClientiError(errore);

  const esegui = async (): Promise<ImportResult> => {
    const clients = await readClients();
    // Indice nome → posizione nell'elenco, non una mappa che sostituisce
    // l'elenco: se due righe già presenti hanno nomi uguali a meno di
    // maiuscole, riscrivere il foglio a partire dalla mappa ne cancellerebbe
    // una senza dirlo. Qui l'elenco resta quello letto e si modifica solo la
    // riga corrispondente.
    const perNome = new Map<string, number>();
    const perTessera = new Map<string, number>();
    const indicizza = (c: ClientRecord, i: number) => {
      const chiave = normalizeName(c.nome);
      if (!perNome.has(chiave)) perNome.set(chiave, i);
      if (c.fidelity && !perTessera.has(c.fidelity)) perTessera.set(c.fidelity, i);
    };
    clients.forEach(indicizza);
    const giaPresenti = clients.length;

    /** Tessera con cui ogni cliente è comparso in QUESTO file. */
    const tesseraNelFile = new Map<number, string>();
    const aggiornati = new Set<number>();
    const visti = new Set<number>();
    const omonimi: string[] = [];

    for (const riga of righe) {
      const { nome, fidelity, ...campi } = riga;
      const anagrafica = pulisciAnagrafica(campi);
      const idx = perNome.get(normalizeName(nome)) ?? (fidelity ? perTessera.get(fidelity) : undefined);
      if (idx == null) {
        const nuovo: ClientRecord = { ...EMPTY_CLIENT_TEMPLATE(pulisciNome(nome)), ...anagrafica, fidelity: fidelity || null };
        clients.push(nuovo);
        indicizza(nuovo, clients.length - 1);
        if (fidelity) tesseraNelFile.set(clients.length - 1, fidelity);
        continue;
      }

      const prev = clients[idx];
      const diverso = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b && a !== b);
      if (
        diverso(fidelity, tesseraNelFile.get(idx)) ||
        diverso(anagrafica.codiceFiscale, prev.codiceFiscale) ||
        diverso(parseDataIso(anagrafica.dataNascita), parseDataIso(prev.dataNascita))
      ) {
        omonimi.push(nome);
        continue;
      }
      if (fidelity) tesseraNelFile.set(idx, fidelity);
      visti.add(idx);

      const next: ClientRecord = { ...prev };
      for (const [campo, valore] of Object.entries(anagrafica) as [keyof AnagraficaPatch, string | null][]) {
        if (valore && (sovrascrivi || !prev[campo])) next[campo] = valore;
      }
      // La tessera già assegnata vince sempre su quella del file: se il
      // numero è stato emesso da qui è anche già scritto sulla tessera fisica
      // in mano al cliente.
      next.fidelity = prev.fidelity || fidelity || null;
      if (toRow(next).join("\u0000") !== toRow(prev).join("\u0000")) {
        clients[idx] = next;
        aggiornati.add(idx);
      }
    }

    const nuovi = clients.length - giaPresenti;
    const aggiornatiPrima = [...aggiornati].filter((i) => i < giaPresenti).length;
    if (!anteprima && (nuovi > 0 || aggiornati.size > 0)) await saveClients(clients);
    return {
      nuovi,
      aggiornati: aggiornatiPrima,
      invariati: [...visti].filter((i) => i < giaPresenti).length - aggiornatiPrima,
      scartati,
      omonimi,
      colonneIgnorate,
      totale: clients.length,
    };
  };
  return anteprima ? esegui() : inFila(esegui);
}
