import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { AttemptLimiter, clientIp, waitLabel } from "@/lib/auth-throttle";
import { verifyCredentials } from "@/lib/basic-auth";
import {
  authCookieOptions,
  createSessionToken,
  currentCredential,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/session";
import {
  createPendingTwoFactorToken,
  getTwoFactorState,
  isTrustedDevice,
  PENDING_2FA_COOKIE,
  PENDING_2FA_MAX_AGE,
  TRUSTED_DEVICE_COOKIE,
} from "@/lib/twofactor";

export const runtime = "nodejs";

// Due contatori (vedi auth-throttle.ts): IP+username ferma chi insiste su un
// account, il solo IP chi ne prova molti. Il secondo è largo perché tutto il
// negozio esce su Internet con lo stesso indirizzo.
const perAccount = new AttemptLimiter({ free: 5, baseMs: 30_000, maxMs: 5 * 60_000, forgetMs: 30 * 60_000 });
const perIp = new AttemptLimiter({ free: 40, baseMs: 30_000, maxMs: 5 * 60_000, forgetMs: 15 * 60_000 });

function tooMany(seconds: number, error: string) {
  return NextResponse.json(
    { error, retryAfter: seconds },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}

function sheetsUnavailable() {
  return NextResponse.json(
    { error: "Non riusciamo a verificare l'accesso: Google Sheets non risponde. Riprova tra qualche secondo." },
    { status: 503, headers: { "Retry-After": "5" } }
  );
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Richiesta non valida" }, { status: 400 });
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    return NextResponse.json({ error: "Inserisci username e password" }, { status: 400 });
  }

  const ip = clientIp(req);
  const accountKey = `${ip}|${username.slice(0, 100).toLowerCase()}`;
  const wait = Math.max(perAccount.retryAfter(accountKey), perIp.retryAfter(ip));
  if (wait > 0) return tooMany(wait, `Troppi tentativi non riusciti. Riprova tra ${waitLabel(wait)}.`);

  perAccount.register(accountKey);
  perIp.register(ip);
  const result = await verifyCredentials(username, password, { fresh: true });
  if (result !== "negato") {
    perIp.undo(ip);
    if (result === "ok") perAccount.reset(accountKey);
    else perAccount.undo(accountKey);
  }

  if (result === "verifica-fallita") return sheetsUnavailable();
  if (result !== "ok") {
    const pause = perAccount.retryAfter(accountKey);
    if (pause > 0) {
      return tooMany(pause, `Username o password non corretti. Riprova tra ${waitLabel(pause)}.`);
    }
    return NextResponse.json({ error: "Username o password non corretti" }, { status: 401 });
  }

  try {
    // Se Google Sheets non risponde, NON si assume "2FA disattivo": vedi
    // getTwoFactorState.
    const [twoFactor, credential] = await Promise.all([
      getTwoFactorState(username),
      currentCredential(username),
    ]);
    if (twoFactor === "verifica-fallita") return sheetsUnavailable();

    const trusted = isTrustedDevice(
      req.cookies.get(TRUSTED_DEVICE_COOKIE)?.value,
      username,
      twoFactor.fingerprint
    );
    if (twoFactor.enabled && !trusted) {
      const response = NextResponse.json({ requiresTwoFactor: true });
      response.cookies.set(
        PENDING_2FA_COOKIE,
        createPendingTwoFactorToken(username, credential),
        authCookieOptions(PENDING_2FA_MAX_AGE)
      );
      return response;
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.set(
      SESSION_COOKIE,
      createSessionToken(username, credential),
      authCookieOptions(SESSION_MAX_AGE)
    );
    registraAttivita(req, { azione: "Accesso", chi: username });
    return response;
  } catch (err) {
    console.error("Creazione sessione non riuscita:", err);
    return NextResponse.json(
      { error: "Accesso non configurato correttamente: contatta l’amministratore." },
      { status: 500 }
    );
  }
}
