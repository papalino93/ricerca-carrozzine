"use client";

import { usePathname } from "next/navigation";
import "@/app/styles/schermate.css";

/**
 * Attesa della home: è la pagina con più letture da Google Sheets, e senza
 * questo file il tasto "Home" sembrava non fare nulla finché non erano
 * finite tutte.
 *
 * Stando nella radice vale anche per le pagine senza un loading.tsx proprio
 * (accesso e recupero password): lì non deve comparire la sagoma della home,
 * e sono comunque immediate.
 */
export default function AttesaHome() {
  if (usePathname() !== "/") return null;
  return (
    <div className="desk" aria-busy="true">
      <div className="desk-inner">
        <span className="sr-only" role="status">
          Caricamento in corso…
        </span>
        <div className="attesa-home-testata" />
        <div className="attesa-home-riquadri">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skel-bar" />
          ))}
        </div>
        <div className="skel-bar attesa-home-elenco" />
      </div>
    </div>
  );
}
