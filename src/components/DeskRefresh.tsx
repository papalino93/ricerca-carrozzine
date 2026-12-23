"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const QUARTO_D_ORA = 15 * 60_000;
const DUE_MINUTI = 2 * 60_000;

/**
 * Tiene aggiornata la home, che al banco resta aperta tutto il giorno: senza,
 * scadenze e meteo sarebbero quelli di quando la si è aperta — magari ieri.
 *
 * Volutamente parco (ogni aggiornamento è una chiamata al server): quando si
 * torna sulla pagina, se i dati hanno più di due minuti, e ogni quarto d'ora
 * solo se la pagina è visibile. Non mostra nulla: React sostituisce i numeri
 * senza perdere ciò che si sta scrivendo nella ricerca.
 */
export function DeskRefresh() {
  const router = useRouter();

  useEffect(() => {
    let ultimo = Date.now();
    function aggiornaSe(eta: number) {
      if (document.visibilityState !== "visible" || Date.now() - ultimo < eta) return;
      ultimo = Date.now();
      router.refresh();
    }
    const onWake = () => aggiornaSe(DUE_MINUTI);
    const id = setInterval(() => aggiornaSe(QUARTO_D_ORA), 60_000);
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [router]);

  return null;
}
