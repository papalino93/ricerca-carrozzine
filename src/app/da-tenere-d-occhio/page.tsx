import type { Metadata } from "next";
import Link from "next/link";
import { listClients } from "@/lib/clients";
import { listCommesse } from "@/lib/commesse";
import { listDevices } from "@/lib/devices";
import { leggi } from "@/lib/home";
import { AMBITO_LABEL, buildWatchGroups, watchGroupLabel } from "@/lib/watchlist";
import { DeskRefresh } from "@/components/DeskRefresh";
import { FrontBar } from "@/components/FrontBar";
import { hrefGruppo, posizioni, WatchTitolo, WatchVoce } from "@/components/WatchList";
import "@/app/styles/home.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Da tenere d'occhio — Medical Center" };

/** Elenco completo di "Da tenere d'occhio", senza il tetto per gruppo che
 * applica la home, con in più cosa fare per ogni gruppo e il telefono di chi
 * va sentito. */
export default async function DaTenereDOcchioPage({
  searchParams,
}: {
  searchParams: Promise<{ gruppo?: string | string[] }>;
}) {
  const [{ gruppo }, devices, commesse, clients] = await Promise.all([
    searchParams,
    leggi(listDevices(), []),
    leggi(listCommesse(), []),
    // Solo per recuperare i telefoni mancanti: se fallisce si vede lo stesso
    // tutto il resto, quindi non conta come elenco incompleto.
    leggi(listClients(), []),
  ]);

  const parziale = !devices.ok || !commesse.ok;
  const groups = buildWatchGroups(devices.v, commesse.v, clients.v);
  const totale = groups.reduce((n, g) => n + g.rows.length, 0);

  // Un gruppo valido ma vuoto (l'ultima voce appena sistemata) va detto:
  // mostrare al suo posto tutti gli altri sembrerebbe un filtro rotto.
  const chiave = typeof gruppo === "string" ? gruppo : undefined;
  const filtro = watchGroupLabel(chiave);
  const visibili = filtro ? groups.filter((g) => g.key === chiave) : groups;

  return (
    <>
      <FrontBar />
      <DeskRefresh />
      <div className="wrap wide watch-page">
        <header className="page-header">
          <h1>Da tenere d&apos;occhio</h1>
          <p className="sub">
            {totale > 0
              ? `${posizioni(totale)} su cui c'è qualcosa da fare.`
              : parziale
                ? "Elenco non disponibile."
                : "Niente da sistemare al momento."}
          </p>
        </header>

        {parziale ? (
          <div className="banner error" role="alert">
            {devices.ok
              ? "Google Sheets non ha risposto sulle commesse: qui sotto ci sono solo gli ausili."
              : commesse.ok
                ? "Google Sheets non ha risposto sugli ausili: qui sotto ci sono solo le commesse."
                : "Google Sheets non risponde: ricarica la pagina fra qualche istante."}
          </div>
        ) : null}

        {groups.length > 0 ? (
          <nav className="watch-filters" aria-label="Filtra per motivo">
            <Link
              href="/da-tenere-d-occhio"
              replace
              scroll={false}
              prefetch={false}
              className={filtro ? "" : "active"}
              aria-current={filtro ? undefined : "page"}
            >
              Tutto <span>{totale}</span>
            </Link>
            {groups.map((g) => (
              <Link
                key={g.key}
                href={hrefGruppo(g.key)}
                replace
                scroll={false}
                prefetch={false}
                className={g.key === chiave ? "active" : ""}
                aria-current={g.key === chiave ? "page" : undefined}
              >
                {g.label} <span>{g.rows.length}</span>
              </Link>
            ))}
          </nav>
        ) : null}

        {visibili.length === 0 && !parziale ? (
          <div className="home-watch-ok">
            {filtro ? (
              <>
                <b>{filtro}: niente al momento.</b>{" "}
                {totale > 0 ? <Link href="/da-tenere-d-occhio">Vedi tutto il resto</Link> : null}
              </>
            ) : (
              <>
                <b>Tutto in ordine.</b> Nessun rientro in scadenza, nessuna commessa ferma e nessun
                ausilio da sistemare.
              </>
            )}
          </div>
        ) : null}

        {(["clienti", "magazzino"] as const).map((ambito) => {
          const suoi = visibili.filter((g) => g.ambito === ambito);
          return suoi.length > 0 ? (
            <section key={ambito} className="watch-band">
              <h2>{AMBITO_LABEL[ambito]}</h2>
              {suoi.map((g) => (
                <div key={g.key} className={`watch-card watch-${g.tone}`}>
                  <h3 className="watch-head">
                    <WatchTitolo g={g} />
                  </h3>
                  <p className="watch-azione">{g.azione}</p>
                  <ul>
                    {g.rows.map((r) => (
                      <WatchVoce key={`${r.cat}-${r.code}`} r={r} estesa />
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ) : null;
        })}
      </div>
    </>
  );
}
