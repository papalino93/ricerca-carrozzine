"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deriveStatoAttivo, type FascicoloContenuto, type FascicoloRecord } from "@/lib/fascicoli-types";
import { unisciFascicolo } from "@/lib/fascicoli-merge";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";

export type Salvataggio =
  | { stato: "salvato"; quando: Date | null }
  | { stato: "modificato" }
  | { stato: "in_corso" }
  | { stato: "errore"; messaggio: string; sessioneScaduta?: boolean; riprovaDaSolo?: boolean }
  | { stato: "conflitto"; campi: string[] };

const AUTOSAVE_MS = 1500;
const ATTESE_RIPROVA_MS = [5_000, 15_000, 30_000];
const TIMEOUT_MS = 45_000;
// Oltre 64 KB il browser rifiuta una richiesta "keepalive".
const KEEPALIVE_MAX = 60_000;
/** Una scheda lasciata in secondo piano almeno tanto si riallinea al foglio
 * quando si torna a guardarla. */
const RIALLINEA_DOPO_MS = 30_000;

const conStato = (f: FascicoloRecord): FascicoloRecord =>
  f.stato === "archiviato" ? f : { ...f, stato: deriveStatoAttivo(f) };

/**
 * Stato della fascicolazione aperta e suo salvataggio.
 *
 * Regole che tengono al sicuro ciò che si scrive:
 * - la risposta di un salvataggio non sovrascrive mai i campi a schermo: nel
 *   frattempo si può aver continuato a scrivere;
 * - una sola richiesta per volta, ognuna basata sull'ultima versione nota;
 * - se un'altra postazione ha salvato prima, le due versioni si uniscono; si
 *   chiede all'operatore solo se è stato toccato proprio lo stesso campo;
 * - rete assente o Google che non risponde: si riprova da soli, il testo resta;
 * - uscendo dalla pagina parte subito il salvataggio in sospeso.
 */
export function useFascicolo(iniziale: FascicoloRecord, avvisa: (messaggio: string) => void) {
  const [fascicolo, setFascicolo] = useState(iniziale);
  const [salvataggio, setSalvataggio] = useState<Salvataggio>({ stato: "salvato", quando: null });

  const corrente = useRef(iniziale);
  /** Ultima versione su cui server e questa scheda erano d'accordo. */
  const base = useRef(iniziale);
  const altrui = useRef<FascicoloRecord | null>(null);
  const revisione = useRef(0);
  const revisioneSalvata = useRef(0);
  const inVolo = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tentativi = useRef(0);
  const eliminata = useRef(false);
  const avvisaRef = useRef(avvisa);
  useEffect(() => {
    avvisaRef.current = avvisa;
  }, [avvisa]);

  const url = `/api/fascicoli/${encodeURIComponent(iniziale.numero)}`;

  const daSalvare = useCallback(() => revisione.current !== revisioneSalvata.current && !eliminata.current, []);

  const mostra = useCallback((f: FascicoloRecord) => {
    corrente.current = f;
    setFascicolo(f);
  }, []);

  const invia = useCallback(
    async (keepalive = false): Promise<boolean> => {
      const inviata = corrente.current;
      const revInviata = revisione.current;
      const errore = (messaggio: string, extra?: { sessioneScaduta?: boolean; riprovaDaSolo?: boolean }) => {
        setSalvataggio({ stato: "errore", messaggio, ...extra });
        return false;
      };
      setSalvataggio({ stato: "in_corso" });
      try {
        const corpo = JSON.stringify({
          archiviato: inviata.stato === "archiviato",
          commessa: inviata.commessa,
          clienteCF: inviata.clienteCF,
          tipoDispositivo: inviata.tipoDispositivo,
          operatore: inviata.operatore,
          contenuto: inviata.contenuto,
          ifUltimaModifica: base.current.ultimaModifica,
        });
        const res = await fetch(url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: corpo,
          keepalive: keepalive && corpo.length < KEEPALIVE_MAX,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = await readJson(res);

        if (res.status === 409) {
          const letta = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
          const attuale = (await readJson(letta)).fascicolo as FascicoloRecord | undefined;
          if (!letta.ok || !attuale) throw new TypeError("network");
          const { unito, conflitti } = unisciFascicolo(base.current, corrente.current, attuale);
          if (conflitti.length > 0) {
            altrui.current = attuale;
            setSalvataggio({ stato: "conflitto", campi: conflitti });
            return false;
          }
          base.current = attuale;
          revisione.current++;
          mostra(conStato(unito));
          setSalvataggio({ stato: "modificato" });
          avvisaRef.current("Unite le modifiche salvate da un'altra postazione");
          return true; // resta "da salvare": ci pensa chi ha chiamato
        }
        if (res.status === 401) {
          return errore("Sessione scaduta: quello che hai scritto è ancora qui.", { sessioneScaduta: true });
        }
        if (!res.ok) {
          const messaggio = body.error || "Salvataggio non riuscito";
          if (res.status < 500) return errore(messaggio);
          tentativi.current++;
          return errore(messaggio, { riprovaDaSolo: true });
        }

        const salvata = body.fascicolo as FascicoloRecord;
        const { ultimaModifica, versione } = salvata;
        base.current = { ...inviata, ultimaModifica, versione };
        revisioneSalvata.current = revInviata;
        tentativi.current = 0;
        mostra({ ...corrente.current, ultimaModifica, versione });
        setSalvataggio(daSalvare() ? { stato: "modificato" } : { stato: "salvato", quando: new Date() });
        return true;
      } catch (err) {
        tentativi.current++;
        const nome = (err as Error)?.name;
        const messaggio =
          nome === "TimeoutError" || nome === "AbortError"
            ? "Il server non ha risposto in tempo."
            : networkErrorMessage(err).replace(/^network$/, "Il server non risponde.");
        return errore(messaggio, { riprovaDaSolo: true });
      }
    },
    [daSalvare, mostra, url]
  );

  /** Un solo invio per volta: chi arriva mentre uno è in corso aspetta quello. */
  const inviaUno = useCallback(
    (keepalive = false): Promise<boolean> => {
      if (!inVolo.current) {
        inVolo.current = invia(keepalive).finally(() => {
          inVolo.current = null;
        });
      }
      return inVolo.current;
    },
    [invia]
  );

  // In un ref perché si richiama da sé (dopo ogni invio può restare altro da
  // salvare) senza dover rifare tutte le funzioni a ogni passaggio.
  const programma = useRef<(attesa?: number) => void>(() => {});
  useEffect(() => {
    programma.current = (attesa = AUTOSAVE_MS) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        if (!daSalvare() || altrui.current) return;
        const ok = await inviaUno();
        if (!daSalvare() || altrui.current) return;
        if (ok) programma.current();
        else if (tentativi.current > 0) {
          programma.current(ATTESE_RIPROVA_MS[Math.min(tentativi.current, ATTESE_RIPROVA_MS.length) - 1]);
        }
      }, attesa);
    };
  }, [daSalvare, inviaUno]);

  /** Salva adesso tutto quello che c'è in sospeso; false se qualcosa resta fuori. */
  const salva = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    while (daSalvare()) {
      if (altrui.current) return false;
      if (!(await inviaUno())) {
        if (tentativi.current > 0) programma.current(ATTESE_RIPROVA_MS[0]);
        return false;
      }
    }
    return true;
  }, [daSalvare, inviaUno]);

  const modifica = useCallback(
    (aggiorna: (prev: FascicoloRecord) => FascicoloRecord) => {
      // Si parte sempre dall'ultima versione, non da quella catturata al
      // render: due caselle toccate in rapida successione non si annullano.
      mostra(conStato(aggiorna(corrente.current)));
      revisione.current++;
      if (altrui.current) return; // in attesa che l'operatore scelga
      if (!inVolo.current) setSalvataggio((s) => (s.stato === "errore" ? s : { stato: "modificato" }));
      programma.current();
    },
    [mostra]
  );

  const modificaSezione = useCallback(
    <K extends keyof FascicoloContenuto>(
      sezione: K,
      patch: Partial<FascicoloContenuto[K]> | ((prev: FascicoloContenuto[K]) => Partial<FascicoloContenuto[K]>)
    ) =>
      modifica((prev) => {
        const attuale = prev.contenuto[sezione];
        const p = typeof patch === "function" ? patch(attuale) : patch;
        return { ...prev, contenuto: { ...prev.contenuto, [sezione]: { ...attuale, ...p } } };
      }),
    [modifica]
  );

  /** Prende per buona una versione arrivata dal server (matricola generata,
   * stampa registrata) senza perdere ciò che si è scritto intanto. */
  const accogli = useCallback(
    (dalServer: FascicoloRecord) => {
      const { unito } = unisciFascicolo(base.current, corrente.current, dalServer);
      base.current = dalServer;
      mostra(conStato(unito));
    },
    [mostra]
  );

  const risolviConflitto = useCallback(
    (scelta: "mie" | "altrui") => {
      const loro = altrui.current;
      if (!loro) return;
      const { unito } =
        scelta === "mie"
          ? unisciFascicolo(base.current, corrente.current, loro)
          : unisciFascicolo(base.current, loro, corrente.current);
      altrui.current = null;
      base.current = loro;
      revisione.current++;
      mostra(conStato({ ...unito, ultimaModifica: loro.ultimaModifica, versione: loro.versione }));
      void salva();
    },
    [mostra, salva]
  );

  /** Da chiamare subito prima di lasciare la pagina perché eliminata: non c'è
   * più niente da salvare. */
  const segnaEliminata = useCallback(() => {
    eliminata.current = true;
    if (timer.current) clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    let nascostaDa = 0;

    // Tornando indietro col browser la pagina può mostrare una copia vecchia:
    // si confronta con il foglio, e si aggiorna solo se qui non c'è nulla in
    // sospeso.
    async function riallinea(avvisare: boolean) {
      if (daSalvare() || inVolo.current || altrui.current) return;
      try {
        const res = await fetch(url, { cache: "no-store" });
        const attuale = (await readJson(res)).fascicolo as FascicoloRecord | undefined;
        if (!res.ok || !attuale || daSalvare() || inVolo.current) return;
        if (attuale.ultimaModifica === base.current.ultimaModifica) return;
        base.current = attuale;
        mostra(attuale);
        if (avvisare) avvisaRef.current("Aggiornata con le modifiche di un'altra postazione");
      } catch {
        // Solo un controllo in più: se la rete manca lo dirà il salvataggio.
      }
    }

    function onVisibilita() {
      if (document.visibilityState === "hidden") {
        nascostaDa = Date.now();
        // Su tablet cambiare app può chiudere la pagina senza altri avvisi.
        if (daSalvare() && !altrui.current) void inviaUno(true);
      } else if (nascostaDa && Date.now() - nascostaDa > RIALLINEA_DOPO_MS) {
        void riallinea(true);
      }
    }
    function onOnline() {
      if (daSalvare()) programma.current(0);
    }

    void riallinea(false);
    document.addEventListener("visibilitychange", onVisibilita);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilita);
      window.removeEventListener("online", onOnline);
      if (timer.current) clearTimeout(timer.current);
      // Uscita con un clic sul menu: gli ultimi caratteri non aspettano più
      // l'autosalvataggio, che andrebbe perso con la pagina.
      if (daSalvare() && !altrui.current) {
        void inviaUno(true).then((ok) => {
          if (ok && daSalvare()) void inviaUno(true);
        });
      }
    };
  }, [daSalvare, inviaUno, mostra, url]);

  return { fascicolo, salvataggio, modifica, modificaSezione, salva, daSalvare, accogli, risolviConflitto, segnaEliminata };
}

export type EditorFascicolo = ReturnType<typeof useFascicolo>;
