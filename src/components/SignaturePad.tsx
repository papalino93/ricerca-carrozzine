"use client";

import { useEffect, useRef, useState } from "react";
import "@/app/styles/noleggi.css";

interface SignaturePadProps {
  label: string;
  onChange: (dataUrl: string | null) => void;
}

/** Sotto questa lunghezza complessiva (in pixel dello schermo) un segno è un
 * tocco per sbaglio, non una firma: non finisce sul documento. */
const LUNGHEZZA_MINIMA = 40;

/** La firma ritagliata al tratto, con un piccolo margine: esportando il
 * riquadro intero, sul PDF la firma usciva minuscola in mezzo al vuoto. */
function esportaRitagliata(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  const { width, height } = canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (px[(y * width + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const m = 6;
  x0 = Math.max(0, x0 - m);
  y0 = Math.max(0, y0 - m);
  x1 = Math.min(width - 1, x1 + m);
  y1 = Math.min(height - 1, y1 + m);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext("2d")?.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

// Riquadro di firma touch/mouse, senza librerie esterne: un canvas con gli
// eventi pointer (funzionano sia con dito su tablet sia con mouse), esportato
// come PNG solo quando c'è davvero un tratto disegnato — mai un'immagine
// vuota che sembrerebbe una firma valida ma non lo è.
export function SignaturePad({ label, onChange }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Il dito (o il mouse) che sta firmando: gli altri tocchi, tipicamente il
   * palmo appoggiato sullo schermo, vanno ignorati. */
  const pointerRef = useRef<number | null>(null);
  const lastRef = useRef({ x: 0, y: 0 });
  const lunghezzaRef = useRef(0);
  /** Come `stato`, ma leggibile dentro l'effetto di ridimensionamento senza
   * doverlo far ripartire a ogni tratto. */
  const drawnRef = useRef(false);
  /** Copia della firma in attesa di essere ridisegnata dopo un
   * ridimensionamento: vedi il commento in setup(). */
  const pendingRef = useRef<string | null>(null);
  const [stato, setStato] = useState<"vuota" | "breve" | "firmata">("vuota");

  // Il canvas ha due misure: quella su schermo (CSS) e quella della sua
  // immagine interna. Devono restare allineate, altrimenti il tratto esce
  // spostato rispetto al dito. Cambiano quando il riquadro cambia
  // larghezza — tipicamente ruotando il telefono mentre si firma — quindi
  // non basta impostarle una volta all'apertura: le riallineiamo a ogni
  // ridimensionamento.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Il componente può sparire (modale chiusa) mentre l'immagine della firma
    // si sta ancora ricaricando: da lì in poi non va più toccato nulla.
    let vivo = true;

    function setup() {
      if (!canvas || !vivo) return;
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * ratio);
      const h = Math.round(canvas.clientHeight * ratio);
      if (w === 0 || h === 0) return;
      if (canvas.width === w && canvas.height === h) return;

      // Ridimensionare il canvas ne azzera il contenuto: la firma già
      // tracciata va salvata prima e ridisegnata dopo. Senza, ruotare il
      // telefono per far firmare l'altra persona cancellerebbe in silenzio
      // la firma appena raccolta — e il documento verrebbe generato senza,
      // senza che nessuno se ne accorga.
      //
      // La copia viene tenuta da parte finché non è stata davvero ridisegnata:
      // ruotando lo schermo il ridimensionamento arriva due volte di fila, e
      // la seconda troverebbe il canvas già azzerato dalla prima — copiandone
      // una versione vuota e cancellando la firma per sempre.
      const precedente =
        pendingRef.current ?? (drawnRef.current ? canvas.toDataURL("image/png") : null);
      pendingRef.current = precedente;

      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      // setTransform e non scale: scale si somma a ogni chiamata, e alla
      // seconda il tratto verrebbe disegnato al doppio della scala.
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#17301b";
      pointerRef.current = null;

      if (precedente) {
        const img = new Image();
        img.onload = () => {
          // pendingRef vuoto = nel frattempo è stato premuto "Cancella".
          if (!vivo || !canvas || pendingRef.current !== precedente) return;
          // Stesse proporzioni di prima, rimpicciolita solo se non ci sta:
          // adattarla alla nuova larghezza la deformava.
          const k = Math.min(1, w / img.width, h / img.height) / ratio;
          ctx.drawImage(img, 0, 0, img.width * k, img.height * k);
          pendingRef.current = null;
          if (lunghezzaRef.current >= LUNGHEZZA_MINIMA) onChange(esportaRitagliata(canvas));
        };
        img.onerror = () => {
          pendingRef.current = null;
        };
        img.src = precedente;
      }
    }

    setup();
    const observer = new ResizeObserver(setup);
    observer.observe(canvas);
    return () => {
      vivo = false;
      observer.disconnect();
    };
  }, [onChange]);

  function pos(clientX: number, clientY: number) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    // clientLeft/clientTop: il disegno parte dentro il bordo del riquadro.
    return { x: clientX - rect.left - canvas.clientLeft, y: clientY - rect.top - canvas.clientTop };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx || pointerRef.current !== null || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerRef.current = e.pointerId;
    const p = pos(e.clientX, e.clientY);
    lastRef.current = p;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    // Un punto al primo tocco: senza, il puntino di una "i" non si vedeva.
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    drawnRef.current = true;
    if (stato === "vuota") setStato("breve");
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (pointerRef.current !== e.pointerId) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    // I punti intermedi che il browser accorpa in un solo evento: senza, una
    // firma veloce col dito esce a segmenti spezzati.
    const eventi = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of eventi.length ? eventi : [e.nativeEvent]) {
      const p = pos(ev.clientX, ev.clientY);
      lunghezzaRef.current += Math.hypot(p.x - lastRef.current.x, p.y - lastRef.current.y);
      lastRef.current = p;
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    if (stato !== "firmata" && lunghezzaRef.current >= LUNGHEZZA_MINIMA) setStato("firmata");
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    const canvas = canvasRef.current;
    if (canvas && lunghezzaRef.current >= LUNGHEZZA_MINIMA) onChange(esportaRitagliata(canvas));
  }

  function handleClear() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawnRef.current = false;
    pendingRef.current = null;
    lunghezzaRef.current = 0;
    pointerRef.current = null;
    setStato("vuota");
    onChange(null);
  }

  return (
    <div className={`field nol-sign ${stato === "firmata" ? "is-signed" : ""}`}>
      <span className="nol-label">{label}</span>
      <div className="nol-sign-canvas">
        <canvas
          ref={canvasRef}
          className="signature-pad"
          role="img"
          aria-label={`${label}: riquadro per firmare col dito, la penna o il mouse`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          /* Su iOS un secondo dito o una gesture di sistema annulla il tratto
             in corso: senza questo il pad resterebbe convinto di star ancora
             disegnando e il tocco successivo continuerebbe la stessa linea. */
          onPointerCancel={handlePointerUp}
        />
        {stato === "vuota" ? <span className="nol-sign-hint">Firma qui</span> : null}
        <span className="nol-sign-line" />
      </div>
      <div className="nol-sign-foot">
        <span className="nol-sign-status" role="status">
          {stato === "firmata"
            ? "Firma acquisita"
            : stato === "breve"
              ? "Tratto troppo breve: non vale come firma"
              : "Non firmato"}
        </span>
        <button type="button" className="btn" onClick={handleClear} disabled={stato === "vuota"}>
          Cancella firma
        </button>
      </div>
    </div>
  );
}
