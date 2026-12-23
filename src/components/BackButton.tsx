"use client";

import { useRouter } from "next/navigation";

/**
 * Torna alla schermata precedente (cronologia del browser), non alla
 * home: chi arriva qui da "Da tenere d'occhio" o da un risultato di
 * ricerca si aspetta di tornare lì, non di ripartire dal menu principale
 * — per quello c'è già il tasto Home accanto.
 */
export function BackButton() {
  const router = useRouter();

  function goBack() {
    // Pagina aperta direttamente (link ricevuto, nuova scheda, app
    // installata): dietro non c'è nulla del gestionale, e "Indietro" non
    // faceva niente o portava fuori dal sito. In quel caso si va alla home.
    const nav = (window as unknown as { navigation?: { canGoBack?: boolean } }).navigation;
    const canGoBack = nav?.canGoBack ?? window.history.length > 1;
    if (canGoBack) router.back();
    else router.push("/");
  }

  return (
    <button type="button" className="btn front-bar-back" onClick={goBack}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M15 5 8 12l7 7" />
      </svg>
      <span className="front-bar-label">Indietro</span>
    </button>
  );
}
