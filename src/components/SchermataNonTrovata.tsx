import Link from "next/link";
import { IconCerca } from "./ReceptionIcons";
import "@/app/styles/schermate.css";

/** Pagina o scheda inesistente: dice cosa può essere successo e offre dove
 * andare a cercare, invece del "404 This page could not be found" di serie. */
export function SchermataNonTrovata({ collegamenti }: { collegamenti: { href: string; label: string }[] }) {
  return (
    <div className="wrap">
      <div className="panel schermata">
        <span className="schermata-icona" aria-hidden="true">
          <IconCerca />
        </span>
        <h1>Qui non c&apos;è niente</h1>
        <p className="schermata-testo">
          La scheda che cerchi non esiste più, ha cambiato nome, oppure l&apos;indirizzo non è scritto bene. Cercala
          dall&apos;elenco.
        </p>
        <div className="schermata-azioni">
          {collegamenti.map((c, i) => (
            <Link key={c.href} href={c.href} className={i === 0 ? "btn primary" : "btn"}>
              {c.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
