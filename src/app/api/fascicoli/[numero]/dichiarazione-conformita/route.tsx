import { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { errorePagina, leggiDatiStampa, rispostaPdf } from "@/lib/fascicoli-api";
import { DichiarazioneConformitaDocument } from "@/lib/pdf/DichiarazioneConformitaDocument";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dichiarazione di conformità + libretto d'uso + comunicazione di avvenuta
// consegna: stampabile alla consegna del plantare, senza toccare la
// fascicolazione (nessuna versione da incrementare, nessun archivio su Drive).
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    const pdf = await renderToBuffer(<DichiarazioneConformitaDocument {...dati} />);
    return rispostaPdf(pdf, `fascicolazione-${dati.fascicolo.numero}-dichiarazione-conformita.pdf`);
  } catch (err) {
    return errorePagina(err);
  }
}
