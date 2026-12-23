import Link from "next/link";
import { Suspense } from "react";
import { getSettings } from "@/lib/settings";
import { listDevices, STATUS_LABEL, type Device } from "@/lib/devices";
import { listCommesse } from "@/lib/commesse";
import { COMMESSA_STATUS_LABEL, type CommessaRecord } from "@/lib/commesse-types";
import { listClients, type ClientRecord } from "@/lib/clients";
import {
  leggi,
  listFascicolazioniRicerca,
  type FascicolazioneRicerca,
  type Lettura,
} from "@/lib/home";
import { oraDiScandicci } from "@/lib/ora";
import { getWeather, type Weather } from "@/lib/weather";
import {
  AMBITO_LABEL,
  buildWatchGroups,
  daysUntil,
  RIENTRO_VICINO_GG,
  type WatchGroup,
} from "@/lib/watchlist";
import { IconClienti, IconCommessa, IconFidelity, IconNoleggio } from "@/components/ReceptionIcons";
import { DeskClock } from "@/components/DeskClock";
import { DeskRefresh } from "@/components/DeskRefresh";
import { DeskSearch, type IndiceRicerca } from "@/components/DeskSearch";
import { hrefGruppo, posizioni, WatchTitolo, WatchVoce } from "@/components/WatchList";
import { LogoutButton } from "@/components/LogoutButton";
import "@/app/styles/home.css";

export const dynamic = "force-dynamic";

/** Righe mostrate per gruppo: la home è una sintesi, l'elenco completo sta
 * nella pagina dedicata. */
const ANTEPRIMA = 3;

type Dispositivi = Promise<Lettura<Device[]>>;
type Commesse = Promise<Lettura<CommessaRecord[]>>;
type Clienti = Promise<Lettura<ClientRecord[]>>;

/**
 * La home non aspetta nessuno: testata, ricerca e i quattro pulsanti escono
 * subito, e i pezzi che dipendono da Google Sheets o dal meteo arrivano
 * appena pronti, ognuno per conto suo (vedi i Suspense qui sotto). Al banco
 * la prima cosa che si fa è toccare "Noleggia" o cercare un nome: nessuna
 * delle due deve restare ferma dietro una lettura lenta.
 */
export default function ReceptionPage() {
  // Letture avviate tutte insieme, senza attenderle: sommarle in serie
  // aggiungerebbe un giro verso Google Sheets per ognuna.
  const devices = leggi(listDevices(), []);
  const commesse = leggi(listCommesse(), []);
  const clients = leggi(listClients(), []);
  const fascicolazioni = leggi(listFascicolazioniRicerca(), []);
  const settings = leggi(getSettings(), null);
  const ora = oraDiScandicci(new Date());

  const rientriVicini = devices.then(
    ({ v }) =>
      v.filter((d) => {
        if (d.archiviato || d.stato !== "noleggiato") return false;
        const giorni = daysUntil(d.alPrevisto);
        return giorni !== null && giorni <= RIENTRO_VICINO_GG;
      }).length
  );
  const aperte = commesse.then(({ v }) => v.filter((c) => c.stato !== "ritirata").length);
  const conPremio = Promise.all([settings, clients]).then(([s, c]) => {
    const soglia = s.v?.sogliaPremioPunti ?? 0;
    return soglia > 0 ? c.v.filter((x) => x.punti >= soglia).length : 0;
  });

  // I quattro riquadri sono pulsanti, non statistiche: il disegno e il nome
  // della sezione sono la cosa grande. Il numero compare solo dove segnala
  // del lavoro da fare e sparisce quando è zero: così un numero visibile
  // vuol dire sempre "guarda qui", mai "non c'è niente".
  const TILES: {
    href: string;
    icon: React.ReactNode;
    color: string;
    label: string;
    sub: string;
    conta?: Promise<number>;
    uno?: string;
    molti?: string;
  }[] = [
    {
      href: "/noleggi",
      icon: <IconNoleggio />,
      color: "info",
      label: "Noleggia",
      sub: "Consegne, rientri e magazzino",
      conta: rientriVicini,
      uno: "in scadenza",
      molti: "in scadenza",
    },
    {
      href: "/commesse",
      icon: <IconCommessa />,
      color: "warn",
      label: "Commesse",
      sub: "Nuovi ordini, avvisi e ritiri",
      conta: aperte,
      uno: "aperta",
      molti: "aperte",
    },
    {
      href: "/fidelity",
      icon: <IconFidelity />,
      color: "purple",
      label: "Fidelity",
      sub: "Tessere, punti e premi",
      conta: conPremio,
      uno: "con premio",
      molti: "con premio",
    },
    {
      href: "/clienti",
      icon: <IconClienti />,
      color: "accent",
      label: "Clienti",
      sub: "Anagrafica e storico",
    },
  ];

  return (
    <div className="desk home">
      <DeskRefresh />
      <div className="desk-inner">
        <h1 className="sr-only">Medical Center: banco</h1>
        <header className="desk-header">
          <div className="desk-top">
            <span className="desk-brand">
              <span className="desk-brand-chip">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/medical-center-brand.png" alt="Medical Center" />
              </span>
            </span>
            <DeskSearch indice={indiceRicerca(devices, clients, commesse, fascicolazioni)} />
            <div className="desk-top-right">
              <Suspense fallback={<DeskClock weather={null} iniziale={ora} attesa />}>
                <Orologio weather={getWeather()} ora={ora} />
              </Suspense>
              <Link href="/admin" prefetch={false} className="desk-admin-link">
                Amministrazione ↗
              </Link>
              <LogoutButton className="desk-admin-link desk-logout" />
            </div>
          </div>
        </header>

        <nav className="home-tiles" aria-label="Sezioni">
          {TILES.map((t) => (
            <Link key={t.href} href={t.href} className={`home-tile desk-tile-${t.color}`}>
              <span className="desk-tile-icon">{t.icon}</span>
              <span className="home-tile-text">
                <span className="home-tile-label">{t.label}</span>
                <span className="home-tile-sub">{t.sub}</span>
              </span>
              {t.conta ? (
                <Suspense fallback={null}>
                  <Distintivo conta={t.conta} uno={t.uno ?? ""} molti={t.molti ?? ""} />
                </Suspense>
              ) : null}
            </Link>
          ))}
        </nav>

        <nav className="home-shortcuts" aria-label="Scorciatoie">
          <Link href="/admin/fascicoli/nuovo" prefetch={false}>+ Nuova fascicolazione</Link>
          <Link href="/admin/fascicoli" prefetch={false}>Fascicolazioni</Link>
          <Link href="/admin/registro" prefetch={false}>Registro</Link>
          <Link href="/guida" prefetch={false}>Guida</Link>
        </nav>

        <Suspense fallback={<AttesaTenereDOcchio />}>
          <TenereDOcchio letture={Promise.all([devices, commesse, clients, settings])} />
        </Suspense>
      </div>
    </div>
  );
}

async function Orologio({
  weather,
  ora,
}: {
  weather: Promise<Weather | null>;
  ora: ReturnType<typeof oraDiScandicci>;
}) {
  return <DeskClock weather={await weather} iniziale={ora} />;
}

async function Distintivo({ conta, uno, molti }: { conta: Promise<number>; uno: string; molti: string }) {
  const n = await conta;
  if (n === 0) return null;
  return (
    <span className="home-tile-badge">
      {n} {n === 1 ? uno : molti}
    </span>
  );
}

/** Tutto ciò che si può cercare dalla home, ridotto a quello che serve per
 * trovarlo e riconoscerlo: di qui passa solo questo, non i record interi. */
async function indiceRicerca(
  devicesP: Dispositivi,
  clientsP: Clienti,
  commesseP: Commesse,
  fascicolazioniP: Promise<Lettura<FascicolazioneRicerca[]>>
): Promise<IndiceRicerca> {
  const [devices, clients, commesse, fascicolazioni] = await Promise.all([
    devicesP,
    clientsP,
    commesseP,
    fascicolazioniP,
  ]);
  const unisci = (...parti: (string | null | undefined)[]) => parti.filter(Boolean).join(" ");
  return {
    parziale: !devices.ok || !clients.ok || !commesse.ok || !fascicolazioni.ok,
    gruppi: [
      {
        nome: "Clienti",
        tutti: "/clienti?q=",
        voci: clients.v.map((c) => ({
          id: c.nome,
          titolo: c.nome,
          sottotitolo: c.telefono || c.cellulare || "",
          telefoni: unisci(c.telefono, c.cellulare),
          href: `/clienti/${encodeURIComponent(c.nome)}`,
        })),
      },
      {
        nome: "Ausili",
        tutti: "/noleggi?q=",
        voci: devices.v
          .filter((d) => !d.archiviato)
          .map((d) => ({
            id: d.codice,
            titolo: `${d.codice} — ${unisci(d.marca, d.modello)}`,
            sottotitolo: [d.categoria, STATUS_LABEL[d.stato], d.cliente].filter(Boolean).join(" · "),
            altro: unisci(d.marca, d.modello, d.categoria, d.sottocategoria, d.cliente, d.contratto),
            telefoni: d.telefono ?? "",
            href: `/noleggi?q=${encodeURIComponent(d.codice)}`,
          })),
      },
      {
        nome: "Commesse",
        tutti: "/admin/commesse?q=",
        voci: commesse.v.map((c) => ({
          id: c.numero,
          titolo: `Commessa ${c.numero}`,
          sottotitolo: [
            c.cliente,
            c.stato === "in_lavorazione" ? "Ordinata" : COMMESSA_STATUS_LABEL[c.stato],
          ].join(" · "),
          altro: c.cliente,
          telefoni: unisci(c.telefono, c.cellulare),
          // Le aperte si lavorano al banco; una ritirata lì sta in archivio,
          // mentre la pagina di amministrazione si apre già sul punto giusto.
          href: `${c.stato === "ritirata" ? "/admin/commesse" : "/commesse"}?q=${encodeURIComponent(c.numero)}`,
        })),
      },
      {
        nome: "Fascicolazioni",
        voci: fascicolazioni.v.map((f) => ({
          id: f.numero,
          titolo: `Fascicolazione ${f.numero}`,
          sottotitolo: f.cliente,
          altro: f.cliente,
          href: `/admin/fascicoli/${encodeURIComponent(f.numero)}`,
        })),
      },
    ],
  };
}

/** "Da tenere d'occhio": le cose su cui si può agire oggi e che altrimenti
 * si scoprirebbero solo entrando pagina per pagina. */
async function TenereDOcchio({
  letture,
}: {
  letture: Promise<
    [Lettura<Device[]>, Lettura<CommessaRecord[]>, Lettura<ClientRecord[]>, Lettura<unknown>]
  >;
}) {
  const [devices, commesse, clients, settings] = await letture;
  const groups = buildWatchGroups(devices.v, commesse.v);
  const totale = groups.reduce((n, g) => n + g.rows.length, 0);
  // Senza ausili e commesse l'elenco è incompleto; senza clienti o
  // impostazioni mancano solo la ricerca e il numero sulla card Fidelity.
  const elencoParziale = !devices.ok || !commesse.ok;
  const datiParziali = elencoParziale || !clients.ok || !settings.ok;

  return (
    <section className="home-watch" aria-labelledby="home-watch-title">
      <div className="home-watch-head">
        <h2 id="home-watch-title">Da tenere d&apos;occhio</h2>
        {totale > 0 ? (
          <Link href="/da-tenere-d-occhio" prefetch={false} className="home-watch-all">
            Vedi {totale === 1 ? "la posizione" : `tutte le ${posizioni(totale)}`} →
          </Link>
        ) : null}
      </div>

      {datiParziali ? (
        <div className="banner error" role="alert">
          Google Sheets non risponde: i numeri di questa pagina potrebbero essere incompleti. Ricarica
          fra qualche istante.
        </div>
      ) : null}

      {totale === 0 && !elencoParziale ? (
        <div className="home-watch-ok">
          <b>Tutto in ordine.</b> Nessun rientro in scadenza, nessuna commessa ferma e nessun ausilio
          da sistemare.
        </div>
      ) : null}

      {(["clienti", "magazzino"] as const).map((ambito) => {
        const suoi = groups.filter((g) => g.ambito === ambito);
        return suoi.length > 0 ? (
          <div key={ambito} className={`home-watch-band ${ambito}`}>
            <h3>{AMBITO_LABEL[ambito]}</h3>
            <div className="home-watch-grid">
              {suoi.map((g) => (
                <Gruppo key={g.key} g={g} />
              ))}
            </div>
          </div>
        ) : null;
      })}
    </section>
  );
}

function Gruppo({ g }: { g: WatchGroup }) {
  const altre = g.rows.length - ANTEPRIMA;
  return (
    <div className={`watch-card watch-${g.tone}`}>
      <Link href={hrefGruppo(g.key)} prefetch={false} className="watch-head">
        <WatchTitolo g={g} />
      </Link>
      <ul>
        {g.rows.slice(0, ANTEPRIMA).map((r) => (
          <WatchVoce key={`${r.cat}-${r.code}`} r={r} />
        ))}
      </ul>
      {altre > 0 ? (
        <Link href={hrefGruppo(g.key)} prefetch={false} className="watch-more">
          {altre === 1 ? "+1 altra" : `+${altre} altre`}
        </Link>
      ) : null}
    </div>
  );
}

function AttesaTenereDOcchio() {
  return (
    <section className="home-watch" aria-busy="true">
      <div className="home-watch-head">
        <h2>Da tenere d&apos;occhio</h2>
      </div>
      <span className="sr-only">Caricamento in corso…</span>
      <div className="home-watch-grid" style={{ marginTop: 18 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skel-bar" style={{ height: 190, borderRadius: 14 }} />
        ))}
      </div>
    </section>
  );
}
