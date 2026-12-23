import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth } from "@/lib/basic-auth";
import { renderToBuffer } from "@react-pdf/renderer";
import { listClients, type ClientRecord } from "@/lib/clients";
import { getSettings } from "@/lib/settings";
import { FidelityModule } from "@/lib/pdf/FidelityModule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildDocument(settings: Awaited<ReturnType<typeof getSettings>>, cliente: ClientRecord | null) {
  return <FidelityModule settings={settings} cliente={cliente} />;
}

// Modulo di adesione. Senza parametri è in bianco, da compilare a penna;
// con ?tessera=MC-000012 esce con i dati di quel cliente già scritti. Si
// passa la tessera e non il nome per non lasciare dati personali
// nell'indirizzo (e quindi nella cronologia e nei log).
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const tessera = req.nextUrl.searchParams.get("tessera")?.trim();
    let cliente: ClientRecord | null = null;
    if (tessera) {
      const trovati = (await listClients()).filter((c) => c.fidelity?.trim() === tessera);
      if (trovati.length === 0) {
        return NextResponse.json({ error: `Nessun cliente con la tessera ${tessera}` }, { status: 404 });
      }
      // Due righe con la stessa tessera (foglio modificato a mano): meglio
      // fermarsi che stampare i dati della persona sbagliata.
      if (trovati.length > 1) {
        return NextResponse.json(
          { error: `La tessera ${tessera} risulta assegnata a più clienti: correggila in anagrafica` },
          { status: 409 }
        );
      }
      cliente = trovati[0];
    }

    const settings = await getSettings();
    const buffer = await renderToBuffer(buildDocument(settings, cliente));
    const bytes = new Uint8Array(buffer);
    return new NextResponse(new Blob([bytes]), {
      headers: {
        "Content-Type": "application/pdf",
        // "inline": si apre nella nuova scheda, pronto da stampare, invece
        // di finire tra i download da cercare e aprire.
        "Content-Disposition": 'inline; filename="modulo-adesione-fidelity.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
