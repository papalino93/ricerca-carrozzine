import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { requirePassword } from "@/lib/password-confirm";
import { authCookieOptions, readSessionToken, SESSION_COOKIE } from "@/lib/session";
import { generateSecret, otpauthUrl } from "@/lib/totp";
import { createSetupToken, getTwoFactorState, SETUP_2FA_COOKIE, SETUP_2FA_MAX_AGE } from "@/lib/twofactor";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const session = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ error: "Sessione scaduta: accedi di nuovo." }, { status: 401 });
  }

  // Con il 2FA già attivo, riconfigurarlo equivale a sostituire il secondo
  // fattore: come per disattivarlo, non basta un browser lasciato aperto.
  const state = await getTwoFactorState(session.username);
  if (state === "verifica-fallita") {
    return NextResponse.json(
      { error: "Google Sheets non risponde: riprova tra qualche secondo." },
      { status: 503, headers: { "Retry-After": "5" } }
    );
  }
  if (state.enabled) {
    const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
    const denied = await requirePassword(session.username, body?.password);
    if (denied) return denied;
  }

  const secret = generateSecret();
  const url = otpauthUrl(session.username, secret);
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 2, scale: 6 });

  const response = NextResponse.json({ secret, qrDataUrl, otpauthUrl: url });
  response.cookies.set(
    SETUP_2FA_COOKIE,
    createSetupToken(session.username, secret),
    authCookieOptions(SETUP_2FA_MAX_AGE)
  );
  return response;
}
