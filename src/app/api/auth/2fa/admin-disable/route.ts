import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { disableTwoFactor } from "@/lib/twofactor";

export const runtime = "nodejs";

// Via di fuga per chi perde sia il telefono sia i codici di recupero: un
// altro utente autorizzato disattiva il 2FA per suo conto, allo stesso
// livello di fiducia già richiesto per resettare la password altrui in
// /api/utenti (nessun ruolo separato "admin" esiste in questo gestionale).
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  const body = (await req.json().catch(() => null)) as { username?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  if (!username) return NextResponse.json({ error: "Username obbligatorio" }, { status: 400 });

  // Sul proprio account si passa da /api/auth/2fa/disable, che chiede la
  // password: da qui la si sarebbe potuta aggirare.
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (session?.username.toLowerCase() === username.toLowerCase()) {
    return NextResponse.json(
      { error: "Per il tuo account usa la scheda Sicurezza: serve la tua password." },
      { status: 403 }
    );
  }

  try {
    await disableTwoFactor(username);
    registraAttivita(req, { azione: "2FA disattivata", oggetto: `Utente ${username}` });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Disattivazione 2FA per un altro utente non riuscita:", err);
    return NextResponse.json(
      { error: "Non è stato possibile disattivare il 2FA. Riprova tra poco." },
      { status: 500 }
    );
  }
}
