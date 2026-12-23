"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ricongiungiFoto,
  STATUS_COLOR,
  STATUS_LABEL,
  STATUS_OPTIONS,
  type Device,
  type DeviceLeggero,
  type DeviceStatus,
} from "@/lib/device-types";
import { DeviceCard } from "./DeviceCard";
import { DevicePublicViewModal } from "./DevicePublicViewModal";
import { StatTiles } from "./StatTiles";
import { DocumentPanel } from "./DocumentPanel";
import { QuickRentModal } from "./QuickRentModal";
import { Toast } from "./Toast";
import type { DocumentoTipo } from "@/lib/pdf/VerbaleDocument";
import type { Tariffa } from "@/lib/tariffe-types";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { cercaDispositivi, fmtDateIt, giorniFuori } from "@/lib/noleggi-ui";
import { useConfirm } from "./ConfirmDialog";
import "@/app/styles/noleggi.css";

// Deve combaciare con le etichette del righello (35/40/45/50/55, distanziate
// in modo uniforme): usare un altro WMIN qui sposta i punti rispetto alle
// etichette (es. 44 finiva visivamente sotto l'etichetta "45").
const WMIN = 35;
const WMAX = 55;
const RULER_TICKS = [35, 40, 45, 50, 55];

// La larghezza seduta ha senso solo per le carrozzine: se in futuro si
// aggiungono altre categorie (rollatori, stampelle...) il filtro si nasconde
// da solo quando non è quella la categoria selezionata.
const WIDTH_RELEVANT_CATEGORY = "Carrozzine";
const DEVICES_PAGE_SIZE = 24;

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

interface SearchClientProps {
  initialDevices: Device[];
  categories: string[];
  tariffe: Tariffa[];
  /** Testo già digitato nella ricerca della home: arriva come parametro
   * nell'indirizzo, così quello che l'operatore ha scritto al banco non va
   * perso nel passaggio da una pagina all'altra. */
  initialQuery?: string;
  /** Arrivando da "Nuovo noleggio" nella scheda di un cliente: si sceglie
   * l'ausilio e il suo nome è già scritto nel modulo. */
  initialCliente?: string;
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti
   * quando si noleggia un ausilio, come già in Commesse. */
  clienti: { nome: string; telefono: string | null }[];
}

type SortKey = "larghezza" | "codice" | "marca" | "stato" | "cliente";

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "larghezza", label: "Larghezza" },
  { key: "codice", label: "Codice" },
  { key: "marca", label: "Marca" },
  { key: "stato", label: "Stato" },
  { key: "cliente", label: "Cliente" },
];

const ALL_STATUSES = new Set(STATUS_OPTIONS.map((o) => o.key));

// numeric: "N9" viene prima di "N10", come se li aspetta chi li legge.
const collator = new Intl.Collator("it", { numeric: true, sensitivity: "base" });

/** Confronto fra testi con le celle vuote sempre in fondo: ordinando per
 * cliente, gli ausili senza cliente occupavano tutta la prima schermata. */
function confronta(a: string | null, b: string | null): number {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  return collator.compare(a, b);
}

interface DocPrompt {
  device: Device;
  tipo?: DocumentoTipo;
  conferma?: string;
}

/** Un dispositivo venduto o rottamato non è noleggiabile: al banco non deve
 * comparire. Le risposte alle azioni (noleggio, rientro...) contengono
 * l'intero magazzino, archiviati compresi, quindi il filtro serve qui e non
 * solo al caricamento della pagina. */
function soloAttivi(list: Device[]): Device[] {
  return list.filter((d) => !d.archiviato);
}

export function SearchClient({
  initialDevices,
  categories,
  tariffe,
  initialQuery,
  initialCliente,
  clienti,
}: SearchClientProps) {
  const confirmAction = useConfirm();
  const [devices, setDevices] = useState(initialDevices);
  const devicesRef = useRef(initialDevices);
  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [width, setWidth] = useState<number | null>(null);
  // Prima la larghezza serviva solo a ORDINARE per vicinanza: si digitava
  // 44 e si continuava a vedere anche la 35 e la 55. Ora, quando c'è un
  // valore, filtra davvero: nasconde chi è più lontano di questa tolleranza.
  const [widthTolerance, setWidthTolerance] = useState(2);
  const [category, setCategory] = useState("Tutte");
  const [subcategory, setSubcategory] = useState("Tutte");
  // Solo "disponibile" di default: chi apre questa pagina senza una ricerca
  // già in mano vuole noleggiare qualcosa subito, non farsi distrarre da
  // ciò che è già fuori o da sistemare — quello resta a un tocco di
  // distanza sui filtri sopra. Con una ricerca scritta i filtri non contano
  // (vedi `filtered`), quindi vale lo stesso anche arrivando dalla home.
  const [statuses, setStatuses] = useState<Set<DeviceStatus>>(() => new Set(["disponibile"]));
  const [query, setQuery] = useState(initialQuery ?? "");
  const [sortBy, setSortBy] = useState<SortKey>("larghezza");
  const [visibleCount, setVisibleCount] = useState(DEVICES_PAGE_SIZE);
  // Le finestre vivono qui, non nella singola DeviceCard: appena il noleggio
  // viene confermato il dispositivo passa a "noleggiato" e sparisce
  // dall'elenco filtrato — se il verbale di consegna fosse dentro la card,
  // sparirebbe con lei prima che l'operatore lo veda.
  const [viewingCodice, setViewingCodice] = useState<string | null>(null);
  const [perCliente, setPerCliente] = useState(initialCliente?.trim() ?? "");
  const [rentingDevice, setRentingDevice] = useState<Device | null>(null);
  const [docPrompt, setDocPrompt] = useState<DocPrompt | null>(null);
  // Una sola operazione alla volta su tutta la pagina, non per singola
  // card: ogni salvataggio riscrive l'intero foglio, e due partiti insieme
  // dallo stesso schermo potevano annullarsi a vicenda.
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** Aumenta a ogni modifica salvata: un aggiornamento in background partito
   * prima di una modifica non deve riportare a schermo i dati vecchi. */
  const versioneRef = useRef(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Fuoco sulla ricerca solo con mouse e tastiera: su telefono aprirebbe la
  // tastiera a schermo coprendo mezza pagina prima ancora di averla vista.
  useEffect(() => {
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) searchRef.current?.focus();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  /** Gli errori restano a schermo di più: vanno letti, non intravisti. */
  function showToast(message: string, durata = 3000) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), durata);
  }

  function applyDevices(list: Device[]) {
    versioneRef.current += 1;
    setDevices(soloAttivi(list));
  }

  // In ordine alfabetico (tranne "Tutte", sempre prima): con più di una
  // manciata di categorie, cercarne una a colpo d'occhio nell'ordine
  // "storico" del foglio diventava difficile. Accanto, quanti ausili si
  // vedrebbero con gli stati scelti: si evita di aprire categorie vuote.
  const categoryOptions = useMemo(() => {
    const conta = new Map<string, number>();
    let totale = 0;
    for (const d of devices) {
      if (!statuses.has(d.stato)) continue;
      totale += 1;
      conta.set(d.categoria, (conta.get(d.categoria) ?? 0) + 1);
    }
    return [
      { nome: "Tutte", quanti: totale },
      ...[...categories]
        .sort((a, b) => a.localeCompare(b, "it"))
        .map((nome) => ({ nome, quanti: conta.get(nome) ?? 0 })),
    ];
  }, [categories, devices, statuses]);

  const subcategoryOptions = useMemo(() => {
    const pool = category === "Tutte" ? devices : devices.filter((d) => d.categoria === category);
    const values = Array.from(new Set(pool.map((d) => d.sottocategoria).filter(Boolean))).sort();
    return values as string[];
  }, [devices, category]);

  const stats = useMemo(() => {
    const counts: Record<DeviceStatus, number> = {
      disponibile: 0,
      noleggiato: 0,
      da_pulire: 0,
      guasto: 0,
      da_verificare: 0,
    };
    for (const d of devices) counts[d.stato] += 1;
    return counts;
  }, [devices]);

  async function refreshDevices(manuale = false) {
    const versione = versioneRef.current;
    if (manuale) setRefreshing(true);
    try {
      // Senza le foto, che sono già a schermo: pesano quanto tutto il resto
      // messo insieme. Si riscaricano solo se qualcuna è nuova o cambiata.
      const leggi = async (url: string): Promise<DeviceLeggero[]> => {
        const res = await fetch(url, { cache: "no-store" });
        const body = await readJson(res);
        if (!res.ok) throw new Error(body.error || "Aggiornamento non riuscito");
        return body.devices;
      };
      let esito = ricongiungiFoto(devicesRef.current, await leggi("/api/dispositivi?foto=no"));
      if (esito.mancanti) esito = ricongiungiFoto([], await leggi("/api/dispositivi"));
      if (versione !== versioneRef.current) return;
      setDevices(soloAttivi(esito.devices));
      setLastRefresh(new Date());
      setRefreshFailed(false);
    } catch {
      // Un aggiornamento in background che fallisce non interrompe chi sta
      // lavorando, ma accanto al conteggio lo si dice: credere aggiornati
      // dei dati vecchi è il modo in cui si noleggia due volte lo stesso
      // ausilio.
      setRefreshFailed(true);
      if (manuale) showToast("Aggiornamento non riuscito: controlla la connessione.", 6000);
    } finally {
      if (manuale) setRefreshing(false);
    }
  }

  useAutoRefresh(() => void refreshDevices());

  async function inviaEvento(d: Device, tipo: "restituzione" | "sanificazione"): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/dispositivi/${encodeURIComponent(d.codice)}/eventi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Operazione non riuscita");
      applyDevices(body.devices);
      return true;
    } catch (err) {
      showToast(networkErrorMessage(err), 8000);
      // Spesso vuol dire che un'altra postazione è arrivata prima, o che la
      // risposta si è persa a operazione fatta: si rilegge la situazione.
      void refreshDevices();
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleReturn(d: Device) {
    setViewingCodice(null);
    const giorni = giorniFuori(d.dal);
    const chi = [
      d.cliente,
      d.dal
        ? `dal ${fmtDateIt(d.dal)}${giorni != null ? ` (${giorni} ${giorni === 1 ? "giorno" : "giorni"})` : ""}`
        : null,
    ]
      .filter(Boolean)
      .join(", ");
    const ok = await confirmAction({
      title: `${d.codice} è rientrato?`,
      description: `${chi ? `A noleggio a ${chi}. ` : ""}Il noleggio si chiude e l'ausilio passa in “Da pulire”.`,
      confirmLabel: "Segna restituito",
    });
    if (!ok || !(await inviaEvento(d, "restituzione"))) return;
    // Il ritorno svuota cliente/telefono/contratto sul dispositivo: usiamo
    // "d" (lo stato di prima) per il verbale di restituzione, non la
    // versione aggiornata appena arrivata dall'API.
    setDocPrompt({ device: d, tipo: "restituzione", conferma: `${d.codice} segnato come restituito.` });
  }

  async function handleSanitize(d: Device) {
    setViewingCodice(null);
    if (await inviaEvento(d, "sanificazione")) showToast(`${d.codice} sanificato: ora è disponibile`);
  }

  function openRent(d: Device) {
    setViewingCodice(null);
    setRentingDevice(d);
  }

  function openDocument(d: Device) {
    setViewingCodice(null);
    setDocPrompt({ device: d });
  }

  const isSearching = query.trim().length > 0;
  // Mentre si sta ancora scrivendo ("4" di "44") il filtro non deve svuotare
  // l'elenco: vale solo da due cifre in su.
  const targetWidth = width != null && width >= 10 ? width : null;

  // Una ricerca libera è una richiesta puntuale ("trova questo codice/
  // cliente"): ignora i filtri di categoria/stato/larghezza e guarda in
  // tutto il magazzino, altrimenti un dispositivo noleggiato o guasto
  // resterebbe invisibile anche cercandolo per codice esatto.
  const senzaStato = useMemo(
    () =>
      devices.filter((d) => {
        if (category !== "Tutte" && d.categoria !== category) return false;
        if (subcategory !== "Tutte" && d.sottocategoria !== subcategory) return false;
        return (
          targetWidth == null ||
          (d.larghezza != null && Math.abs(d.larghezza - targetWidth) <= widthTolerance)
        );
      }),
    [devices, category, subcategory, targetWidth, widthTolerance]
  );

  const filtered = useMemo(() => {
    const list = isSearching
      ? cercaDispositivi(devices, query)
      : senzaStato.filter((d) => statuses.has(d.stato));
    const distanza = (d: Device) =>
      d.larghezza == null ? 999 : targetWidth ? Math.abs(d.larghezza - targetWidth) : d.larghezza;
    return [...list].sort((a, b) => {
      const primo =
        sortBy === "larghezza"
          ? distanza(a) - distanza(b)
          : sortBy === "stato"
            ? collator.compare(STATUS_LABEL[a.stato], STATUS_LABEL[b.stato])
            : confronta(a[sortBy], b[sortBy]);
      return primo || collator.compare(a.codice, b.codice);
    });
  }, [devices, senzaStato, isSearching, statuses, query, targetWidth, sortBy]);

  // Filtri, conteggi e righello continuano a considerare tutti gli ausili;
  // viene costruita soltanto una prima tranche di card, così l'apertura non
  // deve montare decine o centinaia di componenti in una volta sola.
  const visibleDevices = filtered.slice(0, visibleCount);
  const nascostiDalloStato = isSearching ? 0 : senzaStato.length - filtered.length;
  const viewingDevice = viewingCodice ? devices.find((d) => d.codice === viewingCodice) : undefined;

  function toggleStatus(key: DeviceStatus) {
    setStatuses((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function selectOnlyStatus(key: DeviceStatus) {
    setStatuses((prev) => (prev.size === 1 && prev.has(key) ? new Set(ALL_STATUSES) : new Set([key])));
  }

  function resetFiltri() {
    setQuery("");
    setCategory("Tutte");
    setSubcategory("Tutte");
    setWidth(null);
    setStatuses(new Set(["disponibile"]));
  }

  /** Il pallino può riferirsi a un ausilio oltre la prima tranche di card:
   * prima si fa in modo che la card esista, poi ci si scorre sopra. */
  function scrollToDevice(codice: string) {
    const idx = filtered.findIndex((d) => d.codice === codice);
    if (idx >= visibleCount) setVisibleCount(idx + 1);
    setTimeout(() => {
      document
        .getElementById(`device-${codice}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  function handleWidthInput(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    if (raw === "") {
      setWidth(null);
      return;
    }
    const n = Number(raw);
    // Non applichiamo il clamp qui: farlo a ogni tasto premuto correggeva
    // il valore a metà digitazione (es. scrivendo "44" cifra per cifra il
    // primo "4" veniva forzato a 33, poi il secondo "4" si accodava a
    // quello diventando "334" e quindi clampato a 55). Si limita solo
    // quando l'utente esce dal campo, vedi handleWidthBlur.
    if (!Number.isNaN(n)) setWidth(n);
  }

  function handleWidthBlur() {
    setWidth((w) => (w == null ? null : clamp(w, WMIN, WMAX)));
  }

  return (
    <div className="wrap nol-page">
      {/* Niente intestazione di marca qui dentro: la FrontBar sopra la
          pagina porta già logo e tasto Home. */}
      <header className="page-header nol-header">
        <h1>Trova l&apos;ausilio giusto</h1>
        <p className="sub">{devices.length} ausili in magazzino</p>
      </header>

      {perCliente ? (
        <div className="banner nol-per-cliente" role="status">
          <span>
            Nuovo noleggio per <strong>{perCliente}</strong>: scegli l&apos;ausilio e premi &ldquo;Noleggia&rdquo;.
          </span>
          <button className="btn small" type="button" onClick={() => setPerCliente("")}>
            Annulla
          </button>
        </div>
      ) : null}

      <div className="panel hero-search nol-search">
        <div className="nol-search-field">
          <input
            ref={searchRef}
            className="searchbox hero-searchbox"
            type="text"
            inputMode="search"
            enterKeyHint="search"
            aria-label="Cerca per codice, cliente, modello, telefono o misura"
            placeholder="Codice, cliente, modello…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleCount(DEVICES_PAGE_SIZE);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              // Su telefono "Cerca" chiude la tastiera e mostra i risultati.
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="nol-search-clear"
              aria-label="Cancella la ricerca"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              ×
            </button>
          ) : null}
        </div>
        {isSearching ? (
          <p className="nol-muted nol-search-note">
            Cerco in tutto il magazzino, anche fra gli ausili già a noleggio.
          </p>
        ) : null}
      </div>

      {!isSearching ? (
        <>
          <StatTiles
            tiles={[
              {
                key: "__all__",
                label: "Totale",
                value: devices.length,
                color: "var(--accent)",
                active: statuses.size === ALL_STATUSES.size,
              },
              ...STATUS_OPTIONS.map((o) => ({
                key: o.key,
                label: o.label,
                value: stats[o.key],
                color: STATUS_COLOR[o.key],
                active: statuses.size === 1 && statuses.has(o.key),
              })),
            ]}
            onSelect={(key) => (key === "__all__" ? setStatuses(new Set(ALL_STATUSES)) : selectOnlyStatus(key as DeviceStatus))}
          />

          {/* Un solo pannello per tutti i filtri: con uno ciascuno, su
              telefono servivano due schermate di scorrimento prima di vedere
              il primo ausilio. */}
          <div className="panel nol-filters">
            <div className="nol-filter-row" role="group" aria-label="Categoria">
              <span className="nol-label">Categoria</span>
              <div className="chips nol-chips">
                {categoryOptions.map(({ nome, quanti }) => (
                  <button
                    key={nome}
                    className={`chip ${category === nome ? "active" : ""} ${quanti === 0 ? "nol-chip-empty" : ""}`}
                    type="button"
                    aria-pressed={category === nome}
                    onClick={() => {
                      setCategory(nome);
                      setSubcategory("Tutte");
                      setVisibleCount(DEVICES_PAGE_SIZE);
                      // La larghezza ha senso solo dentro "Carrozzine": il
                      // campo sparisce per le altre, ma senza questo il
                      // filtro restava attivo e nascosto, escludendo in
                      // silenzio tutti gli altri ausili.
                      if (nome !== WIDTH_RELEVANT_CATEGORY) setWidth(null);
                    }}
                  >
                    {nome} <span className="nol-chip-count">{quanti}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Solo dopo aver scelto una categoria specifica: sotto "Tutte" i
                sottotipi di categorie diverse finivano mescolati. */}
            {category !== "Tutte" && subcategoryOptions.length > 0 ? (
              <div className="nol-filter-row" role="group" aria-label="Tipo">
                <span className="nol-label">Tipo</span>
                <div className="chips nol-chips">
                  {["Tutte", ...subcategoryOptions].map((s) => (
                    <button
                      key={s}
                      className={`chip ${subcategory === s ? "active" : ""}`}
                      type="button"
                      aria-pressed={subcategory === s}
                      onClick={() => setSubcategory(s)}
                    >
                      {s === "Tutte" ? "Tutti" : s}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {category === WIDTH_RELEVANT_CATEGORY ? (
              <div className="nol-filter-row" role="group" aria-label="Larghezza seduta">
                <span className="nol-label">Larghezza</span>
                <div className="nol-width">
                  <div className="width-row">
                    <div className="stepper">
                      <button aria-label="Diminuisci larghezza" type="button" onClick={() => setWidth(clamp((width ?? 41) - 1, WMIN, WMAX))}>
                        −
                      </button>
                      <input
                        className="val"
                        type="number"
                        inputMode="numeric"
                        min={WMIN}
                        max={WMAX}
                        placeholder="—"
                        value={width ?? ""}
                        onChange={handleWidthInput}
                        onBlur={handleWidthBlur}
                        aria-label="Larghezza seduta in centimetri"
                      />
                      <button aria-label="Aumenta larghezza" type="button" onClick={() => setWidth(clamp((width ?? 40) + 1, WMIN, WMAX))}>
                        +
                      </button>
                    </div>
                    <span className="hint" style={{ margin: 0 }}>cm</span>
                    <button className="clear-width" type="button" onClick={() => setWidth(null)} disabled={width == null}>
                      Tutte le larghezze
                    </button>
                  </div>
                  {targetWidth ? (
                    <div className="chips" style={{ marginTop: 10 }}>
                      <span className="hint" style={{ margin: "0 6px 0 0" }}>Tolleranza:</span>
                      {[0, 1, 2].map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`chip ${widthTolerance === t ? "active" : ""}`}
                          onClick={() => setWidthTolerance(t)}
                        >
                          {t === 0 ? "esatta" : `± ${t} cm`}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="ruler-wrap" aria-hidden="true">
                    {/* Pallini, marker ed etichette sono TUTTI figli diretti di questo
                        stesso div, posizionati con la stessa identica percentuale:
                        è l'unico modo per garantire che coincidano esattamente, senza
                        dipendere da bordi/padding che possono far divergere la "base"
                        della percentuale tra elementi fratelli in contenitori diversi. */}
                    <div className="ruler-line">
                      {/* Stessa lista mostrata sotto come risultati (categoria/
                          sottocategoria/stato già applicati): un pallino qui
                          corrisponde sempre a una card effettivamente visibile,
                          così il click per scorrere alla card la trova sempre. */}
                      {filtered
                        .filter((d) => d.larghezza)
                        .map((d) => {
                          const pct = clamp((((d.larghezza as number) - WMIN) / (WMAX - WMIN)) * 100, 0, 100);
                          return (
                            <div
                              key={d.codice}
                              className="ruler-dot"
                              style={{ left: `${pct}%`, background: STATUS_COLOR[d.stato] }}
                              title={`${d.codice} · ${d.larghezza}cm — clicca per vederlo nei risultati`}
                              onClick={() => scrollToDevice(d.codice)}
                            />
                          );
                        })}
                      {targetWidth ? (
                        <div
                          className="ruler-target"
                          data-label={`${targetWidth} cm`}
                          style={{ left: `${clamp(((targetWidth - WMIN) / (WMAX - WMIN)) * 100, 0, 100)}%` }}
                        />
                      ) : null}
                      {RULER_TICKS.map((v, i) => {
                        const pct = ((v - WMIN) / (WMAX - WMIN)) * 100;
                        const isFirst = i === 0;
                        const isLast = i === RULER_TICKS.length - 1;
                        return (
                          <span
                            key={v}
                            className="ruler-tick"
                            style={{
                              left: `${pct}%`,
                              transform: isFirst ? "none" : isLast ? "translateX(-100%)" : "translateX(-50%)",
                            }}
                          >
                            {v}
                            {isLast ? " cm" : ""}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="nol-filter-row" role="group" aria-label="Stato, anche più di uno">
              <span className="nol-label">Stato</span>
              <div className="chips nol-chips">
                {STATUS_OPTIONS.map((o) => (
                  <button
                    key={o.key}
                    className={`chip ${statuses.has(o.key) ? "active" : ""}`}
                    type="button"
                    aria-pressed={statuses.has(o.key)}
                    onClick={() => toggleStatus(o.key)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}

      <div className="results-head nol-results-head">
        <span className="count">
          <span role="status">
            <b>{filtered.length}</b> {filtered.length === 1 ? "ausilio" : "ausili"}
          </span>
          <button
            type="button"
            className={`refresh-hint ${refreshFailed ? "nol-stale" : ""}`}
            onClick={() => refreshDevices(true)}
            disabled={refreshing}
          >
            {refreshing
              ? "· aggiorno…"
              : refreshFailed
                ? "· dati non aggiornati, riprova"
                : lastRefresh
                  ? `· aggiornato alle ${lastRefresh.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`
                  : "· aggiorna"}
          </button>
        </span>
        <label className="sort-select">
          Ordina per
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">
          <b>
            {isSearching
              ? `Nessun risultato per “${query.trim()}”`
              : nascostiDalloStato > 0
                ? "Nessun ausilio in questo stato"
                : "Nessun ausilio con questi filtri"}
          </b>
          {isSearching
            ? "Controlla il codice o prova con una parola sola, ad esempio la marca o il cognome."
            : nascostiDalloStato > 0
              ? `${nascostiDalloStato === 1 ? "Ce n'è 1" : `Ce ne sono ${nascostiDalloStato}`} con le stesse caratteristiche in un altro stato (a noleggio, da pulire…).`
              : "Prova un'altra categoria o una larghezza diversa."}
          <div className="card-actions nol-empty-actions">
            {nascostiDalloStato > 0 ? (
              <button
                type="button"
                className="btn primary"
                onClick={() => setStatuses(new Set(ALL_STATUSES))}
              >
                Mostrali
              </button>
            ) : null}
            <button type="button" className="btn" onClick={resetFiltri}>
              {isSearching ? "Cancella la ricerca" : "Azzera i filtri"}
            </button>
          </div>
        </div>
      ) : (
        visibleDevices.map((d) => (
          <DeviceCard
            key={d.codice}
            device={d}
            exactWidth={Boolean(targetWidth && d.larghezza === targetWidth)}
            statusColor={STATUS_COLOR[d.stato]}
            onOpen={() => setViewingCodice(d.codice)}
            onDocument={() => openDocument(d)}
            onRent={() => openRent(d)}
            onReturn={() => handleReturn(d)}
            onSanitize={() => handleSanitize(d)}
            busy={busy}
          />
        ))
      )}

      {filtered.length > visibleCount ? (
        <div className="nol-more">
          <button
            className="btn"
            type="button"
            onClick={() => setVisibleCount((count) => count + DEVICES_PAGE_SIZE)}
          >
            Mostra altri ausili
          </button>
          <p className="hint">
            Visualizzati {visibleDevices.length} di {filtered.length}
          </p>
        </div>
      ) : null}

      {viewingDevice ? (
        <DevicePublicViewModal
          key={viewingDevice.codice}
          device={viewingDevice}
          onClose={() => setViewingCodice(null)}
          onUpdated={(updated, message) => {
            applyDevices(updated);
            showToast(message);
          }}
          onRent={() => openRent(viewingDevice)}
          onReturn={() => handleReturn(viewingDevice)}
          onSanitize={() => handleSanitize(viewingDevice)}
          onDocument={() => openDocument(viewingDevice)}
          busy={busy}
        />
      ) : null}
      {rentingDevice ? (
        <QuickRentModal
          device={rentingDevice}
          tariffe={tariffe}
          clienti={clienti}
          clienteIniziale={perCliente || undefined}
          onClose={() => setRentingDevice(null)}
          onFailed={() => void refreshDevices()}
          onRented={(updated) => {
            applyDevices(updated);
            setPerCliente("");
            setRentingDevice(null);
            const noleggiato = updated.find((d) => d.codice === rentingDevice.codice) ?? rentingDevice;
            setDocPrompt({
              device: noleggiato,
              tipo: "consegna",
              conferma: `Noleggio${noleggiato.contratto ? ` n. ${noleggiato.contratto}` : ""} registrato.`,
            });
          }}
        />
      ) : null}
      {docPrompt ? (
        <DocumentPanel
          device={docPrompt.device}
          forcedTipo={docPrompt.tipo}
          conferma={docPrompt.conferma}
          onClose={() => setDocPrompt(null)}
        />
      ) : null}
      <Toast message={toast} />
    </div>
  );
}
