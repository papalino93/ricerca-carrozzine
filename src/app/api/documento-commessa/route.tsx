import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { renderToBuffer } from "@react-pdf/renderer";
import { getSettings } from "@/lib/settings";
import { listCommesse } from "@/lib/commesse";
import { findClientIndex } from "@/lib/client-names";
import { listClients, type ClientRecord } from "@/lib/clients";
import { CommessaDocument } from "@/lib/pdf/CommessaDocument";
import type { CommessaRecord } from "@/lib/commesse-types";

export const runtime = "nodejs";
// Senza questo, un browser/CDN può servire una copia in cache di un GET
// precedente per lo stesso numero: un operatore che corregge la commessa
// e ristampa subito vedrebbe ancora i dati vecchi.
export const dynamic = "force-dynamic";

function buildDocument(
  settings: Awaited<ReturnType<typeof getSettings>>,
  commessa: CommessaRecord,
  cliente: ClientRecord | null
) {
  // Una commessa già ritirata si ristampa solo come ricevuta: il foglio da
  // firmare serve finché il cliente deve ancora passare.
  const foglio = cliente && !cliente.privacyFirmata && commessa.stato !== "ritirata" ? cliente : null;
  return (
    <CommessaDocument
      settings={settings}
      commessa={commessa}
      privacy={{ firmata: cliente?.privacyFirmata ?? null, foglio }}
    />
  );
}

// Ricevuta stampabile di una scheda commessa, da dare al cliente allo
// sportello — non un documento contrattuale come il verbale di noleggio,
// quindi niente firma né registro: solo un GET con il numero della scheda.
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const numero = req.nextUrl.searchParams.get("numero");
    if (!numero) {
      return NextResponse.json({ error: "Numero obbligatorio" }, { status: 400 });
    }
    const commesse = await listCommesse();
    const commessa = commesse.find((c) => c.numero === numero);
    if (!commessa) {
      return NextResponse.json({ error: `Commessa n. ${numero} non trovata` }, { status: 404 });
    }

    // Senza anagrafica la scheda si stampa lo stesso, solo senza foglio privacy.
    const [settings, clienti] = await Promise.all([getSettings(), listClients().catch(() => [])]);
    const cliente = clienti[findClientIndex(clienti, commessa.cliente)] ?? null;
    const buffer = await renderToBuffer(buildDocument(settings, commessa, cliente));
    const bytes = new Uint8Array(buffer);
    return new NextResponse(new Blob([bytes]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="scheda-commessa-${numero}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
