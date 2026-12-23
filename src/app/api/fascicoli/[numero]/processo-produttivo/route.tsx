import { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { errorePagina, leggiDatiStampa, rispostaPdf } from "@/lib/fascicoli-api";
import { ProcessoProduttivoDocument } from "@/lib/pdf/ProcessoProduttivoDocument";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Allegato A (flussogramma di progettazione ISO 13485) come documento a
// sé, stampabile su richiesta senza toccare la fascicolazione: la stessa
// procedura fissa può anche essere allegata come ultima pagina della stampa
// interna (vedi flag "includiAllegatoA" nella sezione Produzione).
export async function GET(req: NextRequest, { params }: { params: Promise<{ numero: string }> }) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const { numero } = await params;
    const dati = await leggiDatiStampa(numero);
    const pdf = await renderToBuffer(<ProcessoProduttivoDocument settings={dati.settings} fascicolo={dati.fascicolo} />);
    return rispostaPdf(pdf, `processo-produttivo-${dati.fascicolo.numero}.pdf`);
  } catch (err) {
    return errorePagina(err);
  }
}
