import "server-only";
import { parseNumero } from "./importo";
import { allineaColonne } from "./colonne";
import { readSheet, writeSheet } from "./sheets";
import { appendHistoryEvent, listHistory, type HistoryEvent } from "./history";
import { normalizeName, upsertClient, type Recapito } from "./clients";
import { nextNumeroNoleggio } from "./counter";
import { removeAllDevicePhotos } from "./photos";
import {
  ARCHIVE_LABEL,
  siglaFoto,
  STATUS_LABEL,
  STATUS_OPTIONS,
  type ArchiveStatus,
  type Device,
  type DeviceLeggero,
  type DeviceStatus,
} from "./device-types";
import type { TariffaUnita } from "./tariffe-types";
import { addDaysIso, todayIso } from "./dates";

export type { Device, DeviceStatus, ArchiveStatus } from "./device-types";
export { STATUS_COLOR, STATUS_LABEL, STATUS_OPTIONS, ARCHIVE_LABEL } from "./device-types";

const VALID_STATUSES = STATUS_OPTIONS.map((o) => o.key);

// Ben sotto il limite di 50.000 caratteri per cella di Google Sheets: una
// nota più lunga farebbe fallire l'intero salvataggio del dispositivo.
const MAX_NOTA_LENGTH = 20000;

const TAB = "Dispositivi";
/** Ordine delle colonne in un foglio nuovo. In uno che esiste già valgono le
 * posizioni della SUA intestazione (vedi disposizione). */
const HEADER = [
  "Codice",
  "Categoria",
  "Marca",
  "Modello",
  "Larghezza",
  "Stato",
  "Cliente",
  "Telefono",
  "NumeroNoleggio",
  "Dal",
  "Sanificazione",
  "Nota",
  "Foto",
  "Sottocategoria",
  "AlPrevisto",
  "PrezzoAcquisto",
  "PrezzoVendita",
  "Archiviato",
  "TariffaApplicata",
  "TariffaUnita",
  "DataPrimoNoleggio",
  "CostoConsegna",
  "NotaTariffa",
  "NotaNoleggio",
  "DataInserimento",
  "DataArchiviazione",
];

/** Colonne che un foglio scritto da una versione precedente non ha ancora:
 * se mancano sono nuove, non rinominate a mano. */
const COLONNE_RECENTI = ["DataInserimento", "DataArchiviazione"];

/**
 * Intestazione vera del foglio, completata in fondo con le colonne che le
 * mancano, e posizione in essa di ciascuna colonna di HEADER.
 *
 * Le colonne già presenti non si spostano mai: una riga scritta nel frattempo
 * da un'altra postazione resta valida, e quelle aggiunte a mano nel foglio
 * restano dove sono.
 */
function disposizione(intestazione: string[] | undefined): { intestazione: string[]; posizioni: number[] } {
  const colonne = [...(intestazione ?? [])];
  const nomi = colonne.map((n) => (n ?? "").trim());
  // Nessun nome riconoscibile: resta solo la posizione, come in allineaColonne.
  if (!HEADER.some((n) => nomi.includes(n))) {
    return { intestazione: [...HEADER], posizioni: HEADER.map((_, i) => i) };
  }
  const posizioni = HEADER.map((nome, i) => {
    const pos = nomi.indexOf(nome);
    if (pos !== -1) return pos;
    // Rinominata a mano: stesso criterio di allineaColonne.
    if (nomi[i] && !HEADER.includes(nomi[i]) && !COLONNE_RECENTI.includes(nome)) return i;
    return colonne.push(nome) - 1;
  });
  return { intestazione: colonne, posizioni };
}

/**
 * Errore di una richiesta (codice doppio, data impossibile, stato cambiato
 * nel frattempo), con lo stato HTTP giusto: si distingue così da un guasto
 * vero di Google Sheets, che resta un 500.
 */
export class DeviceError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400
  ) {
    super(message);
    this.name = "DeviceError";
  }
}

const VALID_ARCHIVE_STATUSES = ["venduto", "rottamato"];

// Distingue una cella vuota (null) da uno zero legittimo (es. un accessorio
// omaggio a prezzo 0): `Number(v) || null` confonderebbe i due casi.
// parseNumero regge anche le cifre scritte a mano con la virgola.
const numOrNull = parseNumero;

/** Stato scritto anche a mano nel foglio ("Disponibile", "Da pulire"). */
function parseStato(v: string | undefined): DeviceStatus {
  const chiave = (v ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  return (VALID_STATUSES as string[]).includes(chiave) ? (chiave as DeviceStatus) : "da_verificare";
}

/** Data del foglio in ISO: una cella compilata a mano è facile che sia
 * "5/3/2026", che nessun confronto fra date saprebbe leggere. Quello che non
 * si riconosce resta com'è, per non perderlo alla prossima riscrittura. */
function parseData(v: string | undefined): string | null {
  const testo = (v ?? "").trim();
  if (!testo) return null;
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(testo);
  if (!m) return testo;
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return dataValida(iso) ? iso : testo;
}

function dataValida(iso: string): boolean {
  if (!/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(iso)) return false;
  const t = Date.parse(`${iso}T00:00:00Z`);
  // Il giro di ritorno scarta il 31 febbraio, che Date farebbe slittare a marzo.
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso;
}

/** Una data, anche scritta a modo suo ("2025", "03/2024", con l'orario). */
function sembraData(v: string): boolean {
  const testo = v.trim();
  return /^\d{4}-\d{2}-\d{2}/.test(testo) || /^\d{1,4}([/. -]\d{1,4}){0,2}$/.test(testo);
}

/** `row` nell'ordine di HEADER (vedi allineaColonne). */
function toDevice(row: string[]): Device {
  const [
    codice,
    categoria,
    marca,
    modello,
    larghezza,
    stato,
    cliente,
    telefono,
    contratto,
    dal,
    sanificazione,
    nota,
    foto,
    sottocategoria,
    alPrevisto,
    prezzoAcquisto,
    prezzoVendita,
    archiviato,
    tariffaApplicata,
    tariffaUnita,
    dataPrimoNoleggio,
    costoConsegna,
    notaTariffa,
    notaNoleggio,
    dataInserimento,
    dataArchiviazione,
  ] = row;

  // Una versione passata leggeva le colonne per posizione e può aver salvato
  // la nota del noleggio al posto della data di inserimento: si rimette al
  // suo posto, e la prossima scrittura corregge anche il foglio.
  const notaSpostata = !notaNoleggio?.trim() && !!dataInserimento?.trim() && !sembraData(dataInserimento);

  return {
    codice: codice ?? "",
    categoria: categoria ?? "",
    marca: marca ?? "",
    modello: modello ?? "",
    larghezza: numOrNull(larghezza),
    stato: parseStato(stato),
    cliente: cliente || null,
    telefono: telefono || null,
    contratto: contratto || null,
    dal: parseData(dal),
    sanificazione: parseData(sanificazione),
    nota: nota || null,
    foto: foto || null,
    sottocategoria: sottocategoria || null,
    alPrevisto: parseData(alPrevisto),
    prezzoAcquisto: numOrNull(prezzoAcquisto),
    prezzoVendita: numOrNull(prezzoVendita),
    archiviato: VALID_ARCHIVE_STATUSES.includes(archiviato) ? (archiviato as ArchiveStatus) : null,
    tariffaApplicata: numOrNull(tariffaApplicata),
    tariffaUnita: tariffaUnita === "settimana" ? "settimana" : tariffaUnita === "giorno" ? "giorno" : null,
    dataPrimoNoleggio: parseData(dataPrimoNoleggio),
    costoConsegna: numOrNull(costoConsegna),
    notaTariffa: notaTariffa || null,
    dataInserimento: notaSpostata ? null : parseData(dataInserimento),
    dataArchiviazione: parseData(dataArchiviazione),
    notaNoleggio: (notaSpostata ? dataInserimento : notaNoleggio) || null,
  };
}

function toRow(d: Device): string[] {
  return [
    d.codice,
    d.categoria,
    d.marca,
    d.modello,
    d.larghezza != null ? String(d.larghezza) : "",
    d.stato,
    d.cliente ?? "",
    d.telefono ?? "",
    d.contratto ?? "",
    d.dal ?? "",
    d.sanificazione ?? "",
    d.nota ?? "",
    d.foto ?? "",
    d.sottocategoria ?? "",
    d.alPrevisto ?? "",
    d.prezzoAcquisto != null ? String(d.prezzoAcquisto) : "",
    d.prezzoVendita != null ? String(d.prezzoVendita) : "",
    d.archiviato ?? "",
    d.tariffaApplicata != null ? String(d.tariffaApplicata) : "",
    d.tariffaUnita ?? "",
    d.dataPrimoNoleggio ?? "",
    d.costoConsegna != null ? String(d.costoConsegna) : "",
    d.notaTariffa ?? "",
    d.notaNoleggio ?? "",
    d.dataInserimento ?? "",
    d.dataArchiviazione ?? "",
  ];
}

export async function listDevices(): Promise<Device[]> {
  const rows = await readSheet(TAB);
  // Completata, così una colonna aggiunta a mano non passa per una che
  // questo foglio non ha ancora.
  const { intestazione } = disposizione(rows[0]);
  return rows
    .slice(1) // salta l'intestazione
    .map((row) => toDevice(allineaColonne(intestazione, HEADER, row)))
    .filter((d) => d.codice);
}

/** L'elenco senza le immagini (vedi siglaFoto); `conFotoDi` tiene quella di
 * un solo dispositivo, per la risposta a un caricamento appena fatto. */
export function senzaFoto(devices: Device[], conFotoDi?: string): DeviceLeggero[] {
  return devices.map((d) =>
    d.codice === conFotoDi ? d : { ...d, foto: null, siglaFoto: siglaFoto(d.foto) }
  );
}

// Ogni modifica rilegge e riscrive l'intera tab: due modifiche sovrapposte
// si cancellerebbero a vicenda anche su ausili diversi. Questa coda le mette
// in fila dentro la stessa istanza del server. Fra istanze diverse Google
// Sheets non offre blocchi: il rischio lì resta, ma dura solo il tempo di una
// lettura e di una scrittura.
let coda: Promise<unknown> = Promise.resolve();
const ATTESA_MASSIMA_MS = 20_000;

function inFila<T>(lavoro: () => Promise<T>): Promise<T> {
  // Una scrittura rimasta appesa non deve bloccare per sempre le successive.
  const turno = Promise.race([
    coda.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, ATTESA_MASSIMA_MS)),
  ]);
  const esito = turno.then(lavoro);
  coda = esito.catch(() => undefined);
  return esito;
}

/**
 * Riscrive la tab nella disposizione che ha già il foglio, conservando ciò
 * che il gestionale non conosce: le colonne in più e le righe aggiunte a mano
 * ancora senza codice.
 */
async function scriviDispositivi(devices: Device[]): Promise<void> {
  const [attuale, ...righe] = await readSheet(TAB);
  const { intestazione, posizioni } = disposizione(attuale);
  const colonnaCodice = posizioni[0];

  const esistenti = new Map<string, string[][]>();
  const senzaCodice: string[][] = [];
  for (const riga of righe) {
    const codice = riga[colonnaCodice];
    if (codice) esistenti.set(codice, [...(esistenti.get(codice) ?? []), riga]);
    else if (riga.some((cella) => cella)) senzaCodice.push(riga);
  }

  const nuove = devices.map((d) => {
    const precedente = esistenti.get(d.codice)?.shift();
    const riga = intestazione.map((_, i) => precedente?.[i] ?? "");
    toRow(d).forEach((valore, i) => {
      riga[posizioni[i]] = valore;
    });
    return riga;
  });
  await writeSheet(TAB, [intestazione, ...nuove, ...senzaCodice]);
}

/**
 * Sostituisce l'intero magazzino con `devices`. Chi parte da quanto è già
 * salvato deve usare `modificaDispositivi`: fra una lettura e questa
 * scrittura potrebbe inserirsi un'altra modifica, che andrebbe persa.
 */
export function saveAllDevices(devices: Device[]): Promise<void> {
  return inFila(() => scriviDispositivi(devices));
}

/**
 * Legge il magazzino, applica `modifica` e salva l'elenco che restituisce
 * (null = niente da salvare), senza che altre modifiche si infilino in mezzo.
 * Dentro `modifica` non si chiamano altre funzioni che scrivono questa tab:
 * resterebbero in coda dietro a sé stesse.
 */
export function modificaDispositivi(modifica: (devices: Device[]) => Promise<Device[] | null>): Promise<Device[]> {
  return inFila(async () => {
    const attuali = await listDevices();
    const nuovi = await modifica(attuali);
    if (!nuovi) return attuali;
    await scriviDispositivi(nuovi);
    return nuovi;
  });
}

/**
 * Registra nello Storico un'operazione GIÀ salvata sull'ausilio. In
 * quest'ordine, un secondo clic o una seconda postazione si fermano sul
 * controllo dello stato e non lasciano eventi doppi. Se lo Storico non
 * risponde, l'errore riporta i dati: dopo un rientro non sono più altrove.
 */
async function registraEvento(evento: HistoryEvent): Promise<void> {
  try {
    await appendHistoryEvent(evento);
  } catch (err) {
    console.error("Storico non aggiornato", evento.codice, evento.evento, err instanceof Error ? err.message : "");
    const dati = [evento.evento, evento.data, evento.cliente, evento.contratto && `n. ${evento.contratto}`];
    throw new Error(
      `L'operazione su ${evento.codice} è stata salvata, non ripeterla. Non è però stata scritta nello Storico: annota "${dati.filter(Boolean).join(", ")}" e aggiungila nel foglio.`
    );
  }
}

function findOrThrow(devices: Device[], codice: string): { idx: number; device: Device } {
  const idx = devices.findIndex((d) => d.codice === codice);
  if (idx < 0) {
    throw new DeviceError(`Dispositivo ${codice} non trovato: potrebbe essere stato eliminato. Ricarica la pagina.`, 404);
  }
  return { idx, device: devices[idx] };
}

/** Le operazioni sul noleggio non valgono per ciò che è uscito dal magazzino. */
function findAttivoOrThrow(devices: Device[], codice: string): { idx: number; device: Device } {
  const trovato = findOrThrow(devices, codice);
  if (trovato.device.archiviato) {
    throw new DeviceError(
      `${codice} è archiviato come ${ARCHIVE_LABEL[trovato.device.archiviato].toLowerCase()}: ripristinalo in magazzino prima di usarlo.`,
        409
    );
  }
  return trovato;
}

const MAX_IMPORTO = 1_000_000;

export function leggiTesto(v: unknown, campo: string, max: number): string {
  if (v == null) return "";
  if (typeof v !== "string") throw new DeviceError(`${campo}: valore non valido.`);
  const testo = v.trim();
  if (testo.length > max) throw new DeviceError(`${campo}: massimo ${max} caratteri.`);
  return testo;
}

export function leggiNumero(v: unknown, campo: string, max = MAX_IMPORTO): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? parseNumero(v) : null;
  if (n == null || !Number.isFinite(n) || n < 0 || n > max) {
    throw new DeviceError(`${campo}: scrivi un numero valido, senza segno meno.`);
  }
  return Math.round(n * 100) / 100;
}

export function leggiData(v: unknown, campo: string): string | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !dataValida(v)) throw new DeviceError(`${campo}: data non valida.`);
  return v;
}

/** Campi che si modificano dalla scheda, ciascuno con il suo controllo.
 * Tutto il resto (cliente, tariffa, foto, archiviazione, date di sistema) lo
 * scrivono solo le operazioni dedicate. */
const CAMPI_SCHEDA = {
  categoria: (v: unknown) => leggiTesto(v, "Categoria", 100),
  sottocategoria: (v: unknown) => leggiTesto(v, "Sottocategoria", 100) || null,
  marca: (v: unknown) => leggiTesto(v, "Marca", 120),
  modello: (v: unknown) => leggiTesto(v, "Modello", 200),
  larghezza: (v: unknown) => leggiNumero(v, "Larghezza seduta", 500),
  sanificazione: (v: unknown) => leggiData(v, "Ultima sanificazione"),
  nota: (v: unknown) => leggiTesto(v, "Nota", MAX_NOTA_LENGTH) || null,
  prezzoAcquisto: (v: unknown) => leggiNumero(v, "Prezzo di acquisto"),
  prezzoVendita: (v: unknown) => leggiNumero(v, "Prezzo di vendita"),
  dataPrimoNoleggio: (v: unknown) => leggiData(v, "Data primo noleggio"),
} satisfies Partial<Record<keyof Device, (v: unknown) => unknown>>;

/** Applica i soli campi presenti in `input` e diversi da quelli salvati: un
 * vecchio valore strano già nel foglio non deve impedire di correggere altro. */
function applicaCampi(device: Device, input: Record<string, unknown>): Device {
  const out: Record<string, unknown> = { ...device };
  for (const [campo, leggi] of Object.entries(CAMPI_SCHEDA)) {
    if (!(campo in input)) continue;
    if ((input[campo] ?? "") === (out[campo] ?? "")) continue;
    out[campo] = leggi(input[campo]);
  }
  return out as unknown as Device;
}

const NUOVO: Device = {
  codice: "",
  categoria: "",
  sottocategoria: null,
  marca: "",
  modello: "",
  larghezza: null,
  stato: "disponibile",
  cliente: null,
  telefono: null,
  contratto: null,
  dal: null,
  alPrevisto: null,
  tariffaApplicata: null,
  tariffaUnita: null,
  costoConsegna: null,
  notaTariffa: null,
  sanificazione: null,
  nota: null,
  notaNoleggio: null,
  foto: null,
  prezzoAcquisto: null,
  prezzoVendita: null,
  archiviato: null,
  dataPrimoNoleggio: null,
  dataInserimento: null,
  dataArchiviazione: null,
};

/** Aggiunge una scheda. Rifiuta un codice già usato, anche se scritto con
 * maiuscole diverse: prima la seconda sostituiva in silenzio la prima. */
export async function createDevice(input: Record<string, unknown>): Promise<Device[]> {
  const codice = leggiTesto(input.codice, "Codice", 40);
  if (!codice) throw new DeviceError("Codice obbligatorio");
  // Il codice finisce negli indirizzi delle pagine e nei nomi dei PDF.
  if (/[/\\?#%<>:"|*\u0000-\u001f]/.test(codice) || /^\.+$/.test(codice)) {
    throw new DeviceError("Il codice può contenere lettere, numeri, spazi, punti e trattini, ma non simboli come / \\ ? # %.");
  }
  const stato = input.stato == null ? "disponibile" : input.stato;
  if (stato === "noleggiato" || !(VALID_STATUSES as unknown[]).includes(stato)) {
    throw new DeviceError("Stato iniziale non valido: il noleggio si registra dopo, dalla scheda.");
  }
  const nuovo = applicaCampi(
    { ...NUOVO, codice, stato: stato as DeviceStatus, dataInserimento: todayIso() },
    input
  );
  if (!nuovo.categoria) throw new DeviceError("Scegli la categoria");
  return modificaDispositivi(async (devices) => {
    const doppio = devices.find((d) => d.codice.trim().toLowerCase() === codice.toLowerCase());
    if (doppio) {
      throw new DeviceError(
        `Il codice ${doppio.codice} è già usato da ${[doppio.marca, doppio.modello].filter(Boolean).join(" ") || doppio.categoria}${doppio.archiviato ? " (archiviato)" : ""}: scegline un altro.`,
        409
      );
    }
    return [...devices, nuovo];
  });
}

/**
 * Modifica una scheda esistente partendo SEMPRE da quanto è salvato.
 *
 * Prima si scriveva così com'era la scheda ricevuta dal browser: chi l'aveva
 * aperta da un po' e correggeva una nota riportava indietro anche tutto il
 * resto, cancellando un noleggio registrato nel frattempo da un'altra
 * postazione (e, dopo un noleggio confermato dalla scheda stessa, la tariffa
 * concordata). Ora contano solo i campi che la scheda può cambiare.
 */
export async function updateDevice(codice: string, input: Record<string, unknown>): Promise<Device[]> {
  return modificaDispositivi(async (devices) => {
    const { idx, device } = findOrThrow(devices, codice);
    const nuovo = applicaCampi(device, input);
    if (!nuovo.categoria && device.categoria) throw new DeviceError("Scegli la categoria");

    if ("stato" in input && input.stato !== device.stato) {
      const stato = input.stato;
      if (!(VALID_STATUSES as unknown[]).includes(stato)) throw new DeviceError("Stato non valido.");
      if (stato === "noleggiato") {
        throw new DeviceError(`Per noleggiare ${codice} usa "Noleggia": servono i dati del cliente.`, 409);
      }
      // "Noleggiato" e "da pulire" si lasciano solo con le operazioni
      // dedicate, che scrivono anche cliente e storico. Se la scheda arriva
      // con un altro stato vuol dire che era aperta da prima.
      if (device.stato === "noleggiato" || device.stato === "da_pulire") {
        throw new DeviceError(
          `Nel frattempo ${codice} è passato a "${STATUS_LABEL[device.stato]}": ricarica la pagina prima di modificarlo.`,
          409
        );
      }
      nuovo.stato = stato as DeviceStatus;
    }

    // La data di rientro esiste solo durante un noleggio.
    if ("alPrevisto" in input && device.stato === "noleggiato" && (input.alPrevisto || null) !== device.alPrevisto) {
      const alPrevisto = leggiData(input.alPrevisto, "Rientro previsto");
      if (alPrevisto && device.dal && alPrevisto < device.dal) {
        throw new DeviceError("Il rientro previsto non può essere prima dell'inizio del noleggio.");
      }
      nuovo.alPrevisto = alPrevisto;
    }

    if (JSON.stringify(nuovo) === JSON.stringify(device)) return null;
    devices[idx] = nuovo;
    return devices;
  });
}

/** Vero se esiste una scheda con questo codice. */
export async function deviceExists(codice: string): Promise<boolean> {
  return (await listDevices()).some((d) => d.codice === codice);
}

/** Quanti ausili (archiviati inclusi, come per il controllo analogo sulle
 * categorie) usano oggi questa coppia categoria/sottocategoria: serve a
 * impedire di eliminare una sottocategoria ancora in uso. */
export async function countDevicesBySottocategoria(categoria: string, nome: string): Promise<number> {
  const devices = await listDevices();
  const cat = categoria.trim().toLowerCase();
  const sub = nome.trim().toLowerCase();
  return devices.filter(
    (d) => d.categoria.trim().toLowerCase() === cat && (d.sottocategoria ?? "").trim().toLowerCase() === sub
  ).length;
}

/** Rinomina una sottocategoria su tutti gli ausili che la usano, quando la
 * si rinomina da Impostazioni → Categorie (vedi renameSottocategoria in
 * sottocategorie.ts, che rinomina solo la voce dell'elenco). Ritorna
 * quanti ausili sono stati aggiornati. */
export async function renameDeviceSottocategoria(
  categoria: string,
  vecchioNome: string,
  nuovoNome: string
): Promise<number> {
  const cat = categoria.trim().toLowerCase();
  const sub = vecchioNome.trim().toLowerCase();
  let count = 0;
  await modificaDispositivi(async (devices) => {
    for (const d of devices) {
      if (d.categoria.trim().toLowerCase() === cat && (d.sottocategoria ?? "").trim().toLowerCase() === sub) {
        d.sottocategoria = nuovoNome.trim();
        count++;
      }
    }
    return count > 0 ? devices : null;
  });
  return count;
}

/** Corregge il nome cliente sui noleggi in corso, quando il nome viene
 * rinominato in anagrafica (vedi renameClient in clients.ts). I noleggi già
 * conclusi non hanno più `cliente` valorizzato (returnDevice lo azzera),
 * quindi qui c'è al più un dispositivo da correggere. */
export async function renameDeviceClienti(nomeAttuale: string, nuovoNome: string): Promise<number> {
  const target = normalizeName(nomeAttuale);
  let count = 0;
  await modificaDispositivi(async (devices) => {
    for (const d of devices) {
      if (d.cliente && normalizeName(d.cliente) === target) {
        d.cliente = nuovoNome;
        count++;
      }
    }
    return count > 0 ? devices : null;
  });
  return count;
}

export async function setDevicePhoto(codice: string, foto: string | null): Promise<Device[]> {
  return modificaDispositivi(async (devices) => {
    const { idx } = findOrThrow(devices, codice);
    devices[idx] = { ...devices[idx], foto };
    return devices;
  });
}

export async function deleteDevice(codice: string): Promise<Device[]> {
  const remaining = await modificaDispositivi(async (devices) => {
    const { device } = findOrThrow(devices, codice);
    // Eliminarlo ora farebbe sparire chi ce l'ha in casa e fino a quando.
    if (device.stato === "noleggiato") {
      throw new DeviceError(`${codice} è attualmente noleggiato: segna prima il rientro.`, 409);
    }
    return devices.filter((d) => d.codice !== codice);
  });
  try {
    // Pulizia della galleria: informativa, non deve far fallire un'eliminazione
    // già andata a buon fine se la scrittura sul foglio Foto si inceppa.
    await removeAllDevicePhotos(codice);
  } catch {
    // best-effort
  }
  return remaining;
}

export interface RentDeviceInput {
  cliente: string;
  telefono: string | null;
  /** Va nell'anagrafica del cliente, non sulla riga dell'ausilio. */
  recapito: Recapito;
  dal: string | null;
  /** Data di rientro prevista, ISO yyyy-mm-dd. Non più un campo del form di
   * noleggio (l'operatore non la vede né la sceglie): se assente, rentDevice
   * la calcola da sé (dal + 30 giorni) solo per alimentare "Da tenere
   * d'occhio" — resta comunque modificabile in un secondo momento dalla
   * scheda del dispositivo noleggiato. */
  alPrevisto: string | null;
  /** Tariffa per questo specifico noleggio: prefillata dal tariffario in
   * base a categoria/sottocategoria, ma l'operatore può cambiarla (es. uno
   * sconto) prima di confermare. */
  tariffaApplicata: number | null;
  tariffaUnita: TariffaUnita | null;
  /** Tariffa di consegna e ritiro per questo specifico noleggio: prefillata
   * dal tariffario come tariffaApplicata, modificabile allo stesso modo. */
  costoConsegna: number | null;
  /** Nota accessoria della tariffa (testo libero, non un importo): copiata
   * dal tariffario per essere mostrata sul verbale, mai calcolata. */
  notaTariffa: string | null;
  /** Nota libera di questo noleggio (es. "consegna al piano 3"): azzerata al
   * rientro, a differenza della nota fissa di magazzino. */
  notaNoleggio: string | null;
}

/**
 * disponibile → noleggiato: assegna il dispositivo a un cliente.
 *
 * Il numero di noleggio (campo "contratto") non è più digitato
 * dall'operatore: viene generato qui, progressivo e condiviso da tutti i
 * dispositivi (vedi counter.ts), così da avere un solo numero univoco per
 * ogni noleggio invece di quello che l'operatore ricordava di scrivere.
 */
export async function rentDevice(codice: string, input: RentDeviceInput): Promise<Device[]> {
  let contratto = "";
  const dal = input.dal || todayIso();
  let noleggiato: Device | undefined;
  const salvati = await modificaDispositivi(async (devices) => {
    const { idx, device } = findAttivoOrThrow(devices, codice);
    // Controllo dello stato di partenza sul server, non solo nell'interfaccia:
    // due operatori con la pagina aperta da prima vedrebbero entrambi il
    // pulsante "Noleggia" sullo stesso ausilio, e il secondo sovrascriverebbe
    // in silenzio il cliente del primo.
    if (device.stato !== "disponibile") {
      throw new DeviceError(
        `${codice} non è disponibile (stato attuale: ${STATUS_LABEL[device.stato]}). Ricarica la pagina prima di noleggiarlo.`,
        409
      );
    }
    // Stesso limite della nota di scheda: senza, una nota troppo lunga fa
    // fallire il salvataggio del magazzino DOPO che lo storico ha già
    // registrato il noleggio (vedi commento lì sotto), lasciando lo stato del
    // dispositivo disallineato da quanto lo storico racconta.
    if ((input.notaTariffa?.length ?? 0) > MAX_NOTA_LENGTH || (input.notaNoleggio?.length ?? 0) > MAX_NOTA_LENGTH) {
      throw new DeviceError(`La nota supera i ${MAX_NOTA_LENGTH} caratteri: abbreviala prima di salvare.`);
    }
    // Anche i numeri dei noleggi già chiusi: quelli importati da file possono
    // essere più avanti del contatore, e al rientro spariscono dal magazzino.
    const storico = await listHistory();
    contratto = await nextNumeroNoleggio([...devices, ...storico].map((x) => x.contratto));
    devices[idx] = {
      ...devices[idx],
      stato: "noleggiato",
      cliente: input.cliente,
      telefono: input.telefono,
      contratto,
      dal,
      // Non più scelta dall'operatore: calcolata in automatico, serve solo ad
      // alimentare "Da tenere d'occhio" (vedi watchlist.ts).
      alPrevisto: input.alPrevisto || addDaysIso(dal, 30),
      tariffaApplicata: input.tariffaApplicata,
      tariffaUnita: input.tariffaUnita,
      costoConsegna: input.costoConsegna,
      notaTariffa: input.notaTariffa,
      notaNoleggio: input.notaNoleggio,
    };
    noleggiato = devices[idx];
    return devices;
  });
  try {
    // Anagrafica clienti: informativa, non deve far fallire (né far
    // ripetere all'operatore, duplicando lo storico) un noleggio già
    // registrato con successo.
    await upsertClient({
      nome: input.cliente,
      telefono: input.telefono,
      contratto,
      dal,
      recapito: input.recapito,
    });
  } catch {
    // best-effort
  }
  await registraEvento({
    data: dal,
    codice,
    evento: "noleggio",
    cliente: input.cliente,
    telefono: input.telefono,
    contratto,
    nota: null,
    categoria: noleggiato?.categoria ?? null,
    marca: noleggiato?.marca ?? null,
    modello: noleggiato?.modello ?? null,
  });
  return salvati;
}

/** noleggiato → da_pulire: il dispositivo è rientrato, in attesa di sanificazione. */
export async function returnDevice(codice: string): Promise<Device[]> {
  let evento: HistoryEvent | undefined;
  const salvati = await modificaDispositivi(async (devices) => {
    const { idx, device } = findAttivoOrThrow(devices, codice);
    // Vedi rentDevice: senza questo, un doppio click da due postazioni
    // scriveva due eventi di restituzione, il secondo con cliente vuoto.
    if (device.stato !== "noleggiato") {
      throw new DeviceError(
        `${codice} non risulta noleggiato: non può essere segnato come rientrato. Ricarica la pagina per vedere la situazione aggiornata.`,
        409
      );
    }
    const previousCliente = device.cliente;
    const previousTelefono = device.telefono;
    const previousContratto = device.contratto;
    devices[idx] = {
      ...device,
      stato: "da_pulire",
      cliente: null,
      telefono: null,
      contratto: null,
      dal: null,
      alPrevisto: null,
      tariffaApplicata: null,
      tariffaUnita: null,
      costoConsegna: null,
      notaTariffa: null,
      notaNoleggio: null,
    };
    evento = {
      data: todayIso(),
      codice,
      evento: "restituzione",
      cliente: previousCliente,
      telefono: previousTelefono,
      contratto: previousContratto,
      nota: null,
      categoria: device.categoria,
      marca: device.marca,
      modello: device.modello,
    };
    return devices;
  });
  if (evento) await registraEvento(evento);
  return salvati;
}

/** da_pulire → disponibile: sanificazione/pulizia completata. */
export async function sanitizeDevice(codice: string): Promise<Device[]> {
  let evento: HistoryEvent | undefined;
  const salvati = await modificaDispositivi(async (devices) => {
    const { idx, device } = findAttivoOrThrow(devices, codice);
    // Vedi rentDevice/returnDevice: senza questo controllo, un click tardivo
    // su una scheda rimasta aperta potrebbe riportare a "disponibile" un
    // ausilio nel frattempo già noleggiato altrove.
    if (device.stato !== "da_pulire") {
      throw new DeviceError(
        `${codice} non risulta in attesa di sanificazione. Ricarica la pagina per vedere la situazione aggiornata.`,
        409
      );
    }
    const sanificazione = todayIso();
    devices[idx] = {
      ...devices[idx],
      stato: "disponibile",
      sanificazione,
    };
    evento = {
      data: sanificazione,
      codice,
      evento: "sanificazione",
      cliente: null,
      telefono: null,
      contratto: null,
      nota: null,
      categoria: devices[idx].categoria,
      marca: devices[idx].marca,
      modello: devices[idx].modello,
    };
    return devices;
  });
  if (evento) await registraEvento(evento);
  return salvati;
}

/** da_verificare → disponibile: controllo fisico completato con esito positivo. */
export async function verifyDevice(codice: string): Promise<Device[]> {
  let evento: HistoryEvent | undefined;
  const salvati = await modificaDispositivi(async (devices) => {
    const { idx, device } = findAttivoOrThrow(devices, codice);
    // Come per le altre azioni di ciclo vita, il controllo è anche sul server:
    // una scheda rimasta aperta non può riportare disponibile un ausilio il cui
    // stato nel frattempo è stato cambiato da un'altra postazione.
    if (device.stato !== "da_verificare") {
      throw new DeviceError(
        `${codice} non risulta più da verificare. Ricarica la pagina per vedere la situazione aggiornata.`,
        409
      );
    }
    // Un noleggio messo "da verificare" (vedi importazione da file) conserva i
    // suoi dati finché non si è controllato: verificato vuol dire che l'ausilio
    // è qui, e il cliente di prima non deve restargli attaccato.
    devices[idx] = {
      ...device,
      stato: "disponibile",
      cliente: null,
      telefono: null,
      contratto: null,
      dal: null,
      alPrevisto: null,
      tariffaApplicata: null,
      tariffaUnita: null,
      costoConsegna: null,
      notaTariffa: null,
      notaNoleggio: null,
    };
    evento = {
      data: todayIso(),
      codice,
      evento: "verifica",
      cliente: null,
      telefono: null,
      contratto: null,
      nota: "Controllo completato: dispositivo disponibile",
      categoria: device.categoria,
      marca: device.marca,
      modello: device.modello,
    };
    return devices;
  });
  if (evento) await registraEvento(evento);
  return salvati;
}

/**
 * Segna un dispositivo come venduto o rottamato SENZA eliminarlo: resta in
 * magazzino (nascosto dalle viste normali, vedi AdminDevicesClient/
 * SearchClient) insieme a tutto il suo storico noleggi, invece di sparire
 * come farebbe "Elimina dispositivo". Un flag separato dallo stato normale
 * (non un valore dentro DeviceStatus, vedi ArchiveStatus in device-types.ts),
 * così i controlli già esistenti su "stato" non devono imparare a ignorarlo.
 */
export async function archiveDevice(codice: string, tipo: ArchiveStatus): Promise<Device[]> {
  return modificaDispositivi(async (devices) => {
    const { idx, device } = findAttivoOrThrow(devices, codice);
    if (device.stato === "noleggiato") {
      throw new DeviceError(`${codice} è attualmente noleggiato: segna prima il rientro.`, 409);
    }
    const breadcrumb = `Archiviato come ${tipo} il ${todayIso().split("-").reverse().join("/")}.`;
    const notaCombinata = device.nota ? `${device.nota}\n${breadcrumb}` : breadcrumb;
    // Come per la scheda: una nota troppo lunga farebbe fallire la riscrittura
    // dell'intero foglio Dispositivi. Qui però l'archiviazione non è
    // un'azione su cui l'operatore sta modificando la nota: invece di
    // bloccarla, tronca la parte più vecchia mantenendo il breadcrumb.
    const nota =
      notaCombinata.length > MAX_NOTA_LENGTH
        ? `…${notaCombinata.slice(-(MAX_NOTA_LENGTH - 1))}`
        : notaCombinata;
    devices[idx] = {
      ...device,
      archiviato: tipo,
      nota,
      dataArchiviazione: todayIso(),
    };
    return devices;
  });
}

/** Riporta un dispositivo archiviato in magazzino attivo. */
export async function unarchiveDevice(codice: string): Promise<Device[]> {
  return modificaDispositivi(async (devices) => {
    const { idx, device } = findOrThrow(devices, codice);
    devices[idx] = { ...device, archiviato: null, dataArchiviazione: null };
    return devices;
  });
}
