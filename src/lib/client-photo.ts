// Solo browser: prepara una foto prima di spedirla al server.

const LATO_MASSIMO = 1280;
/** Vercel rifiuta richieste oltre 4,5 MB (testo "413", non un errore nostro). */
const MASSIMO_INVIO = 4 * 1024 * 1024;

/**
 * Riduce una foto direttamente nel telefono. Uno scatto recente pesa 4-12 MB
 * e il server ne accetta 4,5: senza questo, fotografare un ausilio dal
 * magazzino falliva quasi sempre. Se il browser non sa leggere il formato si
 * spedisce il file originale e decide il server.
 */
export async function preparaFoto(file: File): Promise<File> {
  let pronta = file;
  try {
    // "from-image" applica la rotazione scritta nei dati EXIF dello scatto.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scala = Math.min(1, LATO_MASSIMO / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scala));
    canvas.height = Math.max(1, Math.round(bitmap.height * scala));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
      if (blob) pronta = new File([blob], "foto.jpg", { type: "image/jpeg" });
    }
    bitmap.close();
  } catch {
    // formato non leggibile dal browser: si tenta con l'originale
  }
  if (pronta.size > MASSIMO_INVIO) {
    throw new Error("Foto troppo pesante o in un formato non supportato: prova con un'immagine JPG o PNG.");
  }
  return pronta;
}
