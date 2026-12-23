import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { checkRecoveryToken } from "@/lib/recovery";
import { setRecoveredPassword } from "@/lib/users";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  if (typeof body?.token !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
  }
  if (body.password.length < 8) {
    return NextResponse.json({ error: "Usa una password di almeno 8 caratteri" }, { status: 400 });
  }
  if (body.password.length > 200) {
    return NextResponse.json({ error: "Password troppo lunga: usa al massimo 200 caratteri" }, { status: 400 });
  }

  const account = await checkRecoveryToken(body.token);
  if (account === "verifica-fallita") {
    return NextResponse.json(
      { error: "Google Sheets non risponde: la password non è stata cambiata. Riprova tra qualche secondo." },
      { status: 503, headers: { "Retry-After": "5" } }
    );
  }
  if (account === "non-valido") {
    return NextResponse.json({ error: "Collegamento scaduto o già utilizzato", expired: true }, { status: 400 });
  }

  try {
    await setRecoveredPassword(account.username, body.password);
    registraAttivita(req, { azione: "Password recuperata via email", chi: account.username });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Cambio password non riuscito:", error);
    return NextResponse.json({ error: "Non è stato possibile aggiornare la password. Riprova." }, { status: 500 });
  }
}
