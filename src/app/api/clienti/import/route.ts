import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import { requireBasicAuth } from "@/lib/basic-auth";
import { ClientiError, importClientsCsv, listClients } from "@/lib/clients";
import { decodificaCsv } from "@/lib/client-csv";

export const runtime = "nodejs";

// Sotto il limite di 4,5 MB per richiesta della piattaforma, che altrimenti
// risponderebbe con un errore incomprensibile.
const MAX_BYTES = 4 * 1024 * 1024;

// Import manuale dall'export CSV di fedelta.store (anagrafica + numero
// tessera fedeltà): l'operatore carica il file da Amministrazione > Clienti,
// niente di automatico o programmato, così un export sbagliato non scrive
// mai nulla senza che qualcuno l'abbia scelto apposta.
//
// Con "anteprima" non scrive niente: restituisce solo i conteggi, che la
// pagina mostra prima di chiedere conferma.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ClientiError("Nessun file ricevuto");
    if (file.size > MAX_BYTES) throw new ClientiError("Il file è troppo grande (massimo 4 MB): dividilo in due.");

    const anteprima = form.get("anteprima") === "1";
    const result = await importClientsCsv(decodificaCsv(await file.arrayBuffer()), {
      anteprima,
      sovrascrivi: form.get("sovrascrivi") === "1",
    });
    if (!anteprima) registraAttivita(req, { azione: "Clienti importati da file" });
    return NextResponse.json(anteprima ? result : { ...result, clients: await listClients() });
  } catch (err) {
    if (err instanceof ClientiError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("Import clienti non riuscito:", err);
    return NextResponse.json(
      { error: "Import non riuscito: Google Sheets non ha risposto come previsto. Riprova tra qualche istante, i clienti già importati non vengono duplicati." },
      { status: 500 }
    );
  }
}
