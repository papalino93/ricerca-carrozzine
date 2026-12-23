import "server-only";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { accountStillExists, listRecoverableAccounts, type RecoverableAccount } from "./users";

export const SESSION_COOKIE = "medical_center_session";
export const SESSION_MAX_AGE = 60 * 60 * 12;

/** Ogni quanto ricontrollare, mentre la sessione è in uso, che l'account
 * esista ancora (vedi needsRevalidation): non a ogni richiesta — sarebbe
 * una chiamata a Google Sheets su ogni pagina, immagine e chiamata API di
 * chiunque stia usando il gestionale — ma abbastanza spesso perché
 * rimuovere un utente o revocare un accesso abbia effetto in minuti,
 * non fino a 12 ore dopo. */
export const SESSION_REVALIDATE_MS = 15 * 60 * 1000;

export interface SessionPayload {
  username: string;
  expiresAt: number;
  /** Ultima volta che si è confermato (contro Google Sheets) che l'account
   * esiste ancora. Assente nei token creati prima di questo campo: trattata
   * come "va rivalidata subito", non come sessione non valida. */
  verifiedAt?: number;
  /** Impronta della password in uso al momento dell'accesso. Se nel
   * frattempo la password è cambiata, la sessione si chiude alla prossima
   * rivalidazione: altrimenti chi fosse entrato con una password rubata
   * resterebbe dentro anche dopo il cambio, rinnovandosi all'infinito.
   * Assente nei token precedenti: la si aggiunge alla prima rivalidazione,
   * senza disconnettere nessuno. */
  credential?: string;
}

/** Attributi comuni a tutti i cookie di accesso. */
export function authCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

function sessionSecret(): Buffer {
  const dedicatedSecret = process.env.AUTH_SESSION_SECRET;
  if (dedicatedSecret && dedicatedSecret.length < 32) {
    throw new Error("AUTH_SESSION_SECRET deve contenere almeno 32 caratteri");
  }

  // La chiave dedicata resta la configurazione consigliata. Il fallback
  // permette però un rilascio compatibile con i progetti già configurati:
  // deriva una chiave separata dalla password amministratore senza mai
  // inserirla nel cookie. Cambiare ADMIN_PASSWORD invalida anche le sessioni.
  const source = dedicatedSecret ?? process.env.ADMIN_PASSWORD;
  if (!source) {
    throw new Error("Configura AUTH_SESSION_SECRET oppure ADMIN_PASSWORD");
  }
  return createHash("sha256").update(`medical-center-session:${source}`).digest();
}

function signature(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function createSessionToken(username: string, credential?: string): string {
  const payload: SessionPayload = {
    username,
    expiresAt: Date.now() + SESSION_MAX_AGE * 1000,
    verifiedAt: Date.now(),
    ...(credential ? { credential } : {}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${signature(encoded)}`;
}

export function readSessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const [encoded, received] = token.split(".");
  if (!encoded || !received) return null;

  try {
    const expected = signature(encoded);
    const receivedBytes = Buffer.from(received, "utf8");
    const expectedBytes = Buffer.from(expected, "utf8");
    if (
      receivedBytes.length !== expectedBytes.length ||
      !timingSafeEqual(receivedBytes, expectedBytes)
    ) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.username || !Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

/** True se è ora di ricontrollare contro Google Sheets che l'account di
 * questa sessione esista ancora (vedi SESSION_REVALIDATE_MS). I token
 * creati prima dell'aggiunta di "verifiedAt" non ce l'hanno: si
 * rivalidano alla prima occasione invece di restare per sempre esenti. */
export function needsRevalidation(payload: SessionPayload): boolean {
  return !payload.verifiedAt || Date.now() - payload.verifiedAt > SESSION_REVALIDATE_MS;
}

/**
 * Impronta della credenziale attuale dell'account, o undefined se non si può
 * leggere (Google non risponde, account senza password nota). Undefined non
 * blocca mai l'accesso: l'impronta verrà aggiunta alla rivalidazione.
 */
export async function currentCredential(username: string): Promise<string | undefined> {
  try {
    return versionOf(await listRecoverableAccounts(), username);
  } catch {
    return undefined;
  }
}

// Una pagina con molte immagini genera decine di richieste quasi simultanee,
// tutte con la stessa sessione da rivalidare: le successive riusano
// l'elenco appena letto invece di interrogare Google ognuna per conto suo.
const ACCOUNTS_CACHE_MS = 60_000;
let accountsCache: { accounts: RecoverableAccount[]; expires: number } | null = null;

function versionOf(accounts: RecoverableAccount[], username: string): string | undefined {
  return accounts.find((a) => a.username.toLowerCase() === username.toLowerCase())?.version;
}

/**
 * Ricontrolla la sessione contro gli account attuali. Restituisce il token
 * rinnovato, oppure null se l'accesso va chiuso (account rimosso o password
 * cambiata). Lancia se Google Sheets non risponde: decide il chiamante.
 */
export async function revalidateSession(payload: SessionPayload): Promise<string | null> {
  if (!accountsCache || accountsCache.expires <= Date.now()) {
    accountsCache = { accounts: await listRecoverableAccounts(), expires: Date.now() + ACCOUNTS_CACHE_MS };
  }
  const version = versionOf(accountsCache.accounts, payload.username);
  // Non in elenco: resta valido solo l'account d'ambiente (es. ADMIN_USER
  // configurato senza password), come già stabilisce accountStillExists.
  if (!version) return (await accountStillExists(payload.username)) ? createSessionToken(payload.username) : null;
  if (payload.credential && payload.credential !== version) return null;
  return createSessionToken(payload.username, version);
}
