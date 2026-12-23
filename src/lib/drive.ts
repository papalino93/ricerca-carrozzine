import "server-only";
import { Readable } from "node:stream";
import { google } from "googleapis";

let cachedAuth: InstanceType<typeof google.auth.JWT> | null = null;

// "drive.file": lo stesso account di servizio dei fogli Google, ma con un
// permesso volutamente più stretto di "drive" completo — può creare file
// solo dentro la cartella che gli è stata condivisa esplicitamente (vedi
// README), non leggere/scrivere nel resto del Drive di chi la condivide.
function getAuth() {
  if (cachedAuth) return cachedAuth;

  const email = process.env.GOOGLE_SHEETS_CLIENT_EMAIL;
  const key = process.env.GOOGLE_SHEETS_PRIVATE_KEY;
  if (!email || !key) {
    throw new Error(
      "Credenziali Google mancanti: imposta GOOGLE_SHEETS_CLIENT_EMAIL e GOOGLE_SHEETS_PRIVATE_KEY (vedi README)."
    );
  }

  cachedAuth = new google.auth.JWT({
    email,
    key: key.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/drive.file"],
  });
  return cachedAuth;
}

function getDriveApi() {
  return google.drive({ version: "v3", auth: getAuth() });
}

/**
 * true solo quando esiste una cartella Drive dedicata ai verbali firmati:
 * finché non è configurata, tutta la parte di firma digitale resta
 * nascosta nell'interfaccia (vedi DocumentPanel) — l'archiviazione
 * cartacea di oggi continua a funzionare esattamente come prima, senza
 * che nessuno debba vedere un pulsante che non può ancora usare.
 */
export function isDriveConfigured(): boolean {
  return Boolean(process.env.GOOGLE_DRIVE_FOLDER_ID);
}

function getFolderId(): string {
  const id = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!id) {
    throw new Error("Google Drive non configurato: imposta GOOGLE_DRIVE_FOLDER_ID (vedi README).");
  }
  return id;
}

// Senza un limite, un caricamento appeso terrebbe in attesa chi sta
// aspettando il PDF finché non scade l'intera funzione del server.
const DRIVE_TIMEOUT_MS = 30_000;

/** Traduce gli errori di Drive che dipendono dalla configurazione: il testo
 * originale ("File not found: 1AbC…") non dice cosa correggere. */
function friendlyDriveError(err: unknown): Error {
  const e = err as { code?: number | string; status?: number; message?: string } | undefined;
  const message = e?.message ?? "";
  const code = Number(e?.code ?? e?.status);
  if (/storage quota/i.test(message)) {
    return new Error(
      "Google Drive non accetta il file: la cartella deve stare in un Drive condiviso, perché l'account di servizio non ha spazio proprio (vedi README)."
    );
  }
  if (code === 404) {
    return new Error("Cartella o file di Google Drive non trovato, oppure non condiviso con l'account di servizio (vedi README).");
  }
  if (code === 401 || code === 403) {
    return new Error("Google Drive ha rifiutato l'accesso: controlla che la cartella sia condivisa con l'account di servizio (vedi README).");
  }
  return err instanceof Error ? err : new Error(message || "Errore imprevisto di Google Drive");
}

async function uploadToFolder(
  filename: string,
  pdf: Buffer,
  folderId: string
): Promise<{ id: string; url: string }> {
  const drive = getDriveApi();
  let data;
  try {
    ({ data } = await drive.files.create(
      {
        requestBody: { name: filename, parents: [folderId] },
        media: { mimeType: "application/pdf", body: Readable.from(pdf) },
        fields: "id, webViewLink",
        // Obbligatorio per i Drive condivisi, l'unico posto dove un account
        // di servizio può salvare: senza, Google risponde "File not found".
        supportsAllDrives: true,
      },
      { timeout: DRIVE_TIMEOUT_MS }
    ));
  } catch (err) {
    throw friendlyDriveError(err);
  }
  if (!data.webViewLink || !data.id) {
    throw new Error("Caricamento su Drive riuscito ma senza link restituito da Google.");
  }
  return { id: data.id, url: data.webViewLink };
}

/** Carica un PDF già pronto nella cartella Drive dedicata, restituendo un link condivisibile. */
export async function uploadSignedDocument(filename: string, pdf: Buffer): Promise<string> {
  return (await uploadToFolder(filename, pdf, getFolderId())).url;
}

/**
 * Cartella Drive usata per archiviare i PDF dei fascicoli plantari.
 * Facoltativa e distinta da GOOGLE_DRIVE_FOLDER_ID: una cartella dedicata
 * separa i fascicoli (dati potenzialmente sanitari) dai verbali di
 * noleggio. Se non impostata, ricade sulla stessa cartella dei verbali
 * (GOOGLE_DRIVE_FOLDER_ID) invece di richiedere subito una seconda
 * configurazione — così chi ha già Drive attivo per i verbali lo ottiene
 * gratis anche qui.
 */
export function isFascicoliDriveConfigured(): boolean {
  return Boolean(process.env.GOOGLE_DRIVE_FASCICOLI_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID);
}

function getFascicoliFolderId(): string {
  const id = process.env.GOOGLE_DRIVE_FASCICOLI_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (!id) {
    throw new Error(
      "Google Drive non configurato: imposta GOOGLE_DRIVE_FASCICOLI_FOLDER_ID (o GOOGLE_DRIVE_FOLDER_ID) per archiviare i PDF dei fascicoli (vedi README)."
    );
  }
  return id;
}

/** Carica il PDF di un fascicolo plantare nella cartella Drive dedicata (o
 * in quella dei verbali, se non ne è stata configurata una a parte). */
export async function uploadFascicoloPdf(filename: string, pdf: Buffer): Promise<string> {
  return (await uploadToFolder(filename, pdf, getFascicoliFolderId())).url;
}

/** Come uploadFascicoloPdf, ma restituisce anche l'id del file (non solo il
 * link "webViewLink", una pagina HTML non scaricabile direttamente): serve
 * per poter poi riscaricare i byte veri del PDF con downloadDriveFile,
 * quando si uniscono gli allegati alla stampa interna completa. */
export async function uploadFascicoloAllegato(filename: string, pdf: Buffer): Promise<{ id: string; url: string }> {
  return uploadToFolder(filename, pdf, getFascicoliFolderId());
}

/** Scarica i byte grezzi di un file Drive già caricato (es. un allegato PDF),
 * per unirlo a un altro PDF: "webViewLink" è una pagina HTML di anteprima,
 * non il contenuto del file, va per forza richiesto per id con alt=media. */
export async function downloadDriveFile(fileId: string): Promise<Buffer> {
  const drive = getDriveApi();
  try {
    const res = await drive.files.get(
      { fileId, alt: "media", supportsAllDrives: true },
      { responseType: "arraybuffer", timeout: DRIVE_TIMEOUT_MS }
    );
    return Buffer.from(res.data as ArrayBuffer);
  } catch (err) {
    throw friendlyDriveError(err);
  }
}
