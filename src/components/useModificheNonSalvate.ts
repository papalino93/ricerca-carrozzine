"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "./ConfirmDialog";

/**
 * Chiede conferma prima di lasciare la pagina con modifiche non salvate:
 * sia chiudendo o ricaricando la scheda (avviso del browser), sia seguendo
 * un collegamento interno, che con la navigazione lato client non passa da
 * "beforeunload".
 */
export function useModificheNonSalvate(attivo: boolean) {
  const conferma = useConfirm();
  const router = useRouter();

  useEffect(() => {
    if (!attivo) return;

    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
    }

    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;

      e.preventDefault();
      e.stopPropagation();
      void conferma({
        title: "Uscire senza salvare?",
        description: "Le modifiche fatte in questa pagina andranno perse.",
        confirmLabel: "Esci senza salvare",
        tone: "danger",
      }).then((ok) => {
        if (ok) router.push(`${url.pathname}${url.search}${url.hash}`);
      });
    }

    window.addEventListener("beforeunload", onBeforeUnload);
    // In fase di cattura: deve arrivare prima del gestore di next/link.
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("click", onClick, true);
    };
  }, [attivo, conferma, router]);
}
