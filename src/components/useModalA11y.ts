"use client";

import { useEffect, useInsertionEffect, useRef } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

// Finestre aperte in questo momento, dalla più bassa alla più alta. Una
// conferma ("Eliminare?") si apre SOPRA la scheda che l'ha chiesta: senza
// sapere quale delle due sta davanti, Esc le chiudeva entrambe e Tab
// rimbalzava sempre su "Annulla", rendendo irraggiungibile il pulsante di
// conferma da tastiera.
const openDialogs: symbol[] = [];

/**
 * Comportamento condiviso delle finestre: Escape per chiudere, Tab confinato
 * nella finestra e ritorno del fuoco al comando che l'aveva aperta. Evita di
 * replicare quattro varianti quasi uguali nei modali del gestionale.
 */
export function useModalA11y(onClose: () => void, enabled = true) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Il comando da cui si è partiti va annotato PRIMA che un campo con
  // autoFocus dentro la finestra si prenda il fuoco: in un normale effect
  // sarebbe già tardi, e alla chiusura il fuoco andrebbe perso.
  useInsertionEffect(() => {
    if (!enabled) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const token = Symbol("dialog");
    openDialogs.push(token);
    const isTopmost = () => openDialogs[openDialogs.length - 1] === token;

    const focusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) => !element.hasAttribute("hidden") && element.getClientRects().length > 0
      );

    const focusFrame = window.requestAnimationFrame(() => {
      // Un campo con autoFocus ha già scelto da dove partire.
      if (dialog.contains(document.activeElement)) return;
      const first = focusable()[0];
      if (first?.matches("input, select, textarea")) {
        first.focus();
        return;
      }
      // Altrimenti il primo elemento è quasi sempre la ×: mettere lì il
      // fuoco invitava a chiudere con Invio appena aperta. Lo prende la
      // finestra stessa, e il primo Tab porta al primo comando.
      if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
      dialog.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTopmost()) return;
      if (event.key === "Escape") {
        // Già gestito da qualcosa dentro la finestra (es. un menu di
        // suggerimenti aperto): Esc chiude quello, non tutta la scheda.
        if (event.defaultPrevented) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (!dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    // Selezionando del testo in un campo capita di rilasciare il mouse fuori
    // dalla finestra: il browser lo riporta come un clic sullo sfondo, che
    // chiudeva la scheda buttando via quanto scritto. Conta dove il gesto è
    // iniziato, non dove finisce.
    let pressStartedInside = false;
    const onPointerDown = (event: PointerEvent) => {
      pressStartedInside = event.target instanceof Node && dialog.contains(event.target);
    };
    const onClickCapture = (event: MouseEvent) => {
      const startedInside = pressStartedInside;
      pressStartedInside = false;
      if (!startedInside || !isTopmost()) return;
      const target = event.target;
      // Solo lo sfondo di QUESTA finestra: tutto il resto passa.
      if (target instanceof Node && target !== dialog && target.contains(dialog)) {
        event.stopPropagation();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("click", onClickCapture, true);
    return () => {
      const index = openDialogs.indexOf(token);
      if (index !== -1) openDialogs.splice(index, 1);
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("click", onClickCapture, true);
      const returnFocus = returnFocusRef.current;
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [enabled]);

  return dialogRef;
}
