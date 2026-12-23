"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CommessaRecord } from "@/lib/commesse-types";
import { listCommesseRequest } from "@/lib/commesse-form";
import { useAutoRefresh } from "@/lib/use-auto-refresh";

/** Le schede si aggiornano quando si torna sulla pagina; restando fermi lì
 * davanti basta un giro ogni cinque minuti. Ogni lettura consuma quota di
 * Google e di Vercel: niente di più fitto. */
const OGNI_MS = 5 * 60_000;
const MINIMO_FRA_DUE_MS = 30_000;

/**
 * Elenco commesse condiviso dalle due viste: lo tiene aggiornato rispetto a
 * quello che fanno gli altri, e gestisce i messaggi brevi in fondo allo
 * schermo.
 */
export function useCommesse(iniziali: CommessaRecord[]) {
  const [commesse, setCommesse] = useState(iniziali);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cresce a ogni salvataggio: una rilettura partita prima porta dati già
  // vecchi e non deve coprire quelli appena scritti.
  const versione = useRef(0);
  const ultimaLettura = useRef(0);

  useEffect(() => {
    ultimaLettura.current = Date.now();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    // Un messaggio lungo (di solito un errore) ha bisogno di più tempo.
    toastTimer.current = setTimeout(() => setToast(null), Math.max(3000, message.length * 70));
  }, []);

  /** Da chiamare con l'elenco restituito da ogni salvataggio. */
  const aggiorna = useCallback((nuove: CommessaRecord[]) => {
    versione.current++;
    setCommesse(nuove);
  }, []);

  /** Da chiamare appena parte un salvataggio. */
  const salvataggioIniziato = useCallback(() => {
    versione.current++;
  }, []);

  const leggi = useCallback(async () => {
    const partita = versione.current;
    ultimaLettura.current = Date.now();
    const { commesse: nuove } = await listCommesseRequest();
    if (partita !== versione.current) return;
    setCommesse(nuove);
  }, []);

  useAutoRefresh(() => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - ultimaLettura.current < MINIMO_FRA_DUE_MS) return;
    // In sottofondo: se non riesce resta a schermo l'elenco di prima.
    leggi().catch(() => undefined);
  }, OGNI_MS);

  return { commesse, aggiorna, salvataggioIniziato, toast, showToast };
}
