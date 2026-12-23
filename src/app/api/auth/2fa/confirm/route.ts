import { NextRequest, NextResponse } from "next/server";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { registraAttivita } from "@/lib/attivita";
import { verifyTotp } from "@/lib/totp";
import { confirmTwoFactorSetup, readSetupToken, SETUP_2FA_COOKIE } from "@/lib/twofactor";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Sessione scaduta: accedi di nuovo." }, { status: 401 });
  }

  const setup = readSetupToken(req.cookies.get(SETUP_2FA_COOKIE)?.value);
  if (!setup || setup.username.toLowerCase() !== session.username.toLowerCase()) {
    return NextResponse.json(
      { error: "Sono passati più di 10 minuti: ricomincia l'attivazione.", expired: true },
      { status: 400 }
    );
  }

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || !verifyTotp(setup.secret, body.code)) {
    return NextResponse.json(
      {
        error:
          "Codice non valido. Usa quello mostrato adesso dall'app e controlla che data e ora del telefono siano impostate in automatico.",
      },
      { status: 400 }
    );
  }

  try {
    const backupCodes = await confirmTwoFactorSetup(session.username, setup.secret);
    registraAttivita(req, { azione: "2FA attivata", oggetto: `Utente ${session.username}` });
    const response = NextResponse.json({ backupCodes });
    response.cookies.delete(SETUP_2FA_COOKIE);
    return response;
  } catch (err) {
    console.error("Attivazione 2FA non riuscita:", err);
    return NextResponse.json(
      { error: "Non è stato possibile salvare l'attivazione. Riprova tra poco." },
      { status: 500 }
    );
  }
}
