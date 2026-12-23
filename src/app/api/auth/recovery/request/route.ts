import { NextResponse } from "next/server";
import { listRecoverableAccounts } from "@/lib/users";
import { recoveryConfigured, TOKEN_MAX_AGE_MS } from "@/lib/recovery";
import { sendRecoveryEmail } from "@/lib/recovery-email";
import { waitLabel } from "@/lib/auth-throttle";

export const runtime = "nodejs";

// Stesso indirizzo fisso già usato in proxy.ts/layout.tsx: MAI l'origine
// della richiesta (req.nextUrl.origin deriva dall'header Host, che il
// chiamante controlla) per un link che finisce dentro un'email di
// recupero accesso — altrimenti chi chiama questa rotta senza autenticarsi
// (è per forza pubblica: serve a chi ha perso l'accesso) potrebbe far
// puntare il link firmato a un dominio proprio invece che al gestionale.
const SITE_URL = "https://medical-center-scandicci.vercel.app";

// Un solo invio alla volta per tutti, non per indirizzo IP: la rotta è
// pubblica e l'email è sempre la stessa, agli stessi destinatari. Con un
// limite per IP, cambiando indirizzo si potevano riempire le caselle di
// posta ed esaurire la quota gratuita di Resend. L'intervallo coincide con la
// durata dei collegamenti: se bisogna attendere, un'email valida c'è già.
// In memoria, quindi per istanza serverless.
let lastSentAt = 0;

export async function POST() {
  if (!recoveryConfigured()) {
    return NextResponse.json(
      { error: "Il recupero via email non è configurato. Chiedi a un collega di reimpostarti la password." },
      { status: 503 }
    );
  }

  const waitSeconds = Math.ceil((lastSentAt + TOKEN_MAX_AGE_MS - Date.now()) / 1000);
  if (waitSeconds > 0) {
    return NextResponse.json(
      {
        error: `Un'email di recupero è già stata inviata da poco: controlla la posta, anche nello spam. Potrai richiederne un'altra tra ${waitLabel(waitSeconds)}.`,
      },
      { status: 429, headers: { "Retry-After": String(waitSeconds) } }
    );
  }

  const previous = lastSentAt;
  lastSentAt = Date.now();
  try {
    const accounts = await listRecoverableAccounts();
    const origin = process.env.APP_URL?.replace(/\/$/, "") || SITE_URL;
    await sendRecoveryEmail(accounts, origin);
    return NextResponse.json({ ok: true });
  } catch (error) {
    lastSentAt = previous;
    console.error("Recupero accesso non riuscito:", error);
    return NextResponse.json(
      { error: "Non è stato possibile inviare l'email. Riprova tra qualche minuto." },
      { status: 503 }
    );
  }
}
