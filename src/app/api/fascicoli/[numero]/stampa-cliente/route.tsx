import { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { errorePagina, leggiDatiStampa, rispostaPdf } from "@/lib/fascicoli-api";
import { StampaClienteDocument } from "@/lib/pdf/StampaClienteDocument";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stampa cliente — primo appuntamento: non tocca la fascicolazione (nessuna
// versione da incrementare, nessun archivio su Drive), stampabile ogni
// volta che serve senza dover passare dalla stampa interna completa.
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    const pdf = await renderToBuffer(<StampaClienteDocument {...dati} />);
    return rispostaPdf(pdf, `fascicolazione-${dati.fascicolo.numero}-primo-appuntamento.pdf`);
  } catch (err) {
    return errorePagina(err);
  }
}
