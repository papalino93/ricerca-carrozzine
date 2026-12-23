import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { DatiNonValidi, leggiCorpo, rispostaErrore } from "@/lib/impostazioni-validazione";
import {
  authCookieOptions,
  createSessionToken,
  currentCredential,
  readSessionToken,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/session";
import { disableTwoFactor } from "@/lib/twofactor";
import { addUser, listUsers, removeUser, resetPassword } from "@/lib/users";

export const runtime = "nodejs";

// Protetta dal proxy E da un controllo proprio in ogni gestore (difesa in
// profondità): il matcher del proxy è una singola regex scritta a mano, e
// questa rotta può creare account amministratore — non deve dipendere da
// un solo punto di controllo.
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const users = await listUsers();
    return NextResponse.json({ users });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { username, password } = await leggiCorpo(req);
    const users = await addUser(username, password);
    registraAttivita(req, { azione: "Utente creato", oggetto: `Utente ${String(username).trim()}` });
    return NextResponse.json({ users });
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function PATCH(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { username, password } = await leggiCorpo(req);
    const users = await resetPassword(username, password);
    registraAttivita(req, { azione: "Password reimpostata", oggetto: `Utente ${String(username).trim()}` });
    const res = NextResponse.json({ users });
    // Cambiare la password chiude le sessioni aperte di quell'account (vedi
    // revalidateSession): chi cambia la PROPRIA, da qui, resta dentro.
    const current = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value)?.username;
    if (current && typeof username === "string" && current.toLowerCase() === username.trim().toLowerCase()) {
      res.cookies.set(
        SESSION_COOKIE,
        createSessionToken(current, await currentCredential(current)),
        authCookieOptions(SESSION_MAX_AGE)
      );
    }
    return res;
  } catch (err) {
    return rispostaErrore(err);
  }
}

export async function DELETE(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const username = req.nextUrl.searchParams.get("username");
    if (!username) throw new DatiNonValidi("Username obbligatorio.");
    // Revocare il proprio account chiuderebbe fuori chi sta lavorando nel
    // giro di pochi minuti (vedi la rivalidazione in proxy.ts): lo si blocca
    // anche qui, non solo nascondendo il pulsante.
    const current = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value)?.username;
    if (current?.toLowerCase() === username.trim().toLowerCase()) {
      throw new DatiNonValidi("Non puoi revocare il tuo stesso accesso: chiedilo a un altro utente.");
    }
    const users = await removeUser(username);
    registraAttivita(req, { azione: "Utente rimosso", oggetto: `Utente ${username}` });
    // Best-effort: se lo username venisse riassegnato in futuro a un'altra
    // persona, non deve ereditare il secret 2FA di chi non ha più accesso.
    await disableTwoFactor(username).catch(() => {});
    return NextResponse.json({ users });
  } catch (err) {
    return rispostaErrore(err);
  }
}
