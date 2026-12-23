import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { findClientIndex, indirizzoCompleto } from "@/lib/client-names";
import { listClients } from "@/lib/clients";

export const runtime = "nodejs";

/** L'indirizzo di UN cliente, chiesto quando lo si sceglie: l'elenco dei
 * suggerimenti porta nel browser solo nomi e telefoni. */
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;
  const nome = req.nextUrl.searchParams.get("nome")?.trim();
  if (!nome) return NextResponse.json({ error: "Nome obbligatorio" }, { status: 400 });
  try {
    const clienti = await listClients();
    const c = clienti[findClientIndex(clienti, nome)];
    return NextResponse.json({
      indirizzo: c?.indirizzo ?? "",
      cap: c?.cap ?? "",
      localita: c?.localita ?? "",
      completo: c ? indirizzoCompleto(c) : "",
    });
  } catch (err) {
    console.error("Lettura dell'indirizzo non riuscita:", (err as Error)?.message);
    return NextResponse.json({ error: "Indirizzo non disponibile" }, { status: 500 });
  }
}
