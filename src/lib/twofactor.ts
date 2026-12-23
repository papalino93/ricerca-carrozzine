import "server-only";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { readSheet, writeSheet } from "./sheets";
import { generateBackupCodes, matchTotpStep, verifyBackupCode } from "./totp";

const TAB = "TOTP2FA";
const HEADER = ["Username", "Secret", "BackupCodes", "Confirmed"];

interface TwoFactorRecord {
  username: string;
  secret: string;
  backupCodes: string[];
  confirmed: boolean;
}

async function readRecords(): Promise<TwoFactorRecord[]> {
  const rows = await readSheet(TAB);
  return rows
    .slice(1)
    .filter((row) => row.length > 0 && row[0])
    .map((row) => ({
      username: row[0],
      secret: row[1] ?? "",
      backupCodes: (row[2] ?? "")
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean),
      confirmed: row[3] === "1",
    }));
}

async function writeRecords(records: TwoFactorRecord[]): Promise<void> {
  await writeSheet(TAB, [
    HEADER,
    ...records.map((r) => [r.username, r.secret, r.backupCodes.join(","), r.confirmed ? "1" : "0"]),
  ]);
}

export interface TwoFactorState {
  enabled: boolean;
  /** Impronta della configurazione attuale (vedi createTrustedDeviceToken). */
  fingerprint: string;
}

/** Ultimo stato CONFERMATO (non da un fallback) per utente. */
const STATE_CACHE_MS = 300_000;
const stateCache = new Map<string, { state: TwoFactorState; expires: number }>();

/**
 * Stato del 2FA per la verifica al login: se Google Sheets non risponde, non
 * si può semplicemente assumere "2FA disattivo" — chi ha il 2FA attivo
 * entrerebbe con la sola password durante un banale intoppo di rete verso
 * Google, saltando del tutto il secondo fattore. Si usa invece l'ultimo
 * stato confermato per questo utente, se recente; altrimenti si segnala
 * "verifica-fallita" e tocca al chiamante decidere (di norma, bloccare).
 *
 * preferCache: per chi si presenta con Basic Auth a ogni singola richiesta,
 * dove rileggere il foglio ogni volta consumerebbe la quota di Google.
 */
export async function getTwoFactorState(
  username: string,
  options?: { preferCache?: boolean }
): Promise<TwoFactorState | "verifica-fallita"> {
  const key = username.toLowerCase();
  const cached = stateCache.get(key);
  const recent = cached && cached.expires > Date.now() ? cached.state : null;
  if (options?.preferCache && recent) return recent;
  try {
    const record = (await readRecords()).find((r) => r.username.toLowerCase() === key);
    const state = {
      enabled: Boolean(record?.confirmed),
      fingerprint: record?.confirmed ? secretFingerprint(record.secret) : "",
    };
    if (stateCache.size >= 500) stateCache.clear();
    stateCache.set(key, { state, expires: Date.now() + STATE_CACHE_MS });
    return state;
  } catch {
    return recent ?? "verifica-fallita";
  }
}

/** Elenco degli utenti con 2FA attivo, per mostrarlo in Impostazioni > Utenti. */
export async function listTwoFactorUsernames(): Promise<string[]> {
  const records = await readRecords();
  return records.filter((r) => r.confirmed).map((r) => r.username);
}

/**
 * Conferma l'attivazione: salva il secret (finora tenuto solo nel cookie di
 * setup, mai scritto prima d'ora) e genera i codici di recupero. Restituisce
 * i codici in chiaro: è l'unica volta in cui saranno visibili.
 */
export async function confirmTwoFactorSetup(username: string, secret: string): Promise<string[]> {
  const generated = generateBackupCodes();
  const records = await readRecords();
  const idx = records.findIndex((r) => r.username.toLowerCase() === username.toLowerCase());
  const record: TwoFactorRecord = {
    username,
    secret,
    backupCodes: generated.map((g) => g.hash),
    confirmed: true,
  };
  if (idx >= 0) records[idx] = record;
  else records.push(record);
  await writeRecords(records);
  stateCache.delete(username.toLowerCase());
  return generated.map((g) => g.code);
}

export async function disableTwoFactor(username: string): Promise<void> {
  const records = await readRecords();
  const remaining = records.filter((r) => r.username.toLowerCase() !== username.toLowerCase());
  if (remaining.length !== records.length) await writeRecords(remaining);
  stateCache.delete(username.toLowerCase());
}

/** Sostituisce i codici di recupero lasciando invariata l'app sul telefono.
 * Null se nel frattempo il 2FA è stato disattivato. */
export async function regenerateBackupCodes(username: string): Promise<string[] | null> {
  const records = await readRecords();
  const record = records.find((r) => r.username.toLowerCase() === username.toLowerCase());
  if (!record?.confirmed) return null;
  const generated = generateBackupCodes();
  record.backupCodes = generated.map((g) => g.hash);
  await writeRecords(records);
  return generated.map((g) => g.code);
}

export type TwoFactorCheck =
  | { ok: true; backupCodesLeft?: number }
  | { ok: false; reason: "errato" | "gia-usato" | "non-attivo" };

// Un codice dell'app vale fino a 90 secondi: senza ricordare l'ultimo usato,
// chi lo sbirciasse dallo schermo potrebbe rientrarci subito dopo. In memoria
// e non sul foglio: salvarlo vorrebbe dire riscrivere l'intera scheda
// TOTP2FA a ogni accesso, col rischio di cancellare un'attivazione fatta
// nello stesso istante. Vale quindi per istanza serverless.
const lastTotpStep = new Map<string, number>();
// Codici di recupero in corso di consumo: due richieste contemporanee con lo
// stesso codice lo leggerebbero entrambe prima che sia tolto dal foglio.
const consumingBackupCodes = new Set<string>();

/** Verifica un codice a 6 cifre (TOTP) o un codice di recupero a 10 cifre
 * (che viene consumato subito, essendo monouso). */
export async function verifyTwoFactorCode(username: string, code: string): Promise<TwoFactorCheck> {
  const digits = code.replace(/\D/g, "");
  const key = username.toLowerCase();
  const records = await readRecords();
  const record = records.find((r) => r.username.toLowerCase() === key);
  if (!record?.confirmed) return { ok: false, reason: "non-attivo" };

  if (digits.length === 6) {
    const step = matchTotpStep(record.secret, digits);
    if (step === null) return { ok: false, reason: "errato" };
    const stepKey = `${key}:${secretFingerprint(record.secret)}`;
    if (step <= (lastTotpStep.get(stepKey) ?? 0)) return { ok: false, reason: "gia-usato" };
    lastTotpStep.set(stepKey, step);
    return { ok: true };
  }
  if (digits.length !== 10) return { ok: false, reason: "errato" };

  const used = record.backupCodes.find((hash) => verifyBackupCode(digits, hash));
  if (!used || consumingBackupCodes.has(used)) return { ok: false, reason: "errato" };

  consumingBackupCodes.add(used);
  try {
    record.backupCodes = record.backupCodes.filter((hash) => hash !== used);
    await writeRecords(records);
  } catch (err) {
    // Non è stato consumato davvero: deve restare utilizzabile.
    consumingBackupCodes.delete(used);
    throw err;
  }
  return { ok: true, backupCodesLeft: record.backupCodes.length };
}

// --- Token firmati (cookie), sullo stesso schema di session.ts/recovery.ts ---

function twoFactorSecret(): Buffer {
  const source = process.env.AUTH_SESSION_SECRET ?? process.env.ADMIN_PASSWORD;
  if (!source) throw new Error("Configura AUTH_SESSION_SECRET oppure ADMIN_PASSWORD");
  return createHash("sha256").update(`medical-center-2fa:${source}`).digest();
}

// "kind" separa gli scopi dei token (pending login / setup / dispositivo
// fidato): senza, un token rubato per uno scopo sarebbe valido anche per gli
// altri, avendo tutti la stessa firma.
function sign(kind: string, payload: string): string {
  return createHmac("sha256", twoFactorSecret()).update(`${kind}:${payload}`).digest("base64url");
}

/** Impronta non reversibile del secret: cambia quando il 2FA viene
 * riconfigurato, senza rivelare nulla del secret stesso. */
function secretFingerprint(secret: string): string {
  return sign("fingerprint", secret).slice(0, 16);
}

interface TokenPayload {
  expiresAt: number;
  [key: string]: unknown;
}

function encodeToken(kind: string, payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${sign(kind, encoded)}`;
}

function decodeToken<T extends TokenPayload>(kind: string, token: string | undefined): T | null {
  if (!token) return null;
  const [encoded, received] = token.split(".");
  if (!encoded || !received) return null;
  try {
    const expected = sign(kind, encoded);
    const a = Buffer.from(received, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (!Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Cookie temporaneo che autorizza SOLO il secondo passo del login (il
 * codice 2FA), mai l'accesso vero e proprio al gestionale. */
export const PENDING_2FA_COOKIE = "medical_center_2fa_pending";
export const PENDING_2FA_MAX_AGE = 5 * 60;

export function createPendingTwoFactorToken(username: string, credential?: string): string {
  return encodeToken("pending", { username, credential, expiresAt: Date.now() + PENDING_2FA_MAX_AGE * 1000 });
}

export function readPendingTwoFactorToken(
  token: string | undefined
): { username: string; credential?: string } | null {
  const payload = decodeToken<TokenPayload & { username: string; credential?: string }>("pending", token);
  return payload ? { username: payload.username, credential: payload.credential } : null;
}

/** Cookie temporaneo usato solo durante l'attivazione: il secret non viene
 * scritto nel foglio finché l'utente non conferma con un codice valido, per
 * non rischiare di sostituire un 2FA già funzionante con uno mai confermato. */
export const SETUP_2FA_COOKIE = "medical_center_2fa_setup";
export const SETUP_2FA_MAX_AGE = 10 * 60;

export function createSetupToken(username: string, secret: string): string {
  return encodeToken("setup", { username, secret, expiresAt: Date.now() + SETUP_2FA_MAX_AGE * 1000 });
}

export function readSetupToken(token: string | undefined): { username: string; secret: string } | null {
  const payload = decodeToken<TokenPayload & { username: string; secret: string }>("setup", token);
  return payload ? { username: payload.username, secret: payload.secret } : null;
}

/** Cookie "ricordami" per dispositivo: salta il secondo passo per 30 giorni
 * su questo browser. È per-dispositivo, non per-utente: un altro telefono o
 * PC dello stesso utente richiederà comunque il codice la prima volta.
 *
 * Il token porta l'impronta della configurazione 2FA in uso: riconfigurando
 * il 2FA (telefono perso o rubato) i dispositivi ricordati prima vanno
 * confermati di nuovo. I token emessi prima di questo campo restano validi
 * fino alla loro scadenza naturale, al massimo 30 giorni. */
export const TRUSTED_DEVICE_COOKIE = "medical_center_2fa_trusted";
export const TRUSTED_DEVICE_MAX_AGE = 30 * 24 * 60 * 60;

export function createTrustedDeviceToken(username: string, fingerprint: string): string {
  return encodeToken("trusted", {
    username,
    fingerprint,
    expiresAt: Date.now() + TRUSTED_DEVICE_MAX_AGE * 1000,
  });
}

export function isTrustedDevice(token: string | undefined, username: string, fingerprint: string): boolean {
  const payload = decodeToken<TokenPayload & { username: string; fingerprint?: string }>("trusted", token);
  if (!payload || payload.username.toLowerCase() !== username.toLowerCase()) return false;
  return !payload.fingerprint || payload.fingerprint === fingerprint;
}
