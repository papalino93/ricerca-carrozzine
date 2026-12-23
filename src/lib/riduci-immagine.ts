/** Oltre questa soglia la richiesta rischia di superare il limite del
 * server (4,5 MB): una foto scattata col telefono ci arriva facilmente. */
const SOGLIA_BYTE = 3 * 1024 * 1024;
const LATO_MASSIMO = 1600;

/**
 * Rimpicciolisce nel browser un'immagine troppo pesante, o in un formato che
 * il server non legge ma il dispositivo sì (le foto HEIC dell'iPhone).
 * Quelle già adatte passano intatte; se la conversione non riesce si
 * restituisce il file originale e sarà il server a spiegare cosa non va.
 */
export async function preparaImmagine(file: File): Promise<File> {
  const leggibile = ["image/png", "image/jpeg", "image/webp"].includes(file.type);
  if (leggibile && file.size <= SOGLIA_BYTE) return file;
  // Un SVG verrebbe disegnato senza errori, ma va rifiutato con il suo
  // messaggio: qui non lo si converte di nascosto.
  if (file.type === "image/svg+xml") return file;

  try {
    const immagine = await createImageBitmap(file);
    const scala = Math.min(1, LATO_MASSIMO / Math.max(immagine.width, immagine.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(immagine.width * scala));
    canvas.height = Math.max(1, Math.round(immagine.height * scala));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(immagine, 0, 0, canvas.width, canvas.height);
    immagine.close();

    const converti = (tipo: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, tipo, 0.9));
    // PNG finché ci sta, per non perdere la trasparenza di un logo.
    let blob = file.type === "image/png" || file.type === "image/webp" ? await converti("image/png") : null;
    if (!blob || blob.size > SOGLIA_BYTE) blob = await converti("image/jpeg");
    return blob ? new File([blob], file.name, { type: blob.type }) : file;
  } catch {
    return file;
  }
}
