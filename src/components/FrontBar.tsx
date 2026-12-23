import Link from "next/link";
import { BackButton } from "./BackButton";
import { FrontNav } from "./FrontNav";
import { LogoutButton } from "./LogoutButton";

/** Barra sottile in cima alle pagine di Operatore banco (Commesse, Fidelity,
 * Clienti, Magazzino noleggio): stesso brand della home, ma pensata per
 * stare sopra il contenuto normale della pagina invece che come schermata a
 * sé. Resta agganciata in alto (vedi .front-bar): con elenchi lunghi il
 * tasto per tornare indietro sparirebbe al primo scorrimento.
 *
 * Su telefono diventa due righe: la prima (logo, Amministrazione, Esci)
 * scorre via con la pagina, la seconda (Indietro, Home, sezioni) resta. */
export function FrontBar() {
  return (
    <>
      <a href="#contenuto" className="skip-link">
        Vai al contenuto
      </a>
      <div className="front-bar">
        <Link href="/" className="front-bar-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/medical-center-brand.png" alt="Medical Center, vai alla home" width={114} height={40} />
        </Link>
        <FrontNav />
        <div className="front-bar-links">
          <BackButton />
          <Link href="/" className="btn front-bar-home">
            {/* Una casetta al posto della freccia "←": si riconosce senza
                doverla leggere, e dice "home" invece del generico
                "indietro" — che porterebbe alla pagina precedente, non
                necessariamente alla schermata di partenza del banco. */}
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5.5 9.5V20h13V9.5" />
              <path d="M9.75 20v-5.5h4.5V20" />
            </svg>
            <span className="front-bar-label">Home</span>
          </Link>
          <Link href="/admin" className="front-bar-admin">
            Amministrazione ↗
          </Link>
          <LogoutButton className="btn ghost front-bar-logout" />
        </div>
      </div>
      <span id="contenuto" className="skip-target" tabIndex={-1} />
    </>
  );
}
