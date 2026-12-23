import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { AttemptLimiter, clientIp, waitLabel } from "@/lib/auth-throttle";
import { authCookieOptions, createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";
import {
  createTrustedDeviceToken,
  getTwoFactorState,
  PENDING_2FA_COOKIE,
  readPendingTwoFactorToken,
  TRUSTED_DEVICE_COOKIE,
  TRUSTED_DEVICE_MAX_AGE,
  verifyTwoFactorCode,
  type TwoFactorCheck,
} from "@/lib/twofactor";

export const runtime = "nodejs";

// Qui arriva solo chi ha già dato la password giusta, quindi un limite anche
// sul solo username è accettabile: serve contro chi conosce la password e
// cambia indirizzo a ogni prova. È largo, così chi sbaglia da un'altra rete
// non ferma subito il titolare; i dispositivi ricordati non passano di qui.
const perDevice = new AttemptLimiter({ free: 5, baseMs: 30_000, maxMs: 5 * 60_000, forgetMs: 15 * 60_000 });
const perAccount = new AttemptLimiter({ free: 50, baseMs: 60_000, maxMs: 5 * 60_000, forgetMs: 60 * 60_000 });

function tooMany(seconds: number, prefix: string) {
  return NextResponse.json(
    { error: `${prefix} Riprova tra ${waitLabel(seconds)}.`, retryAfter: seconds },
    { status: 429, headers: { "Retry-After": String(seconds) } }
  );
}

/** expired: true dice alla pagina di tornare al primo passo. */
function restartLogin(error: string) {
  const response = NextResponse.json({ error, expired: true }, { status: 401 });
  response.cookies.delete(PENDING_2FA_COOKIE);
  return response;
}

export async function POST(req: NextRequest) {
  const pending = readPendingTwoFactorToken(req.cookies.get(PENDING_2FA_COOKIE)?.value);
  if (!pending) return restartLogin("È passato troppo tempo: inserisci di nuovo la password.");

  const body = (await req.json().catch(() => null)) as { code?: unknown; remember?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim().slice(0, 40) : "";
  if (!code) return NextResponse.json({ error: "Inserisci il codice" }, { status: 400 });

  // In minuscolo: lo username nel cookie conserva la scrittura digitata al
  // login, e ogni variante di maiuscole avrebbe altrimenti il suo contatore.
  const accountKey = pending.username.toLowerCase();
  const deviceKey = `${clientIp(req)}|${accountKey}`;
  const wait = Math.max(perDevice.retryAfter(deviceKey), perAccount.retryAfter(accountKey));
  if (wait > 0) return tooMany(wait, "Troppi codici errati.");

  perDevice.register(deviceKey);
  perAccount.register(accountKey);
  const forgive = () => {
    perDevice.undo(deviceKey);
    perAccount.undo(accountKey);
  };

  let check: TwoFactorCheck;
  try {
    check = await verifyTwoFactorCode(pending.username, code);
  } catch {
    forgive();
    return NextResponse.json(
      { error: "Non riusciamo a verificare il codice: Google Sheets non risponde. Riprova tra qualche secondo." },
      { status: 503, headers: { "Retry-After": "5" } }
    );
  }

  if (!check.ok) {
    if (check.reason === "non-attivo") {
      forgive();
      return restartLogin("La verifica in due passaggi è stata disattivata: accedi di nuovo.");
    }
    if (check.reason === "gia-usato") {
      forgive();
      return NextResponse.json(
        { error: "Questo codice è già stato usato: aspetta che l'app ne mostri uno nuovo." },
        { status: 401 }
      );
    }
    const pause = perDevice.retryAfter(deviceKey);
    if (pause > 0) return tooMany(pause, "Codice non valido.");
    return NextResponse.json({ error: "Codice non valido" }, { status: 401 });
  }
  perDevice.reset(deviceKey);
  perAccount.undo(accountKey);

  registraAttivita(req, { azione: "Accesso", chi: pending.username, dettaglio: "Con codice 2FA" });
  const response = NextResponse.json({ ok: true, backupCodesLeft: check.backupCodesLeft });
  response.cookies.set(
    SESSION_COOKIE,
    createSessionToken(pending.username, pending.credential),
    authCookieOptions(SESSION_MAX_AGE)
  );
  response.cookies.delete(PENDING_2FA_COOKIE);

  if (body?.remember === true) {
    // Se lo stato non è leggibile proprio ora si entra lo stesso: il
    // dispositivo semplicemente non viene ricordato.
    const state = await getTwoFactorState(pending.username, { preferCache: true });
    if (state !== "verifica-fallita" && state.enabled) {
      response.cookies.set(
        TRUSTED_DEVICE_COOKIE,
        createTrustedDeviceToken(pending.username, state.fingerprint),
        authCookieOptions(TRUSTED_DEVICE_MAX_AGE)
      );
    }
  }

  return response;
}
