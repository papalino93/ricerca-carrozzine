import "server-only";
import { randomBytes } from "crypto";
import sharp from "sharp";
import { todayIso } from "./dates";
import { FascicoloValidationError } from "./fascicoli-validazione";
import { appendRow, deleteRows, readRange } from "./sheets";
// La costante MAX_ALLEGATI_PER_FASCICOLO vive in fascicoli-types.ts (senza
// "server-only"): questo file la usa ma non la ridefinisce né la
// ri-esporta, perché un componente client che la importasse DA QUI
// trascinerebbe con sé "server-only" e fallirebbe in build.
import { MAX_ALLEGATI_PER_FASCICOLO } from "./fascicoli-types";

// Una cella di Google Sheets regge 50.000 caratteri: margine di sicurezza.
const MAX_DATA_URI_LENGTH = 45_000;
const LATI_DOCUMENTO = [1600, 1400, 1200, 1050, 900, 750, 600, 480];
const QUALITA_DOCUMENTO = [55, 40, 28];

/**
 * Comprime la foto/scansione di un documento perché entri in una cella,
 * tenendola il più grande possibile: qui conta riuscire a LEGGERE la
 * prescrizione stampata, non i colori. Per questo toni di grigio e WebP, che
 * a parità di peso regge circa il triplo dei pixel del JPEG a colori usato
 * per le foto degli ausili (imageToDataUri, che parte già da 480 pixel e
 * rendeva illeggibile una pagina A4).
 */
export async function documentoInDataUri(originale: Buffer): Promise<string> {
  let base: Buffer;
  try {
    // rotate() senza argomenti raddrizza secondo l'orientamento della
    // fotocamera, che altrimenti si perde: la foto finiva coricata.
    base = await sharp(originale)
      .rotate()
      .resize({ width: LATI_DOCUMENTO[0], height: LATI_DOCUMENTO[0], fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .grayscale()
      .png()
      .toBuffer();
  } catch {
    throw new FascicoloValidationError("Immagine non leggibile: salvala come JPG o PNG e riprova.");
  }
  for (const lato of LATI_DOCUMENTO) {
    const ridotta = sharp(base).resize({ width: lato, height: lato, fit: "inside", withoutEnlargement: true });
    for (const quality of QUALITA_DOCUMENTO) {
      const webp = await ridotta.clone().webp({ quality, effort: 4 }).toBuffer();
      const dataUri = `data:image/webp;base64,${webp.toString("base64")}`;
      if (dataUri.length <= MAX_DATA_URI_LENGTH) return dataUri;
    }
  }
  throw new FascicoloValidationError("L'immagine è troppo pesante anche dopo la compressione: provane una più semplice.");
}

/** Il motore dei PDF legge solo JPEG e PNG: riconverte al volo gli allegati
 * salvati in WebP. null se l'immagine manca o è rovinata (la stampa lo
 * segnala sulla pagina, invece di fallire tutta). */
export async function immaginePerPdf(dataUri: string | undefined): Promise<string | null> {
  const base64 = /^data:image\/[a-z+]+;base64,(.+)$/.exec(dataUri ?? "")?.[1];
  if (!base64) return null;
  try {
    const jpeg = await sharp(Buffer.from(base64, "base64")).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Metadati di un allegato del fascicolo (prescrizione medica, autorizzazione
 * ASL, altra documentazione), SENZA il contenuto pesante.
 *
 * Due formati, a seconda di come arriva il file:
 * - "immagine": il contenuto è un data URI dentro il foglio stesso (come
 *   photos.ts), va bene per una foto/scansione singola.
 * - "pdf": il file resta troppo grande per una cella di Google Sheets (il
 *   limite è ~50.000 caratteri, e un PDF multipagina in base64 lo supera
 *   facilmente) — viene caricato su Drive e qui si tiene link e id.
 */
export interface FascicoloAllegatoMeta {
  id: string;
  numero: string;
  /** Etichetta libera (es. "Prescrizione medica", "Autorizzazione ASL"). */
  etichetta: string;
  /** Nome del file originale, per mostrarlo in elenco e nel download. */
  nome: string;
  formato: "immagine" | "pdf";
  /** Link Drive apribile in un browser, solo per formato "pdf". */
  driveUrl: string | null;
  /** Id del file su Drive, solo per formato "pdf": serve a riscaricarne i
   * byte grezzi (drive.ts downloadDriveFile) per unirlo alla stampa interna
   * completa — "driveUrl" è una pagina HTML di anteprima, non basta. */
  driveFileId: string | null;
  /** Data di caricamento, ISO yyyy-mm-dd. */
  data: string;
}

const TAB = "AllegatiFascicoli";
const HEADER = ["Id", "Numero", "Etichetta", "Nome", "Formato", "Immagine", "DriveUrl", "DriveFileId", "Data"];

/**
 * Legge le sole colonne leggere, saltando la colonna F (Immagine) che
 * contiene il data URI: due letture strette (A:E e G:I) invece di una
 * pesante che scaricherebbe ogni volta tutte le immagini di ogni fascicolo.
 */
async function readAllegatiMeta(): Promise<(FascicoloAllegatoMeta & { row: number })[]> {
  const [ae, gi] = await Promise.all([readRange(`${TAB}!A:E`), readRange(`${TAB}!G:I`)]);

  const out: (FascicoloAllegatoMeta & { row: number })[] = [];
  for (let i = 1; i < ae.length; i++) {
    const [id, numero, etichetta, nome, formato] = ae[i] ?? [];
    if (!id || !numero) continue;
    const [driveUrl, driveFileId, data] = gi[i] ?? [];
    out.push({
      id,
      numero,
      etichetta: etichetta || "",
      nome: nome || "",
      formato: formato === "pdf" ? "pdf" : "immagine",
      driveUrl: driveUrl || null,
      driveFileId: driveFileId || null,
      data: data || "",
      row: i + 1, // riga nel foglio, base 1 (riga 1 = intestazione)
    });
  }
  return out;
}

/** Metadati degli allegati di un fascicolo, dal più vecchio al più recente. */
export async function listFascicoloAllegati(numero: string): Promise<FascicoloAllegatoMeta[]> {
  const all = await readAllegatiMeta();
  return all
    .filter((a) => a.numero === numero)
    .map(({ id, numero: n, etichetta, nome, formato, driveUrl, driveFileId, data }) => ({
      id,
      numero: n,
      etichetta,
      nome,
      formato,
      driveUrl,
      driveFileId,
      data,
    }));
}

/**
 * Recupera l'immagine di un allegato come data URI. Solo per formato
 * "immagine": i PDF vivono su Drive e si aprono dal loro link, non da qui.
 */
export async function getFascicoloAllegatoImmagine(numero: string, id: string): Promise<string | null> {
  const all = await readAllegatiMeta();
  const found = all.find((a) => a.id === id && a.numero === numero && a.formato === "immagine");
  if (!found) return null;
  const cell = await readRange(`${TAB}!F${found.row}`);
  return cell[0]?.[0] || null;
}

/**
 * Come getFascicoloAllegatoImmagine, ma per più allegati in un colpo solo:
 * una sola scansione dei metadati (non una per immagine) seguita da una
 * lettura mirata per ciascuna cella Immagine. Usata dalla stampa interna
 * completa, che deve incorporare TUTTE le immagini di un fascicolo — con
 * la funzione singola, un fascicolo vicino al tetto di allegati generava
 * una rilettura completa dei metadati per ognuna.
 */
export async function getFascicoloAllegatiImmagini(
  numero: string,
  ids: string[]
): Promise<Map<string, string>> {
  const all = await readAllegatiMeta();
  const out = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      const found = all.find((a) => a.id === id && a.numero === numero && a.formato === "immagine");
      if (!found) return;
      const cell = await readRange(`${TAB}!F${found.row}`);
      const dataUri = cell[0]?.[0];
      if (dataUri) out.set(id, dataUri);
    })
  );
  return out;
}

/** Esposta a parte così il chiamante (la rotta POST) può controllare il
 * limite PRIMA di comprimere un'immagine o caricare un PDF su Drive, invece
 * di scoprirlo solo dopo aver già fatto (e sprecato) quel lavoro — vedi
 * addFascicoloAllegatoImmagine/Pdf sotto, che la richiamano comunque anche
 * loro come ultima rete di sicurezza. */
export async function assertFascicoloAllegatoRoom(numero: string): Promise<void> {
  return assertRoom(numero);
}

async function assertRoom(numero: string) {
  const all = await readAllegatiMeta();
  const own = all.filter((a) => a.numero === numero);
  if (own.length >= MAX_ALLEGATI_PER_FASCICOLO) {
    throw new FascicoloValidationError(
      `Massimo ${MAX_ALLEGATI_PER_FASCICOLO} allegati per fascicolazione: rimuovine uno prima di aggiungerne altri.`
    );
  }
}

export async function addFascicoloAllegatoImmagine(input: {
  numero: string;
  etichetta: string;
  nome: string;
  immagine: string;
}): Promise<FascicoloAllegatoMeta[]> {
  await assertRoom(input.numero);
  const allegato: FascicoloAllegatoMeta = {
    id: randomBytes(8).toString("hex"),
    numero: input.numero,
    etichetta: input.etichetta.trim(),
    nome: input.nome,
    formato: "immagine",
    driveUrl: null,
    driveFileId: null,
    data: todayIso(),
  };
  await appendRow(
    TAB,
    [
      allegato.id,
      allegato.numero,
      allegato.etichetta,
      allegato.nome,
      "immagine",
      input.immagine,
      "",
      "",
      allegato.data,
    ],
    HEADER
  );
  return listFascicoloAllegati(input.numero);
}

export async function addFascicoloAllegatoPdf(input: {
  numero: string;
  etichetta: string;
  nome: string;
  driveUrl: string;
  driveFileId: string;
}): Promise<FascicoloAllegatoMeta[]> {
  await assertRoom(input.numero);
  const allegato: FascicoloAllegatoMeta = {
    id: randomBytes(8).toString("hex"),
    numero: input.numero,
    etichetta: input.etichetta.trim(),
    nome: input.nome,
    formato: "pdf",
    driveUrl: input.driveUrl,
    driveFileId: input.driveFileId,
    data: todayIso(),
  };
  await appendRow(
    TAB,
    [
      allegato.id,
      allegato.numero,
      allegato.etichetta,
      allegato.nome,
      "pdf",
      "",
      input.driveUrl,
      input.driveFileId,
      allegato.data,
    ],
    HEADER
  );
  return listFascicoloAllegati(input.numero);
}

export async function removeFascicoloAllegato(numero: string, id: string): Promise<FascicoloAllegatoMeta[]> {
  const all = await readAllegatiMeta();
  // Il confronto include il numero: senza, l'id di un allegato di un ALTRO
  // fascicolo lo cancellava comunque.
  const target = all.find((a) => a.id === id && a.numero === numero);
  if (!target) throw new FascicoloValidationError("Allegato non trovato: forse è già stato rimosso.");

  await deleteRows(TAB, [target.row]);
  // Il file PDF eventualmente già caricato su Drive non viene rimosso da
  // qui: resta lì, orfano ma innocuo, invece di rischiare di cancellare un
  // documento condiviso o riusato altrove.
  //
  // Spogliato di "row" come fa listFascicoloAllegati: oltre a essere un
  // dettaglio interno che non deve uscire dall'API, dopo la deleteRows qui
  // sopra i numeri di riga di quanto segue si sono già spostati di uno,
  // quindi il valore non rifletterebbe nemmeno più lo stato reale del foglio.
  return all
    .filter((a) => a.numero === numero && a.id !== id)
    .map(({ id, numero: n, etichetta, nome, formato, driveUrl, driveFileId, data }) => ({
      id,
      numero: n,
      etichetta,
      nome,
      formato,
      driveUrl,
      driveFileId,
      data,
    }));
}

/** Rimuove tutti gli allegati di un fascicolo (usata quando il fascicolo viene eliminato). */
export async function removeAllFascicoloAllegati(numero: string): Promise<void> {
  const all = await readAllegatiMeta();
  const rows = all.filter((a) => a.numero === numero).map((a) => a.row);
  if (rows.length === 0) return;
  await deleteRows(TAB, rows);
}
