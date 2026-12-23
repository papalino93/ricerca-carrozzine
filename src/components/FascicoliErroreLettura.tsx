"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/** Mostrato quando il foglio non si riesce a leggere: prima la pagina
 * diceva "Nessuna fascicolazione ancora", come se l'archivio fosse vuoto. */
export function FascicoliErroreLettura({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [inCorso, startTransition] = useTransition();
  return (
    <div className="banner error fasc-errore" role="alert">
      <span>{children}</span>
      <button type="button" className="btn" disabled={inCorso} onClick={() => startTransition(() => router.refresh())}>
        {inCorso ? "Riprovo…" : "Riprova"}
      </button>
    </div>
  );
}
