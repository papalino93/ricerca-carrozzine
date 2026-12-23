import type { Metadata } from "next";
import { FrontBar } from "@/components/FrontBar";
import { SchermataNonTrovata } from "@/components/SchermataNonTrovata";

export const metadata: Metadata = { title: "Pagina non trovata — Medical Center" };

/** Indirizzi inesistenti e schede non trovate (es. un cliente eliminato). */
export default function NonTrovata() {
  return (
    <>
      <FrontBar />
      <SchermataNonTrovata
        collegamenti={[
          { href: "/", label: "Torna alla home" },
          { href: "/clienti", label: "Clienti" },
          { href: "/commesse", label: "Commesse" },
        ]}
      />
    </>
  );
}
