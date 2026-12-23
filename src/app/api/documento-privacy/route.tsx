import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireBasicAuth } from "@/lib/basic-auth";
import { findClientIndex } from "@/lib/client-names";
import { listClients } from "@/lib/clients";
import { PrivacyDocument, type DatiFoglio } from "@/lib/pdf/PrivacyDocument";
import { getSettings, type CompanySettings } from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildDocument(settings: CompanySettings, cliente: DatiFoglio | null) {
  return <PrivacyDocument settings={settings} cliente={cliente} />;
}

// Solo il foglio privacy: già compilato con ?nome=, in bianco senza.
export async function GET(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;
  const nome = req.nextUrl.searchParams.get("nome")?.trim();
  try {
    const [settings, clienti] = await Promise.all([getSettings(), nome ? listClients() : []]);
    const cliente = nome ? clienti[findClientIndex(clienti, nome)] : null;
    if (nome && !cliente) return NextResponse.json({ error: `Cliente "${nome}" non trovato` }, { status: 404 });
    const buffer = await renderToBuffer(buildDocument(settings, cliente));
    return new NextResponse(new Blob([new Uint8Array(buffer)]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="informativa-privacy.pdf"',
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Foglio privacy non generato:", (err as Error)?.message);
    return NextResponse.json({ error: "Non riesco a preparare il foglio: riprova tra qualche secondo." }, { status: 500 });
  }
}
