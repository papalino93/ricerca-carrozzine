import { NextRequest, NextResponse } from "next/server";
import { requirePassword } from "@/lib/password-confirm";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { registraAttivita } from "@/lib/attivita";
import { disableTwoFactor } from "@/lib/twofactor";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Sessione scaduta: accedi di nuovo." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const denied = await requirePassword(session.username, body?.password);
  if (denied) return denied;

  try {
    await disableTwoFactor(session.username);
    registraAttivita(req, { azione: "2FA disattivata", oggetto: `Utente ${session.username}` });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Disattivazione 2FA non riuscita:", err);
    return NextResponse.json(
      { error: "Non è stato possibile disattivare il 2FA: è ancora attivo. Riprova tra poco." },
      { status: 500 }
    );
  }
}
