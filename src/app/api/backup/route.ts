import { NextRequest, NextResponse } from "next/server";
import { pulisciAttivita } from "@/lib/attivita";
import { safeEqual } from "@/lib/basic-auth";
import { createSnapshot } from "@/lib/snapshot";

export const runtime = "nodejs";
// Legge una dozzina di tab e ne scrive il backup in un colpo solo: più
// margine di prima, che bastava per il solo magazzino.
export const maxDuration = 60;

/**
 * Chiamata una volta al giorno da Vercel Cron (vedi vercel.json), autenticata
 * con CRON_SECRET (impostare la stessa variabile d'ambiente su Vercel: la
 * invia automaticamente come header Authorization sulle chiamate cron) — vedi
 * proxy.ts per l'eccezione che lascia passare questa chiamata. Chi lavora
 * nel gestionale usa invece /api/backup/manuale.
 */
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: "Accesso non autorizzato" }, { status: 401 });
  }

  try {
    const result = await createSnapshot();
    // Il backup è già scritto: una pulizia non riuscita si riprova domani.
    await pulisciAttivita().catch((err) =>
      console.error("Pulizia registro attività non riuscita:", (err as Error).message)
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
