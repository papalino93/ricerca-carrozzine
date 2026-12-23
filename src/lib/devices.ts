import "server-only";
import { parseNumero } from "./importo";
import { allineaColonne } from "./colonne";
import { readSheet, writeSheet } from "./sheets";
import { appendHistoryEvent } from "./history";
import { normalizeName, upsertClient } from "./clients";
import { nextNumeroNoleggio } from "./counter";
import { removeAllDevicePhotos } from "./photos";
import { STATUS_LABEL, STATUS_OPTIONS, type ArchiveStatus, type Device, type DeviceStatus } from "./device-types";
import type { TariffaUnita } from "./tariffe-types";
import { addDaysIso, todayIso } from "./dates";

export type { Device, DeviceStatus, ArchiveStatus } from "./device-types";
export { STATUS_COLOR, STATUS_LABEL, STATUS_OPTIONS, ARCHIVE_LABEL } from "./device-types";

const VALID_STATUSES = STATUS_OPTIONS.map((o) => o.key);

// Ben sotto il limite di 50.000 caratteri per cella di Google Sheets: una
// nota più lunga farebbe fallire l'intero salvataggio del dispositivo.
const MAX_NOTA_LENGTH = 20000;

const TAB = "Dispositivi";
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
  "DataInserimento",
  "DataArchiviazione",
  "NotaNoleggio",
];

const VALID_ARCHIVE_STATUSES = ["venduto", "rottamato"];

// Distingue una cella vuota (null) da uno zero legittimo (es. un accessorio
// omaggio a prezzo 0): `Number(v) || null` confonderebbe i due casi.
// parseNumero regge anche le cifre scritte a mano con la virgola.
const numOrNull = parseNumero;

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
    dataInserimento,
    dataArchiviazione,
    notaNoleggio,
  ] = row;

  return {
    codice: codice ?? "",
    categoria: categoria ?? "",
    marca: marca ?? "",
    modello: modello ?? "",
    larghezza: numOrNull(larghezza),
    stato: (VALID_STATUSES as string[]).includes(stato)
      ? (stato as DeviceStatus)
      : "da_verificare",
    cliente: cliente || null,
    telefono: telefono || null,
    contratto: contratto || null,
    dal: dal || null,
    sanificazione: sanificazione || null,
    nota: nota || null,
    foto: foto || null,
    sottocategoria: sottocategoria || null,
    alPrevisto: alPrevisto || null,
    prezzoAcquisto: numOrNull(prezzoAcquisto),
    prezzoVendita: numOrNull(prezzoVendita),
    archiviato: VALID_ARCHIVE_STATUSES.includes(archiviato) ? (archiviato as ArchiveStatus) : null,
    tariffaApplicata: numOrNull(tariffaApplicata),
    tariffaUnita: tariffaUnita === "settimana" ? "settimana" : tariffaUnita === "giorno" ? "giorno" : null,
    dataPrimoNoleggio: dataPrimoNoleggio || null,
    costoConsegna: numOrNull(costoConsegna),
    notaTariffa: notaTariffa || null,
    dataInserimento: dataInserimento || null,
    dataArchiviazione: dataArchiviazione || null,
    notaNoleggio: notaNoleggio || null,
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
    d.dataInserimento ?? "",
    d.dataArchiviazione ?? "",
    d.notaNoleggio ?? "",
  ];
}

export async function listDevices(): Promise<Device[]> {
  const rows = await readSheet(TAB);
  return rows
    .slice(1) // salta l'intestazione
    .filter((row) => row.length > 0 && row[0])
    .map((row) => toDevice(allineaColonne(rows[0], HEADER, row)));
}

export async function saveAllDevices(devices: Device[]): Promise<void> {
  await writeSheet(TAB, [HEADER, ...devices.map(toRow)]);
}

function findOrThrow(devices: Device[], codice: string): { idx: number; device: Device } {
  const idx = devices.findIndex((d) => d.codice === codice);
  if (idx < 0) throw new Error(`Dispositivo ${codice} non trovato`);
  return { idx, device: devices[idx] };
}

export async function upsertDevice(device: Device): Promise<Device[]> {
  if (!device.codice) throw new Error("Codice obbligatorio");
  if ((device.nota?.length ?? 0) > MAX_NOTA_LENGTH) {
    throw new Error(`La nota supera i ${MAX_NOTA_LENGTH} caratteri: abbreviala prima di salvare.`);
  }
  if (!(VALID_STATUSES as string[]).includes(device.stato)) {
    throw new Error(`Stato "${device.stato}" non valido.`);
  }
  const devices = await listDevices();
  const idx = devices.findIndex((d) => d.codice === device.codice);
  if (idx >= 0) devices[idx] = device;
  else devices.push({ ...device, dataInserimento: device.dataInserimento || todayIso() });
  await saveAllDevices(devices);
  return devices;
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
  const devices = await listDevices();
  const cat = categoria.trim().toLowerCase();
  const sub = vecchioNome.trim().toLowerCase();
  let count = 0;
  for (const d of devices) {
    if (d.categoria.trim().toLowerCase() === cat && (d.sottocategoria ?? "").trim().toLowerCase() === sub) {
      d.sottocategoria = nuovoNome.trim();
      count++;
    }
  }
  if (count > 0) await saveAllDevices(devices);
  return count;
}

/** Corregge il nome cliente sui noleggi in corso, quando il nome viene
 * rinominato in anagrafica (vedi renameClient in clients.ts). I noleggi già
 * conclusi non hanno più `cliente` valorizzato (returnDevice lo azzera),
 * quindi qui c'è al più un dispositivo da correggere. */
export async function renameDeviceClienti(nomeAttuale: string, nuovoNome: string): Promise<number> {
  const devices = await listDevices();
  const target = normalizeName(nomeAttuale);
  let count = 0;
  for (const d of devices) {
    if (d.cliente && normalizeName(d.cliente) === target) {
      d.cliente = nuovoNome;
      count++;
    }
  }
  if (count > 0) await saveAllDevices(devices);
  return count;
}

export async function setDevicePhoto(codice: string, foto: string | null): Promise<Device[]> {
  const devices = await listDevices();
  const { idx } = findOrThrow(devices, codice);
  devices[idx] = { ...devices[idx], foto };
  await saveAllDevices(devices);
  return devices;
}

export async function deleteDevice(codice: string): Promise<Device[]> {
  const devices = await listDevices();
  const remaining = devices.filter((d) => d.codice !== codice);
  if (remaining.length === devices.length) {
    throw new Error(`Dispositivo ${codice} non trovato`);
  }
  await saveAllDevices(remaining);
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
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  // Controllo dello stato di partenza sul server, non solo nell'interfaccia:
  // due operatori con la pagina aperta da prima vedrebbero entrambi il
  // pulsante "Noleggia" sullo stesso ausilio, e il secondo sovrascriverebbe
  // in silenzio il cliente del primo.
  if (device.stato !== "disponibile") {
    throw new Error(
      `${codice} non è disponibile (stato attuale: ${STATUS_LABEL[device.stato]}). Ricarica la pagina prima di noleggiarlo.`
    );
  }
  // Stesso limite già applicato a "nota" in upsertDevice: senza, una nota
  // troppo lunga fa fallire saveAllDevices() più sotto DOPO che lo storico
  // ha già registrato il noleggio (vedi commento lì sotto), lasciando lo
  // stato del dispositivo disallineato da quanto lo storico racconta.
  if ((input.notaTariffa?.length ?? 0) > MAX_NOTA_LENGTH || (input.notaNoleggio?.length ?? 0) > MAX_NOTA_LENGTH) {
    throw new Error(`La nota supera i ${MAX_NOTA_LENGTH} caratteri: abbreviala prima di salvare.`);
  }
  const dal = input.dal || todayIso();
  const contratto = await nextNumeroNoleggio();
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
  // Registra prima lo storico e solo dopo muta il dispositivo: se il
  // salvataggio del dispositivo falisce, resta comunque una traccia che il
  // noleggio è avvenuto (recuperabile a mano), invece del contrario.
  await appendHistoryEvent({
    data: dal,
    codice,
    evento: "noleggio",
    cliente: input.cliente,
    telefono: input.telefono,
    contratto,
    nota: null,
    categoria: device.categoria,
    marca: device.marca,
    modello: device.modello,
  });
  await saveAllDevices(devices);
  try {
    // Anagrafica clienti: informativa, non deve far fallire (né far
    // ripetere all'operatore, duplicando lo storico) un noleggio già
    // registrato con successo.
    await upsertClient({
      nome: input.cliente,
      telefono: input.telefono,
      contratto,
      dal,
    });
  } catch {
    // best-effort
  }
  return devices;
}

/** noleggiato → da_pulire: il dispositivo è rientrato, in attesa di sanificazione. */
export async function returnDevice(codice: string): Promise<Device[]> {
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  // Vedi rentDevice: senza questo, un doppio click da due postazioni
  // scriveva due eventi di restituzione, il secondo con cliente vuoto.
  if (device.stato !== "noleggiato") {
    throw new Error(
      `${codice} non risulta noleggiato: non può essere segnato come rientrato. Ricarica la pagina per vedere la situazione aggiornata.`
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
  await appendHistoryEvent({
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
  });
  await saveAllDevices(devices);
  return devices;
}

/** da_pulire → disponibile: sanificazione/pulizia completata. */
export async function sanitizeDevice(codice: string): Promise<Device[]> {
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  // Vedi rentDevice/returnDevice: senza questo controllo, un click tardivo
  // su una scheda rimasta aperta potrebbe riportare a "disponibile" un
  // ausilio nel frattempo già noleggiato altrove.
  if (device.stato !== "da_pulire") {
    throw new Error(
      `${codice} non risulta in attesa di sanificazione. Ricarica la pagina per vedere la situazione aggiornata.`
    );
  }
  const sanificazione = todayIso();
  devices[idx] = {
    ...devices[idx],
    stato: "disponibile",
    sanificazione,
  };
  await appendHistoryEvent({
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
  });
  await saveAllDevices(devices);
  return devices;
}

/** da_verificare → disponibile: controllo fisico completato con esito positivo. */
export async function verifyDevice(codice: string): Promise<Device[]> {
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  // Come per le altre azioni di ciclo vita, il controllo è anche sul server:
  // una scheda rimasta aperta non può riportare disponibile un ausilio il cui
  // stato nel frattempo è stato cambiato da un'altra postazione.
  if (device.stato !== "da_verificare") {
    throw new Error(
      `${codice} non risulta più da verificare. Ricarica la pagina per vedere la situazione aggiornata.`
    );
  }
  devices[idx] = { ...device, stato: "disponibile" };
  await appendHistoryEvent({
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
  });
  await saveAllDevices(devices);
  return devices;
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
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  if (device.stato === "noleggiato") {
    throw new Error(`${codice} è attualmente noleggiato: segna prima il rientro.`);
  }
  const breadcrumb = `Archiviato come ${tipo} il ${todayIso()}.`;
  const notaCombinata = device.nota ? `${device.nota}\n${breadcrumb}` : breadcrumb;
  // Come upsertDevice: una nota troppo lunga farebbe fallire la riscrittura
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
  await saveAllDevices(devices);
  return devices;
}

/** Riporta un dispositivo archiviato in magazzino attivo. */
export async function unarchiveDevice(codice: string): Promise<Device[]> {
  const devices = await listDevices();
  const { idx, device } = findOrThrow(devices, codice);
  devices[idx] = { ...device, archiviato: null, dataArchiviazione: null };
  await saveAllDevices(devices);
  return devices;
}
