import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requirePassword } from "@/lib/password-confirm";
import { readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { regenerateBackupCodes } from "@/lib/twofactor";

export const runtime = "nodejs";

// Nuovi codici di recupero senza dover scansionare di nuovo il QR code su
// tutti i telefoni: i codici precedenti smettono di funzionare.
export async function POST(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Sessione scaduta: accedi di nuovo." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const denied = await requirePassword(session.username, body?.password);
  if (denied) return denied;

  try {
    const backupCodes = await regenerateBackupCodes(session.username);
    if (!backupCodes) {
      return NextResponse.json({ error: "Il 2FA non è attivo sul tuo account." }, { status: 409 });
    }
    registraAttivita(req, { azione: "Codici di riserva 2FA rigenerati", oggetto: `Utente ${session.username}` });
    return NextResponse.json({ backupCodes });
  } catch (err) {
    console.error("Rigenerazione codici di recupero non riuscita:", err);
    return NextResponse.json(
      { error: "Non è stato possibile creare i nuovi codici. Riprova tra poco." },
      { status: 500 }
    );
  }
}
