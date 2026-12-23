import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { rispostaErrore } from "@/lib/impostazioni-validazione";
import { createSnapshot } from "@/lib/snapshot";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Backup richiesto da una persona ("Esegui backup ora" in Impostazioni).
 *
 * Separata da /api/backup perché quella il proxy la riserva al cron: con
 * la sola sessione rispondeva sempre 401, quindi il pulsante non ha mai
 * funzionato. POST e non GET: fa una scrittura, e un GET si potrebbe far
 * partire da un link qualunque.
 */
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const result = await createSnapshot();
    registraAttivita(req, { azione: "Backup eseguito a mano" });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return rispostaErrore(err);
  }
}
