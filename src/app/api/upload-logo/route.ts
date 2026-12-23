import { NextRequest, NextResponse } from "next/server";
import { registraAttivita } from "@/lib/attivita";
import sharp from "sharp";
import { requireBasicAuth } from "@/lib/basic-auth";
import { imageToDataUri, logoToDataUri } from "@/lib/image-to-data-uri";
import { DatiNonValidi, rispostaErrore } from "@/lib/impostazioni-validazione";
import { aggiornaSettings } from "@/lib/settings";

export const runtime = "nodejs";

/** Appena sotto il limite di 4,5 MB per richiesta di Vercel. La pagina
 * riduce da sola le foto grandi prima di inviarle. */
const MAX_BYTE = 4 * 1024 * 1024;
/** Oltre, non è più una foto normale: un'immagine di pochi KB può
 * dichiarare dimensioni enormi e occupare tutta la memoria della funzione. */
const MAX_PIXEL = 60_000_000;

/** Riconosce il formato dai primi byte: tipo ed estensione dichiarati li
 * sceglie chi invia. Gli SVG restano fuori di proposito: sono documenti
 * con istruzioni proprie, non semplici immagini. */
function formato(b: Buffer): "ok" | "heic" | null {
  if (b.length < 12) return null;
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "ok";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "ok";
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "ok";
  if (b.toString("latin1", 4, 8) === "ftyp") return "heic";
  return null;
}

async function inDataUri(originale: Buffer): Promise<string> {
  // rotate() applica l'orientamento registrato dal telefono: senza, una
  // firma fotografata in verticale finiva coricata sui documenti.
  const immagine = await sharp(originale, { limitInputPixels: MAX_PIXEL })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .png({ compressionLevel: 3 })
    .toBuffer();
  const png = await logoToDataUri(immagine);

  // Il PNG è adatto a un logo, non a una foto: per farla entrare in una
  // cella del foglio va rimpicciolita fino a sgranarla. Se è successo, e non
  // c'è trasparenza da conservare, il JPEG resta molto più nitido.
  const { width: prima = 0 } = await sharp(immagine).metadata();
  const { width: dopo = 0, height: altezza = 0 } = await sharp(Buffer.from(png.split(",")[1], "base64")).metadata();
  const sgranata = dopo < prima && Math.max(dopo, altezza) < 480;
  return sgranata && (await sharp(immagine).stats()).isOpaque ? imageToDataUri(immagine) : png;
}

// Protetta dal proxy E da un controllo proprio (difesa in profondità).
// L'immagine finisce come data URI in una cella della tab Impostazioni, non
// su uno storage esterno. Con "campo" (logoUrl o firmaDirezioneUrl) viene
// anche salvata subito; senza, si restituisce solo l'immagine pronta.
export async function POST(req: NextRequest) {
  const unauthorized = await requireBasicAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const form = await req.formData().catch(() => {
      throw new DatiNonValidi("Caricamento interrotto: riprova.");
    });
    const file = form.get("file");
    const campo = form.get("campo");

    if (!(file instanceof File) || file.size === 0) throw new DatiNonValidi("Nessun file ricevuto.");
    if (file.size > MAX_BYTE) throw new DatiNonValidi("Immagine troppo pesante: il massimo è 4 MB.");
    if (campo !== null && campo !== "firmaDirezioneUrl") {
      throw new DatiNonValidi("Richiesta non valida: ricarica la pagina e riprova.");
    }

    const originale = Buffer.from(await file.arrayBuffer());
    const tipo = formato(originale);
    if (tipo === "heic") {
      throw new DatiNonValidi("Questo formato di foto (HEIC/AVIF) non è supportato: salvala come JPEG o PNG.");
    }
    if (!tipo) throw new DatiNonValidi("Formato non supportato: carica un'immagine PNG, JPEG o WebP.");

    let url: string;
    try {
      url = await inDataUri(originale);
    } catch (err) {
      console.error("Immagine non elaborabile:", (err as Error).message);
      throw new DatiNonValidi("Immagine danneggiata o troppo grande: prova con un altro file.");
    }

    if (!campo) return NextResponse.json({ url });
    const settings = await aggiornaSettings({ [campo]: url });
    registraAttivita(req, { azione: "Impostazioni modificate", dettaglio: "Firma della direzione" });
    return NextResponse.json({ url, settings });
  } catch (err) {
    return rispostaErrore(err);
  }
}
