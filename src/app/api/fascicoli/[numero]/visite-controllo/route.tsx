import { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { errorePagina, leggiDatiStampa, rispostaPdf } from "@/lib/fascicoli-api";
import { VisiteControlloDocument } from "@/lib/pdf/VisiteControlloDocument";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Riepilogo delle visite di controllo come documento a sé: non tocca la
// fascicolazione (nessuna versione da incrementare, nessun archivio su
// Drive), stampabile ogni volta che serve una copia per il cliente o interna.
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    const pdf = await renderToBuffer(<VisiteControlloDocument {...dati} />);
    return rispostaPdf(pdf, `visite-controllo-${dati.fascicolo.numero}.pdf`);
  } catch (err) {
    return errorePagina(err);
  }
}
