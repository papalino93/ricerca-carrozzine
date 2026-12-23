import Link from "next/link";
import { telHref, type WatchGroup, type WatchRow } from "@/lib/watchlist";

/** Pezzi condivisi fra l'anteprima della home e la pagina completa "Da
 * tenere d'occhio", perché una stessa voce si legga allo stesso modo. */

export const posizioni = (n: number) => (n === 1 ? "1 posizione" : `${n} posizioni`);

export const hrefGruppo = (key: string) => `/da-tenere-d-occhio?gruppo=${encodeURIComponent(key)}`;

/** Una voce: tutta la riga apre il record; accanto, dove serve sentire
 * qualcuno, il numero da chiamare. */
export function WatchVoce({ r, estesa = false }: { r: WatchRow; estesa?: boolean }) {
  const tel = estesa ? telHref(r.telefono) : null;
  return (
    <li className="watch-row">
      <Link href={r.href} prefetch={false} className="watch-row-link">
        <span className="watch-code">{r.code}</span>
        <span className="watch-who">
          <span className="watch-rest">
            <b>{r.cat}</b> {r.rest}
          </span>
          {estesa && r.nota ? <span className="watch-nota">{r.nota}</span> : null}
        </span>
        {r.when ? <span className={`watch-when${r.urgent ? " urgent" : ""}`}>{r.when}</span> : null}
      </Link>
      {tel ? (
        <a href={tel} className="watch-tel" aria-label={`Chiama ${r.rest}: ${r.telefono}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6.5 3.5h3l1.6 4.2-2 1.5a12 12 0 0 0 5.7 5.7l1.5-2 4.2 1.6v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
          </svg>
          <span>{r.telefono}</span>
        </a>
      ) : null}
    </li>
  );
}

export function WatchTitolo({ g }: { g: WatchGroup }) {
  return (
    <>
      <span className="watch-dot" aria-hidden="true" />
      <span className="watch-label">{g.label}</span>
      <span className="watch-count">{g.rows.length}</span>
    </>
  );
}
