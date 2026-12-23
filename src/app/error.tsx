"use client";

import { FrontBar } from "@/components/FrontBar";
import { SchermataErrore } from "@/components/SchermataErrore";

/**
 * Rete di sicurezza per qualunque errore non previsto in una pagina.
 * Senza questo file l'operatore vedrebbe la schermata predefinita del
 * framework — in inglese, con un codice esadecimale — al posto del suo
 * lavoro. Per l'amministrazione vedi admin/error.tsx.
 */
export default function ErrorePagina({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <FrontBar />
      <SchermataErrore error={error} retry={retry} uscita={{ href: "/", label: "Torna alla home" }} />
    </>
  );
}
