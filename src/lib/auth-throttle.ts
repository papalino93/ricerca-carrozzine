import "server-only";
import type { NextRequest } from "next/server";

interface ThrottleRules {
  /** Errori tollerati prima della prima attesa. */
  free: number;
  /** Prima attesa; raddoppia a ogni errore successivo. */
  baseMs: number;
  /** Attesa massima: breve apposta, vedi sotto. */
  maxMs: number;
  /** Dopo quanto tempo senza errori si riparte da zero. */
  forgetMs: number;
}

/**
 * Attese crescenti dopo troppi tentativi falliti, in memoria.
 *
 * Attesa, non blocco: chi sbaglia la propria password aspetta al massimo
 * maxMs, mentre chi prova a indovinarla scende da migliaia di tentativi al
 * minuto a poche decine all'ora.
 *
 * Limiti reali: la memoria non è condivisa fra le istanze serverless e si
 * azzera a ogni cold start, e chi cambia indirizzo IP riparte da zero. È un
 * freno, non una garanzia: contro un attacco distribuito contano password
 * robuste e 2FA. Non richiede però servizi esterni né costi.
 *
 * Le chiavi le sceglie il chiamante. Al login MAI il solo username:
 * chiunque, da fuori, potrebbe tenere un collega in attesa sbagliando
 * apposta la sua password.
 */
export class AttemptLimiter {
  private readonly entries = new Map<string, { count: number; last: number; blockedUntil: number }>();

  constructor(private readonly rules: ThrottleRules) {}

  /** Secondi da attendere se la chiave è in pausa, altrimenti 0. */
  retryAfter(key: string): number {
    const entry = this.entries.get(key);
    return entry ? Math.max(0, Math.ceil((entry.blockedUntil - Date.now()) / 1000)) : 0;
  }

  /**
   * Conta un tentativo. Va chiamato PRIMA della verifica, che è asincrona:
   * contando solo dopo, cento richieste contemporanee passerebbero tutte il
   * controllo. Se poi il tentativo era buono, o non è stato possibile
   * verificarlo, si rimedia con reset() o undo().
   */
  register(key: string): void {
    const now = Date.now();
    this.sweep(now);
    const previous = this.entries.get(key);
    const count = (previous?.count ?? 0) + 1;
    const over = count - this.rules.free;
    const pause = over < 0 ? 0 : Math.min(this.rules.baseMs * 2 ** Math.min(over, 20), this.rules.maxMs);
    this.entries.set(key, { count, last: now, blockedUntil: now + pause });
  }

  /** Annulla l'ultimo tentativo contato, senza azzerare i precedenti. */
  undo(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.count <= 1) this.entries.delete(key);
    else this.entries.set(key, { ...entry, count: entry.count - 1, blockedUntil: 0 });
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.last > this.rules.forgetMs && entry.blockedUntil <= now) this.entries.delete(key);
    }
    // Tetto alla memoria, se qualcuno inventa chiavi sempre nuove.
    if (this.entries.size >= 5000) this.entries.clear();
  }
}

/**
 * IP del chiamante: l'ULTIMO indirizzo di X-Forwarded-For. I proxy fidati
 * (Vercel compreso) aggiungono il proprio segmento in coda; il primo lo
 * scrive chi fa la richiesta, che potrebbe cambiarlo a ogni tentativo.
 */
export function clientIp(req: NextRequest): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  return forwardedFor?.split(",").map((s) => s.trim()).filter(Boolean).pop() || "unknown";
}

/** Attesa in parole: "30 secondi", "2 minuti". */
export function waitLabel(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? "1 secondo" : `${seconds} secondi`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "1 minuto" : `${minutes} minuti`;
}
