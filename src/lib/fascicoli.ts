import "server-only";
import { appendRow, readSheet, writeSheet } from "./sheets";
import { nextMatricolaAslProgressivo, nextNumeroFascicolo } from "./counter";
import { normalizeName } from "./clients";
import { todayIso } from "./dates";
import { creaFila } from "./fila";
import { removeAllFascicoloAllegati } from "./fascicoli-allegati";
import { aggiornaContenuto, dataPlausibile, FascicoloValidationError, normalizzaContenuto } from "./fascicoli-validazione";
import {
  componiMatricolaAsl,
  deriveStatoAttivo,
  emptyFascicoloContenuto,
  FASCICOLO_STATO_OPTIONS,
  type FascicoloContenuto,
  type FascicoloRecord,
  type FascicoloStato,
} from "./fascicoli-types";

export type { FascicoloRecord, FascicoloContenuto, FascicoloStato } from "./fascicoli-types";

const TAB = "FascicoliPlantari";
const HEADER = [
  "Numero",
  "ClienteNome",
  "ClienteCF",
  "Commessa",
  "Stato",
  "TipoDispositivo",
  "Operatore",
  "DataCreazione",
  "UltimaModifica",
  "Versione",
  "ContenutoJSON",
];

const VALID_STATI = FASCICOLO_STATO_OPTIONS.map((o) => o.key);

// Stesso margine di sicurezza già usato per note/impostazioni/condizioni
// (vedi devices.ts, settings.ts): ben sotto il limite di 50.000 caratteri
// per cella di Google Sheets, così un salvataggio troppo lungo fallisce con
// un errore chiaro invece di troncare silenziosamente il fascicolo.
const MAX_CONTENUTO_LENGTH = 45_000;

// Tutte le scritture su questa tab (leggi, modifica, riscrivi) passano da qui
// una alla volta: vedi fila.ts, limiti compresi.
const inFila = creaFila();

function leggiContenuto(json: string | undefined): FascicoloContenuto | null {
  try {
    return normalizzaContenuto(json ? JSON.parse(json) : {});
  } catch {
    return null;
  }
}

function toFascicolo(row: string[]): FascicoloRecord {
  const [
    numero,
    clienteNome,
    clienteCF,
    commessa,
    statoSalvato,
    tipoDispositivo,
    operatore,
    dataCreazione,
    ultimaModifica,
    versione,
    contenutoJson,
  ] = row;

  // Contenuto illeggibile (cella tagliata o ritoccata a mano): si mostra una
  // fascicolazione vuota invece di una pagina di errore, ma updateFascicolo
  // rifiuta di salvarci sopra — il testo originale nel foglio resta
  // recuperabile.
  const contenuto = leggiContenuto(contenutoJson) ?? emptyFascicoloContenuto();

  // Lo stato salvato fotografa l'ultimo salvataggio, ma "Consegnata" dipende
  // anche dal calendario: la data prevista arriva da sola, senza che nessuno
  // riapra la scheda.
  let stato: FascicoloStato = (VALID_STATI as string[]).includes(statoSalvato) ? (statoSalvato as FascicoloStato) : "bozza";
  if (stato !== "archiviato") {
    const oggi = deriveStatoAttivo({ clienteNome: clienteNome ?? "", contenuto });
    const appuntamentoFuturo = stato === "consegnato" && Boolean(contenuto.consegna.dataConsegnaPrevista);
    if (oggi === "consegnato" || appuntamentoFuturo) stato = oggi;
  }

  return {
    numero: numero ?? "",
    clienteNome: clienteNome ?? "",
    clienteCF: clienteCF || null,
    commessa: commessa || null,
    stato,
    tipoDispositivo: tipoDispositivo || "Plantari su misura",
    operatore: operatore || null,
    dataCreazione: dataCreazione || "",
    ultimaModifica: ultimaModifica || dataCreazione || "",
    versione: Number(versione) || 1,
    contenuto,
  };
}

function toRow(f: FascicoloRecord): string[] {
  const json = JSON.stringify(f.contenuto);
  if (json.length > MAX_CONTENUTO_LENGTH) {
    throw new FascicoloValidationError(
      `La fascicolazione ${f.numero} contiene troppe note/testo libero: abbrevia i campi più lunghi prima di salvare.`
    );
  }
  return [
    f.numero,
    f.clienteNome,
    f.clienteCF ?? "",
    f.commessa ?? "",
    f.stato,
    f.tipoDispositivo,
    f.operatore ?? "",
    f.dataCreazione,
    f.ultimaModifica,
    String(f.versione),
    json,
  ];
}

/** Righe del foglio così come sono, intestazione esclusa. Chi modifica UNA
 * fascicolazione riscrive le altre da qui, identiche: ripassarle da
 * toFascicolo/toRow sostituirebbe per sempre un contenuto illeggibile con uno
 * vuoto, solo perché qualcuno ha salvato un'altra scheda. */
async function readRighe(): Promise<string[][]> {
  const rows = await readSheet(TAB);
  return rows.slice(1).filter((r) => r.length > 0 && r[0]);
}

/** Riscrive la tab. Le righe si portano tutte alla stessa larghezza: Google
 * non tocca le celle oltre l'ultimo valore inviato, e dopo un'eliminazione le
 * righe scalano — resterebbero attaccate le celle di chi stava sopra. */
async function writeRighe(righe: string[][]): Promise<void> {
  const larghezza = Math.max(HEADER.length, ...righe.map((r) => r.length));
  await writeSheet(TAB, [HEADER, ...righe.map((r) => Array.from({ length: larghezza }, (_, i) => r[i] ?? ""))]);
}

async function readFascicoli(): Promise<FascicoloRecord[]> {
  return (await readRighe()).map(toFascicolo);
}

/** Elenco fascicoli, più recenti prima (per numero: PL-2026-0048 dopo PL-2026-0001). */
export async function listFascicoli(): Promise<FascicoloRecord[]> {
  const fascicoli = await readFascicoli();
  return fascicoli.sort((a, b) => (a.numero < b.numero ? 1 : a.numero > b.numero ? -1 : 0));
}

export async function getFascicolo(numero: string): Promise<FascicoloRecord | null> {
  const fascicoli = await readFascicoli();
  return fascicoli.find((f) => f.numero === numero) ?? null;
}

/** Corregge il nome cliente sui fascicoli collegati, quando il nome viene
 * rinominato in anagrafica (vedi renameClient in clients.ts): senza questo,
 * i fascicoli di un cliente rinominato resterebbero agganciati al nome
 * vecchio e sparirebbero dalla sua scheda cliente (che li cerca per nome). */
export function renameFascicoliCliente(nomeAttuale: string, nuovoNome: string): Promise<number> {
  return inFila(async () => {
    const righe = await readRighe();
    const target = normalizeName(nomeAttuale);
    const colonna = HEADER.indexOf("ClienteNome");
    let count = 0;
    // Righe nuove, mai ritoccate sul posto: quelle lette sono il termine di
    // paragone con cui writeSheet riconosce che cosa è cambiato (vedi sheets.ts).
    const aggiornate = righe.map((riga) => {
      if (normalizeName(riga[colonna] ?? "") !== target) return riga;
      count++;
      const nuova = [...riga];
      nuova[colonna] = nuovoNome;
      return nuova;
    });
    if (count > 0) await writeRighe(aggiornate);
    return count;
  });
}

/** Tutti i fascicoli di un cliente (stesso nome, normalizzato come clients.ts), più recenti prima. */
export async function listFascicoliCliente(clienteNome: string): Promise<FascicoloRecord[]> {
  const target = normalizeName(clienteNome);
  const fascicoli = await listFascicoli();
  return fascicoli.filter((f) => normalizeName(f.clienteNome) === target);
}

/** Progressivo più alto già presente per un anno (PL-2026-0048 → 48). */
function ultimoProgressivo(righe: string[][], anno: number): number {
  const prefisso = `PL-${anno}-`;
  return righe.reduce((max, [numero]) => {
    const n = numero.startsWith(prefisso) ? Number(numero.slice(prefisso.length)) : NaN;
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
}

export async function createFascicolo(input: {
  clienteNome: string;
  clienteCF?: string | null;
  commessa?: string | null;
  tipoDispositivo?: string;
  operatore?: string | null;
  /** Duplicazione intelligente: dati anagrafici/contatto sì, informazioni
   * cliniche no — il chiamante decide cosa passare qui (vedi
   * /api/fascicoli). */
  contenutoIniziale?: Partial<FascicoloContenuto>;
}): Promise<FascicoloRecord> {
  const clienteNome = input.clienteNome.trim();
  if (!clienteNome) throw new FascicoloValidationError("Cliente obbligatorio");
  const contenuto = aggiornaContenuto(emptyFascicoloContenuto(), input.contenutoIniziale ?? {});

  // Anno di Scandicci, non del server (UTC): la notte di capodanno la
  // differenza finirebbe nel numero della fascicolazione.
  const anno = Number(todayIso().slice(0, 4));
  const numero = await nextNumeroFascicolo(anno, ultimoProgressivo(await readRighe(), anno));
  const now = new Date().toISOString();

  const fascicolo: FascicoloRecord = {
    numero,
    clienteNome,
    clienteCF: input.clienteCF || null,
    commessa: input.commessa || null,
    // Quasi sempre "bozza" su un fascicolo appena creato, ma se in futuro
    // contenutoIniziale dovesse portare già dati clinici (oggi non succede,
    // vedi createFascicolo sopra) lo stato di partenza li rifletterebbe
    // subito invece di mentire fino al primo salvataggio.
    stato: deriveStatoAttivo({ clienteNome, contenuto }),
    tipoDispositivo: input.tipoDispositivo || "Plantari su misura",
    operatore: input.operatore || null,
    dataCreazione: now,
    ultimaModifica: now,
    versione: 1,
    contenuto,
  };

  // Accodata, non riscrivendo la tab: non può cancellare il salvataggio di
  // un'altra scheda avvenuto nello stesso momento.
  await inFila(() => appendRow(TAB, toRow(fascicolo), HEADER));
  return fascicolo;
}

export interface UpdateFascicoloInput {
  clienteNome?: string;
  clienteCF?: string | null;
  commessa?: string | null;
  /** Unica leva manuale rimasta sullo stato (vedi FascicoloStato in
   * fascicoli-types.ts): tutti gli altri valori vengono ricalcolati da
   * updateFascicolo in base al contenuto (deriveStatoAttivo), non più
   * scelti a mano. true/false archivia o riporta tra gli attivi; omesso,
   * mantiene invariata l'eventuale archiviazione già in corso (comportamento
   * "sticky" sui normali autosalvataggi, che non toccano questo campo). */
  archiviato?: boolean;
  tipoDispositivo?: string;
  operatore?: string | null;
  /** Merge parziale per sezione: { contenuto: { anamnesi: {...} } }
   * sostituisce SOLO la sezione "anamnesi", le altre restano intatte —
   * ogni tab dell'editor salva la propria sezione per intero. */
  contenuto?: Partial<FascicoloContenuto>;
  /** true sui salvataggi "pieni" del contenuto di una sezione, false
   * sull'autosave silenzioso o su un semplice cambio di stato — evita di
   * far esplodere il numero di versione a ogni battitura. */
  incrementaVersione?: boolean;
  /** "ultimaModifica" che il chiamante si aspetta di trovare ancora sul
   * fascicolo prima di scrivere sopra: senza, due scritture quasi
   * simultanee (due schede aperte sullo stesso fascicolo, o l'autosave che
   * parte mentre un salvataggio manuale è ancora in corso) leggono lo
   * stesso stato di partenza e l'ultima a scrivere cancella in silenzio i
   * campi cambiati dall'altra — l'intero foglio viene riscritto ad ogni
   * salvataggio, non solo la riga di questo fascicolo. Se passato e non
   * coincide più, lancia ConflictError invece di sovrascrivere. Facoltativo
   * per restare compatibile con chiamate che non lo passano. */
  ifUltimaModifica?: string;
}

/** Lanciato da updateFascicolo quando ifUltimaModifica non coincide più:
 * il chiamante l'ha già distinguibile da un errore di validazione normale
 * (vedi route API, che lo traduce in HTTP 409). */
export class FascicoloConflictError extends Error {
  constructor(numero: string) {
    super(
      `La fascicolazione ${numero} è stata modificata nel frattempo (un'altra scheda aperta, o un altro operatore): ricarica la pagina prima di continuare, per non perdere quel salvataggio.`
    );
    this.name = "FascicoloConflictError";
  }
}

export class FascicoloNonTrovatoError extends Error {
  constructor(numero: string) {
    super(`Fascicolazione ${numero} non trovata`);
    this.name = "FascicoloNonTrovatoError";
  }
}

export function updateFascicolo(numero: string, patch: UpdateFascicoloInput): Promise<FascicoloRecord> {
  return inFila(() => scriviFascicolo(numero, () => patch));
}

const testo = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Cuore di ogni modifica, da chiamare SOLO dentro la fila. Il patch si
 * calcola sul record appena letto. */
async function scriviFascicolo(
  numero: string,
  calcola: (
    prev: FascicoloRecord,
    tutti: () => FascicoloRecord[]
  ) => UpdateFascicoloInput | Promise<UpdateFascicoloInput>
): Promise<FascicoloRecord> {
  const righe = await readRighe();
  const idx = righe.findIndex((r) => r[0] === numero);
  if (idx === -1) throw new FascicoloNonTrovatoError(numero);
  if (!leggiContenuto(righe[idx][HEADER.indexOf("ContenutoJSON")])) {
    throw new FascicoloValidationError(
      `Il contenuto della fascicolazione ${numero} nel foglio Google è danneggiato: non salvo nulla per non cancellarlo. Recuperalo dal backup o dalla cronologia del foglio.`
    );
  }

  const prev = toFascicolo(righe[idx]);
  const patch = await calcola(prev, () => righe.map(toFascicolo));
  if (patch.ifUltimaModifica != null && patch.ifUltimaModifica !== prev.ultimaModifica) {
    throw new FascicoloConflictError(numero);
  }

  // Un campo per volta, mai "...patch": il corpo arriva dalla rete e non deve
  // poter cambiare numero, data di creazione o versione.
  const next: FascicoloRecord = {
    ...prev,
    clienteNome: testo(patch.clienteNome) || prev.clienteNome,
    clienteCF: patch.clienteCF === undefined ? prev.clienteCF : testo(patch.clienteCF) || null,
    commessa: patch.commessa === undefined ? prev.commessa : testo(patch.commessa) || null,
    tipoDispositivo: patch.tipoDispositivo === undefined ? prev.tipoDispositivo : testo(patch.tipoDispositivo) || "Plantari su misura",
    operatore: patch.operatore === undefined ? prev.operatore : testo(patch.operatore) || null,
    contenuto: patch.contenuto ? aggiornaContenuto(prev.contenuto, patch.contenuto) : prev.contenuto,
    ultimaModifica: new Date().toISOString(),
    versione: patch.incrementaVersione ? prev.versione + 1 : prev.versione,
  };

  // Lo stato non è più un campo scelto a mano dal chiamante: si ricalcola
  // sempre dal contenuto appena aggiornato (vedi deriveStatoAttivo), tranne
  // "archiviato" che resta l'unica decisione manuale — sticky quando questo
  // salvataggio non la tocca (il normale autosave di ogni sezione).
  const isArchiviato = patch.archiviato ?? prev.stato === "archiviato";
  next.stato = isArchiviato ? "archiviato" : deriveStatoAttivo(next);

  // Eventuali colonne aggiunte a mano oltre le nostre restano al loro posto.
  righe[idx] = [...toRow(next), ...righe[idx].slice(HEADER.length)];
  await writeRighe(righe);
  return next;
}

/**
 * Costruisce (o, se già fatto, riporta) la matricola ASL completa di una
 * fascicolazione, vedi componiMatricolaAsl per il formato. Il progressivo si
 * assegna una sola volta: rigenerare dopo aver corretto l'autorizzazione
 * aggiorna il resto della matricola senza consumare un secondo numero.
 */
export function generaMatricolaAsl(numero: string): Promise<FascicoloRecord> {
  return inFila(() =>
    scriviFascicolo(numero, async (prev, tutti) => {
      const { prescrizione, produzione } = prev.contenuto;
      if (!prescrizione.praticaAsl) {
        throw new FascicoloValidationError('Spunta "Pratica autorizzata da ASL/SSN" in Prescrizione prima di generare la matricola.');
      }
      if (!prescrizione.autorizzazioneAslNumero?.trim()) {
        throw new FascicoloValidationError("Inserisci il numero di autorizzazione ASL in Prescrizione prima di generare la matricola.");
      }
      if (!prescrizione.dataAutorizzazioneAsl || !dataPlausibile(prescrizione.dataAutorizzazioneAsl)) {
        throw new FascicoloValidationError("Inserisci la data di autorizzazione ASL in Prescrizione prima di generare la matricola.");
      }
      const progressivo =
        produzione.matricolaAslProgressivo || (await nextMatricolaAslProgressivo(progressiviMatricola(tutti())));
      return {
        contenuto: {
          produzione: {
            ...produzione,
            matricolaAslProgressivo: progressivo,
            matricola: componiMatricolaAsl(progressivo, prescrizione),
          },
        },
      };
    })
  );
}

/** Progressivi di matricola già in uso: quelli assegnati dall'app e quelli
 * dentro le matricole digitate a mano ("221.5230.…"). */
function progressiviMatricola(fascicoli: FascicoloRecord[]) {
  const occupati = new Set<number>();
  let massimo = 0;
  for (const { contenuto } of fascicoli) {
    const assegnato = Number(contenuto.produzione.matricolaAslProgressivo);
    if (Number.isFinite(assegnato)) massimo = Math.max(massimo, assegnato);
    const aMano = /^221\.(\d+)\./.exec(contenuto.produzione.matricola ?? "");
    if (aMano) occupati.add(Number(aMano[1]));
  }
  return { massimo, occupati };
}

/** Elimina definitivamente un fascicolo (es. creato per errore o per prova).
 * A differenza dei dispositivi, qui non c'è un flag "archiviato" separato
 * da preservare: lo stato "archiviato" (vedi FascicoloStato) è già il modo
 * per tenere un fascicolo concluso fuori dai filtri attivi restando
 * consultabile. Questa è la cancellazione vera e propria — irreversibile,
 * per questo l'interfaccia la protegge con una doppia conferma. */
export async function deleteFascicolo(numero: string): Promise<void> {
  await inFila(async () => {
    const righe = await readRighe();
    const next = righe.filter((r) => r[0] !== numero);
    if (next.length === righe.length) throw new FascicoloNonTrovatoError(numero);
    await writeRighe(next);
  });
  try {
    await removeAllFascicoloAllegati(numero);
  } catch {
    // best-effort: il fascicolo è comunque eliminato, gli allegati orfani
    // non bloccano né vanno ricreati.
  }
}
