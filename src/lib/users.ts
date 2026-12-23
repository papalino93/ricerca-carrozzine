import "server-only";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { DatiNonValidi, rigaDiTesto } from "./impostazioni-validazione";
import { readSheet, writeSheet } from "./sheets";

const TAB = "Utenti";
const HEADER = ["Username", "PasswordHash"];

export interface AdminUser {
  username: string;
}

/** Lunghezza minima delle password scelte da Impostazioni → Utenti: la
 * stessa già richiesta dal recupero dell'accesso (setRecoveredPassword).
 * Le password esistenti più corte continuano a funzionare: la regola vale
 * solo quando se ne sceglie una nuova. */
const MIN_PASSWORD = 8;
/** Limite solo difensivo: non c'è motivo di far elaborare a scrypt testi
 * di chilobyte. */
const MAX_PASSWORD = 200;

function controllaNuovaPassword(password: unknown): string {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    throw new DatiNonValidi(`La password deve avere almeno ${MIN_PASSWORD} caratteri.`);
  }
  if (password.length > MAX_PASSWORD) {
    throw new DatiNonValidi(`La password può avere al massimo ${MAX_PASSWORD} caratteri.`);
  }
  return password;
}

/** Username dell'account principale configurato su Vercel, se c'è. */
export function accountPrincipale(): string | null {
  return process.env.ADMIN_USER?.trim() || null;
}

function isAccountPrincipale(username: string): boolean {
  return accountPrincipale()?.toLowerCase() === username.trim().toLowerCase();
}

export interface RecoverableAccount {
  username: string;
  version: string;
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

// Hash di una password che nessuno conosce: serve a far durare la verifica
// quanto quella vera anche quando lo username non esiste. Rispondere subito
// permetterebbe di scoprire, cronometro alla mano, quali username esistono.
let hashAVuotoCache: string | null = null;
function hashAVuoto(): string {
  hashAVuotoCache ??= hashPassword(randomBytes(24).toString("hex"));
  return hashAVuotoCache;
}

async function readUsers(): Promise<{ username: string; hash: string }[]> {
  const rows = await readSheet(TAB);
  return rows
    .slice(1)
    .filter((row) => row.length > 0 && row[0])
    .map((row) => ({ username: row[0], hash: row[1] ?? "" }));
}

/** Elenco degli utenti autorizzati (senza esporre gli hash delle password). */
export async function listUsers(): Promise<AdminUser[]> {
  const users = await readUsers();
  return users.map((u) => ({ username: u.username }));
}

// Una pagina con più immagini (galleria dispositivo, allegati fascicolo)
// genera una richiesta per ognuna, ognuna passa dal middleware: proprio nel
// momento in cui una sessione va rivalidata, tutte queste richieste quasi
// simultanee vedrebbero la stessa sessione "da rivalidare" e interrogherebbero
// Google Sheets ognuna per conto proprio. Una cache brevissima fa sì che la
// prima richiesta di una raffica controlli davvero, le altre riusino il
// risultato appena trovato invece di ripetere la stessa domanda a Google.
const EXISTS_CACHE_MS = 60_000;
let existsCache: { username: string; exists: boolean; expires: number } | null = null;

/**
 * Vero se questo username corrisponde ancora a un account valido: usata
 * per rivalidare periodicamente le sessioni già aperte (vedi session.ts,
 * needsRevalidation), non per il login stesso. L'account d'ambiente
 * (ADMIN_USER) esiste finché è configurato nel deploy — non lo si rimuove
 * da qui, resta la rete di sicurezza anche quando non compare nel foglio.
 */
export async function accountStillExists(username: string): Promise<boolean> {
  const envUser = process.env.ADMIN_USER?.trim();
  if (envUser && username.toLowerCase() === envUser.toLowerCase()) return true;

  const usernameKey = username.toLowerCase();
  if (existsCache && existsCache.username === usernameKey && existsCache.expires > Date.now()) {
    return existsCache.exists;
  }
  const users = await readUsers();
  const exists = users.some((u) => u.username.toLowerCase() === usernameKey);
  existsCache = { username: usernameKey, exists, expires: Date.now() + EXISTS_CACHE_MS };
  return exists;
}

export async function addUser(username: unknown, password: unknown): Promise<AdminUser[]> {
  const clean = rigaDiTesto(username, "Username", { max: 40 });
  // I due punti separano username e password nell'autenticazione Basic,
  // ancora accettata per compatibilità: un nome che li contiene non
  // potrebbe entrare da lì.
  if (clean.length < 2 || clean.includes(":")) {
    throw new DatiNonValidi("Username non valido: almeno 2 caratteri, senza i due punti.");
  }
  // Una riga con lo stesso nome dell'account principale è l'override creato
  // dal recupero dell'accesso (vedi setRecoveredPassword): crearla da qui
  // ne cambierebbe di fatto la password, senza che nessuno se ne accorga.
  if (isAccountPrincipale(clean)) {
    throw new DatiNonValidi(`"${clean}" è l'account principale: scegli un altro username.`);
  }
  const pw = controllaNuovaPassword(password);
  const users = await readUsers();
  if (users.some((u) => u.username.toLowerCase() === clean.toLowerCase())) {
    throw new DatiNonValidi(`Esiste già un utente "${clean}".`);
  }
  users.push({ username: clean, hash: hashPassword(pw) });
  await writeSheet(TAB, [HEADER, ...users.map((u) => [u.username, u.hash])]);
  existsCache = null;
  return users.map((u) => ({ username: u.username }));
}

export async function resetPassword(username: unknown, newPassword: unknown): Promise<AdminUser[]> {
  if (typeof username !== "string" || !username.trim()) throw new DatiNonValidi("Username obbligatorio.");
  const pw = controllaNuovaPassword(newPassword);
  const users = await readUsers();
  const idx = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (idx < 0) throw new DatiNonValidi(`Utente "${username}" non trovato: ricarica la pagina.`);
  users[idx] = { ...users[idx], hash: hashPassword(pw) };
  await writeSheet(TAB, [HEADER, ...users.map((u) => [u.username, u.hash])]);
  return users.map((u) => ({ username: u.username }));
}

/**
 * Reimposta anche l'account principale configurato su Vercel. In quel caso
 * viene creato un override nel foglio Utenti: da quel momento la password
 * scelta qui ha precedenza su quella storica salvata nell'ambiente.
 */
export async function setRecoveredPassword(username: string, newPassword: string): Promise<void> {
  if (!newPassword || newPassword.length < 8) {
    throw new Error("La password deve avere almeno 8 caratteri");
  }

  const users = await readUsers();
  const idx = users.findIndex((u) => u.username.toLowerCase() === username.toLowerCase());
  if (idx >= 0) {
    users[idx] = { ...users[idx], hash: hashPassword(newPassword) };
  } else if (process.env.ADMIN_USER?.toLowerCase() === username.toLowerCase()) {
    users.push({ username: process.env.ADMIN_USER, hash: hashPassword(newPassword) });
  } else {
    throw new Error("Account non trovato");
  }

  await writeSheet(TAB, [HEADER, ...users.map((u) => [u.username, u.hash])]);
}

export async function removeUser(username: string): Promise<AdminUser[]> {
  // La riga omonima dell'account principale contiene la password scelta con
  // il recupero: toglierla riattiverebbe in silenzio quella vecchia, magari
  // proprio quella che si era voluto revocare.
  if (isAccountPrincipale(username)) {
    throw new DatiNonValidi("L'account principale non si può revocare da qui: è configurato su Vercel.");
  }
  const users = await readUsers();
  const remaining = users.filter((u) => u.username.toLowerCase() !== username.toLowerCase());
  // Senza questo controllo, uno username sbagliato (stato dell'interfaccia
  // non aggiornato, un altro amministratore l'ha già tolto) tornava 200 con
  // l'elenco invariato: sembrava un account revocato con successo, e non lo
  // era — vedi deleteDevice in devices.ts per lo stesso controllo.
  if (remaining.length === users.length) {
    throw new DatiNonValidi(`Utente "${username}" non trovato: ricarica la pagina.`);
  }
  await writeSheet(TAB, [HEADER, ...remaining.map((u) => [u.username, u.hash])]);
  existsCache = null;
  return remaining.map((u) => ({ username: u.username }));
}

/** Verifica le credenziali contro gli utenti autorizzati salvati nel foglio. */
export async function verifySheetCredential(username: string, password: string): Promise<boolean> {
  const users = await readUsers();
  const match = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  const ok = verifyPassword(password, match?.hash ?? hashAVuoto());
  return Boolean(match) && ok;
}

/** Distingue un account assente da una password errata. */
export async function verifySheetCredentialState(
  username: string,
  password: string
): Promise<"absent" | "valid" | "invalid"> {
  const users = await readUsers();
  const match = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
  const ok = verifyPassword(password, match?.hash ?? hashAVuoto());
  if (!match) return "absent";
  return ok ? "valid" : "invalid";
}

/** Account recuperabili e versione segreta della loro credenziale corrente. */
export async function listRecoverableAccounts(): Promise<RecoverableAccount[]> {
  const users = await readUsers();
  const accounts = users.map((u) => ({
    username: u.username,
    version: createHash("sha256").update(`sheet:${u.hash}`).digest("base64url"),
  }));

  const envUser = process.env.ADMIN_USER?.trim();
  const envPass = process.env.ADMIN_PASSWORD;
  if (envUser && envPass && !accounts.some((u) => u.username.toLowerCase() === envUser.toLowerCase())) {
    accounts.unshift({
      username: envUser,
      version: createHash("sha256").update(`env:${envPass}`).digest("base64url"),
    });
  }

  return accounts;
}
