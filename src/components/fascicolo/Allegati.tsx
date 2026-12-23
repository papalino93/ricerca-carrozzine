"use client";

import { useEffect, useId, useState } from "react";
import type { FascicoloAllegatoMeta } from "@/lib/fascicoli-allegati";
import { MAX_ALLEGATI_PER_FASCICOLO } from "@/lib/fascicoli-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { useConfirm } from "../ConfirmDialog";
import { Gruppo } from "./campi";

// Vercel rifiuta le richieste oltre 4,5 MB: si resta sotto con margine.
const MAX_UPLOAD = 4_300_000;
const LATO_MAX = 2000;

/** Rimpicciolisce la foto nel browser: quelle dei telefoni superano spesso il
 * limite di caricamento, e così passano anche le HEIC degli iPhone (che il
 * server non sa leggere). Se il browser non ci riesce si manda l'originale. */
async function rimpicciolisci(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scala = Math.min(1, LATO_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scala);
    canvas.height = Math.round(img.height * scala);
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // Sfondo bianco: una scansione PNG trasparente diventerebbe nera in JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? file), "image/jpeg", 0.88));
  } catch {
    return file;
  }
}

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);

export function Allegati({ numero }: { numero: string }) {
  const confirm = useConfirm();
  const idEtichetta = useId();
  const [allegati, setAllegati] = useState<FascicoloAllegatoMeta[] | null>(null);
  const [etichetta, setEtichetta] = useState("");
  const [lavoro, setLavoro] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  // null finché non si sa: l'avviso sui PDF compare prima di provare, non
  // come errore dopo un tentativo fallito.
  const [driveAttivo, setDriveAttivo] = useState<boolean | null>(null);
  const url = `/api/fascicoli/${encodeURIComponent(numero)}/allegati`;

  useEffect(() => {
    let vivo = true;
    fetch(url)
      .then(async (res) => {
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error);
        if (vivo) setAllegati(body.allegati ?? []);
      })
      .catch(() => vivo && setErrore("Non riesco a leggere gli allegati già caricati: ricarica la pagina."));
    fetch("/api/drive-status")
      .then((res) => res.json())
      .then((body) => vivo && setDriveAttivo(Boolean(body.fascicoliConfigurato)))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [url]);

  const quanti = allegati?.length ?? 0;

  async function carica(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    if (files.length === 0) return;
    setErrore(null);
    try {
      for (const [i, file] of files.entries()) {
        setLavoro(files.length > 1 ? `Caricamento ${i + 1} di ${files.length}…` : "Caricamento…");
        if (isPdf(file) && driveAttivo === false) {
          throw new Error(`"${file.name}" è un PDF: qui si possono caricare solo immagini. Fotografalo o salvalo come JPG.`);
        }
        const contenuto = isPdf(file) ? file : await rimpicciolisci(file);
        if (contenuto.size > MAX_UPLOAD) {
          throw new Error(`"${file.name}" è troppo pesante (massimo 4 MB): riducilo e riprova.`);
        }
        const fd = new FormData();
        fd.append("file", contenuto, file.name);
        fd.append("etichetta", etichetta);
        const res = await fetch(url, { method: "POST", body: fd });
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error || "Caricamento allegato non riuscito");
        setAllegati(body.allegati);
      }
      setEtichetta("");
    } catch (err) {
      setErrore(networkErrorMessage(err).replace("la modifica NON è stata salvata", "l'allegato NON è stato caricato"));
    } finally {
      setLavoro(null);
    }
  }

  async function rimuovi(a: FascicoloAllegatoMeta) {
    const ok = await confirm({
      title: "Rimuovere l'allegato?",
      description: `"${a.etichetta || a.nome || "Allegato"}" non comparirà più nella fascicolazione né nella stampa interna. L'operazione non si può annullare.`,
      confirmLabel: "Rimuovi",
      tone: "danger",
    });
    if (!ok) return;
    setLavoro("Rimozione…");
    setErrore(null);
    try {
      const res = await fetch(`${url}?id=${encodeURIComponent(a.id)}`, { method: "DELETE" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Rimozione allegato non riuscita");
      setAllegati(body.allegati);
    } catch (err) {
      setErrore(networkErrorMessage(err));
    } finally {
      setLavoro(null);
    }
  }

  return (
    <Gruppo titolo={`Allegati (${quanti} di ${MAX_ALLEGATI_PER_FASCICOLO})`}>
      <p className="fe-intro">
        Foto o scansioni di prescrizione medica, autorizzazione ASL e altri documenti. Escono in fondo alla stampa interna.
        {driveAttivo === false ? " Per ora solo immagini: i PDF richiedono Google Drive, non ancora attivo." : ""}
      </p>
      {errore ? (
        <div className="banner error" role="alert">
          {errore}
        </div>
      ) : null}
      {quanti > 0 ? (
        <ul className="fe-allegati">
          {allegati?.map((a) => {
            const nome = a.etichetta || a.nome || "Allegato";
            const href = a.formato === "immagine" ? `${url}/${a.id}` : a.driveUrl;
            const anteprima =
              a.formato === "immagine" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${url}/${a.id}`} alt="" loading="lazy" />
              ) : (
                <span className="fe-allegato-pdf">PDF</span>
              );
            return (
              <li key={a.id}>
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer" aria-label={`Apri ${nome}`}>
                    {anteprima}
                  </a>
                ) : (
                  anteprima
                )}
                <span className="fe-allegato-nome">{nome}</span>
                <button type="button" className="fe-rimuovi" aria-label={`Rimuovi ${nome}`} disabled={Boolean(lavoro)} onClick={() => rimuovi(a)}>
                  Rimuovi
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {quanti < MAX_ALLEGATI_PER_FASCICOLO ? (
        <div className="fe-allega">
          <div className="field">
            <label htmlFor={idEtichetta}>Che documento è (facoltativo)</label>
            <input
              id={idEtichetta}
              value={etichetta}
              maxLength={80}
              onChange={(e) => setEtichetta(e.target.value)}
              placeholder="Es. Prescrizione medica"
            />
          </div>
          <label className={`btn fe-file ${lavoro ? "occupato" : ""}`}>
            {lavoro ?? "Scegli o fotografa…"}
            <input
              type="file"
              multiple
              accept={driveAttivo === false ? "image/*" : "image/*,application/pdf"}
              onChange={carica}
              disabled={Boolean(lavoro)}
            />
          </label>
        </div>
      ) : (
        <p className="hint">Limite raggiunto: rimuovi un allegato per aggiungerne altri.</p>
      )}
    </Gruppo>
  );
}
