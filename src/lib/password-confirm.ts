import "server-only";
import { NextResponse } from "next/server";
import { AttemptLimiter, waitLabel } from "./auth-throttle";
import { verifyCredentials } from "./basic-auth";

const attempts = new AttemptLimiter({ free: 5, baseMs: 30_000, maxMs: 5 * 60_000, forgetMs: 15 * 60_000 });

/**
 * Per le azioni che toccano il 2FA non basta un browser lasciato aperto:
 * serve reinserire la password. Restituisce la risposta di rifiuto, oppure
 * null se la password è giusta.
 *
 * La password sbagliata è un 403 e non un 401: il 401 nel resto del
 * gestionale vuol dire "sessione scaduta, accedi di nuovo".
 */
export async function requirePassword(username: string, password: unknown): Promise<NextResponse | null> {
  if (typeof password !== "string" || !password) {
    return NextResponse.json({ error: "Inserisci la tua password", passwordRequired: true }, { status: 403 });
  }
  const key = username.toLowerCase();
  const wait = attempts.retryAfter(key);
  if (wait > 0) {
    return NextResponse.json(
      { error: `Troppi tentativi non riusciti. Riprova tra ${waitLabel(wait)}.` },
      { status: 429, headers: { "Retry-After": String(wait) } }
    );
  }

  attempts.register(key);
  const esito = await verifyCredentials(username, password, { fresh: true });
  if (esito === "ok") {
    attempts.reset(key);
    return null;
  }
  if (esito === "verifica-fallita") {
    attempts.undo(key);
    return NextResponse.json(
      { error: "Google Sheets non risponde: riprova tra qualche secondo." },
      { status: 503, headers: { "Retry-After": "5" } }
    );
  }
  return NextResponse.json({ error: "Password non corretta" }, { status: 403 });
}
