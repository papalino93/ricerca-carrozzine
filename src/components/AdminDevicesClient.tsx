"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { todayIso } from "@/lib/dates";
import {
  ARCHIVE_LABEL,
  fotoSicura,
  ricongiungiFoto,
  STATUS_COLOR,
  STATUS_LABEL,
  STATUS_OPTIONS,
  type Device,
  type DeviceLeggero,
  type DeviceStatus,
} from "@/lib/device-types";
import { AVVISI, giorniA, giorniDa, haAvviso, IN_SCADENZA_GG, testoAvviso, type Avviso } from "@/lib/device-alerts";
import {
  filtraDispositivi,
  FILTRI_VUOTI,
  ORDINI,
  prossimoCodice,
  scriviFiltri,
  type Filtri,
  type Ordine,
} from "@/lib/device-filters";
import type { DocumentoTipo } from "@/lib/pdf/VerbaleDocument";
import type { Tariffa } from "@/lib/tariffe-types";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { DeviceDetailModal } from "./DeviceDetailModal";
import { DocumentPanel } from "./DocumentPanel";
import { StatTiles } from "./StatTiles";
import { DeviceYearlyStats } from "./DeviceYearlyStats";
import { Toast } from "./Toast";
import { IconNoleggio, IconRestituzione, IconSanificato, IconVerificato } from "./ReceptionIcons";
import { useConfirm } from "./ConfirmDialog";

const TUTTI = "__all__";

const COLORE_AVVISO: Record<Avviso, string> = {
  scaduti: STATUS_COLOR.guasto,
  "in-scadenza": STATUS_COLOR.da_pulire,
  lunghi: STATUS_COLOR.da_pulire,
  sanificazione: STATUS_COLOR.da_pulire,
  incompleti: STATUS_COLOR.da_verificare,
};

function fmtDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function giorni(n: number): string {
  return n === 1 ? "1 giorno" : `${n} giorni`;
}

/** Quando rientra, detto come lo direbbe chi sta al banco. */
function Rientro({ device, oggi }: { device: Device; oggi: string }) {
  const g = giorniA(device.alPrevisto, oggi);
  if (g == null || !device.alPrevisto) {
    const da = giorniDa(device.dal, oggi);
    return <span className="mag-rientro">{da != null && da > 0 ? `fuori da ${giorni(da)}` : "senza data di rientro"}</span>;
  }
  if (g < 0) return <span className="mag-rientro scaduto">scaduto da {giorni(-g)}</span>;
  if (g === 0) return <span className="mag-rientro vicino">rientro oggi</span>;
  if (g <= IN_SCADENZA_GG) return <span className="mag-rientro vicino">rientro tra {giorni(g)}</span>;
  return <span className="mag-rientro">rientro {fmtDate(device.alPrevisto)}</span>;
}

type AzioneRapida = "restituzione" | "sanificazione" | "verifica";

const AZIONI: Record<
  AzioneRapida,
  { conferma: { title: (c: string) => string; description: string; confirmLabel: string } | null; fatto: string }
> = {
  restituzione: {
    conferma: {
      title: (c) => `Segnare ${c} come restituito?`,
      description: "L'ausilio passerà in “Da pulire”. Cliente e date restano nello storico.",
      confirmLabel: "Segna restituito",
    },
    fatto: "segnato come restituito",
  },
  sanificazione: { conferma: null, fatto: "sanificato: ora è disponibile" },
  verifica: {
    conferma: {
      title: (c) => `Confermi di aver controllato ${c}?`,
      description: "L'ausilio verrà segnato come disponibile.",
      confirmLabel: "Segna disponibile",
    },
    fatto: "verificato: ora è disponibile",
  },
};

/** Il prossimo passo dell'ausilio secondo il suo stato, a un solo tocco. */
function PulsanteAzione({
  device: d,
  inCorso,
  onNoleggia,
  onAzione,
}: {
  device: Device;
  /** Codice dell'ausilio con un'operazione in corso, se ce n'è una. */
  inCorso: string | null;
  onNoleggia: () => void;
  onAzione: (tipo: AzioneRapida) => void;
}) {
  if (d.archiviato || d.stato === "guasto") return null;
  const passo = {
    disponibile: { testo: "Noleggia", aria: "Noleggia", icona: <IconNoleggio />, esegui: onNoleggia },
    noleggiato: {
      testo: "Restituito",
      aria: "Segna restituito",
      icona: <IconRestituzione />,
      esegui: () => onAzione("restituzione"),
    },
    da_pulire: {
      testo: "Sanificato",
      aria: "Segna sanificato",
      icona: <IconSanificato />,
      esegui: () => onAzione("sanificazione"),
    },
    da_verificare: {
      testo: "Verificato",
      aria: "Segna verificato",
      icona: <IconVerificato />,
      esegui: () => onAzione("verifica"),
    },
  }[d.stato];
  return (
    <button
      className={`btn mag-azione ${d.stato}`}
      type="button"
      aria-label={`${passo.aria} ${d.codice}`}
      disabled={inCorso != null}
      onClick={(e) => {
        e.stopPropagation();
        passo.esegui();
      }}
    >
      <span className="mag-azione-icona" aria-hidden="true">
        {passo.icona}
      </span>
      {inCorso === d.codice ? "Un attimo…" : passo.testo}
    </button>
  );
}

interface SchedaAperta {
  device: Device;
  isNew: boolean;
  autoRent?: boolean;
  /** Codice di partenza quando si duplica: serve a seguirne la numerazione. */
  duplicatoDa?: string;
}

interface AdminDevicesClientProps {
  initialDevices: Device[];
  initialFiltri: Filtri;
  /** Scheda da aprire subito (link /admin?codice=…). */
  initialCodice: string | null;
  categories: string[];
  tariffe: Tariffa[];
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti
   * quando si noleggia un ausilio, come già in Commesse. */
  clienti: { nome: string; telefono: string | null }[];
}

const NUOVA_SCHEDA: Device = {
  codice: "",
  categoria: "",
  marca: "",
  modello: "",
  larghezza: null,
  stato: "disponibile",
  cliente: null,
  telefono: null,
  contratto: null,
  dal: null,
  alPrevisto: null,
  sanificazione: null,
  nota: null,
  foto: null,
  sottocategoria: null,
  prezzoAcquisto: null,
  prezzoVendita: null,
  archiviato: null,
  tariffaApplicata: null,
  tariffaUnita: null,
  dataPrimoNoleggio: null,
  costoConsegna: null,
  notaTariffa: null,
  dataInserimento: null,
  dataArchiviazione: null,
  notaNoleggio: null,
};

export function AdminDevicesClient({
  initialDevices,
  initialFiltri,
  initialCodice,
  categories,
  tariffe,
  clienti,
}: AdminDevicesClientProps) {
  const confirmAction = useConfirm();
  const [devices, setDevices] = useState(initialDevices);
  const [filtri, setFiltri] = useState(initialFiltri);
  const [detail, setDetail] = useState<SchedaAperta | null>(() => {
    const d = initialCodice ? initialDevices.find((x) => x.codice === initialCodice) : undefined;
    return d ? { device: d, isNew: false } : null;
  });
  const [detailKey, setDetailKey] = useState(0);
  const [mostraStats, setMostraStats] = useState(false);
  const [inCorso, setInCorso] = useState<string | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [docPrompt, setDocPrompt] = useState<{ device: Device; tipo: DocumentoTipo } | null>(null);
  const [aggiornamento, setAggiornamento] = useState<{ ora: Date | null; stato: "fermo" | "in-corso" | "fallito" }>({
    ora: null,
    stato: "fermo",
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elencoRef = useRef<HTMLElement>(null);
  const devicesRef = useRef(initialDevices);
  // Quante modifiche sono state applicate: un aggiornamento automatico
  // partito PRIMA di una modifica e arrivato dopo porterebbe a schermo il
  // magazzino di prima, facendo ricomparire "Noleggia" su un ausilio appena
  // noleggiato.
  const versioneRef = useRef(0);
  const oggi = todayIso();

  // Le foto sono dentro la pagina come testo: inserirle anche nell'HTML
  // iniziale raddoppierebbe quello che il telefono deve scaricare per aprirla.
  const idratato = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false
  );

  // Filtri nell'indirizzo, con un attimo di respiro: Safari blocca chi lo
  // riscrive a ogni lettera digitata.
  useEffect(() => {
    const t = setTimeout(() => {
      const url = `${window.location.pathname}${scriviFiltri(filtri)}`;
      if (url !== window.location.pathname + window.location.search) window.history.replaceState(null, "", url);
    }, 400);
    return () => clearTimeout(t);
  }, [filtri]);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  }

  function mostra(arrivati: DeviceLeggero[]) {
    const esito = ricongiungiFoto(devicesRef.current, arrivati);
    devicesRef.current = esito.devices;
    setDevices(esito.devices);
    return esito.mancanti;
  }

  /** Elenco appena restituito dal server dopo una modifica. */
  function applicaModifica(arrivati: DeviceLeggero[]) {
    versioneRef.current += 1;
    if (mostra(arrivati)) void refreshDevices(true);
  }

  async function refreshDevices(conFoto = false) {
    const versione = versioneRef.current;
    setAggiornamento((a) => ({ ...a, stato: "in-corso" }));
    try {
      const res = await fetch(`/api/dispositivi?vista=admin${conFoto ? "" : "&foto=no"}`);
      const body = await readJson(res);
      if (!res.ok || !Array.isArray(body.devices)) throw new Error(body.error);
      if (versione === versioneRef.current) {
        // Una foto cambiata da un'altra postazione: solo allora si riscaricano.
        if (mostra(body.devices) && !conFoto) return void refreshDevices(true);
      }
      setAggiornamento({ ora: new Date(), stato: "fermo" });
    } catch {
      // Discreto: un aggiornamento automatico che fallisce non deve
      // interrompere chi sta lavorando con i dati già a schermo.
      setAggiornamento((a) => ({ ...a, stato: "fallito" }));
    }
  }

  useAutoRefresh(refreshDevices);

  const attivi = useMemo(() => devices.filter((d) => !d.archiviato), [devices]);
  const archiviati = devices.length - attivi.length;

  const marche = useMemo(() => [...new Set(devices.map((d) => d.marca).filter(Boolean))].sort(), [devices]);
  const sottocategorie = useMemo(
    () => [...new Set(devices.map((d) => d.sottocategoria).filter((s): s is string => Boolean(s)))].sort(),
    [devices]
  );
  // Anche le categorie rimaste solo sulle schede (tolte poi da Impostazioni):
  // altrimenti quegli ausili non si potrebbero filtrare.
  const categorieFiltro = useMemo(() => {
    const conteggi = new Map<string, number>(categories.map((c) => [c, 0]));
    for (const d of attivi) if (d.categoria) conteggi.set(d.categoria, (conteggi.get(d.categoria) ?? 0) + 1);
    return [...conteggi];
  }, [categories, attivi]);

  const perStato = useMemo(() => {
    const counts: Record<DeviceStatus, number> = {
      disponibile: 0,
      noleggiato: 0,
      da_pulire: 0,
      guasto: 0,
      da_verificare: 0,
    };
    for (const d of attivi) counts[d.stato] += 1;
    return counts;
  }, [attivi]);

  const avvisi = useMemo(
    () =>
      AVVISI.map((key) => ({ key, n: attivi.filter((d) => haAvviso(d, key, oggi)).length })).filter((a) => a.n > 0),
    [attivi, oggi]
  );

  const visibili = useMemo(() => filtraDispositivi(devices, filtri, oggi), [devices, filtri, oggi]);
  const archiviatiTrovati = useMemo(
    () =>
      visibili.length === 0 && filtri.q.trim() && !filtri.archiviati
        ? filtraDispositivi(devices, { ...FILTRI_VUOTI, q: filtri.q, archiviati: true }, oggi).filter((d) => d.archiviato)
            .length
        : 0,
    [devices, filtri, oggi, visibili.length]
  );

  const filtrato = Boolean(filtri.q.trim() || filtri.stati.length || filtri.categoria || filtri.avviso);

  function cambia(patch: Partial<Filtri>) {
    setFiltri((f) => ({ ...f, ...patch }));
  }

  function azzera() {
    setFiltri((f) => ({ ...FILTRI_VUOTI, ordine: f.ordine, inverso: f.inverso }));
  }

  /** Dopo un filtro scelto in alto, porta in vista l'elenco se è rimasto
   * sotto: altrimenti sul telefono sembrava che il tocco non facesse nulla. */
  function vaiAllElenco() {
    const el = elencoRef.current;
    if (!el || el.getBoundingClientRect().top < window.innerHeight * 0.55) return;
    const fermo = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: fermo ? "auto" : "smooth", block: "start" });
  }

  function scegliTessera(key: string) {
    const solo = filtri.stati.length === 1 && filtri.stati[0] === key;
    cambia({ stati: key === TUTTI || solo ? [] : [key as DeviceStatus], avviso: null });
    vaiAllElenco();
  }

  function scegliAvviso(key: Avviso) {
    if (filtri.avviso === key) return cambia({ avviso: null });
    // Gli altri filtri si tolgono: l'elenco deve mostrare tutti e soli gli
    // ausili contati nell'avviso.
    setFiltri((f) => ({
      ...FILTRI_VUOTI,
      avviso: key,
      ordine: key === "scaduti" || key === "in-scadenza" || key === "lunghi" ? "rientro" : f.ordine,
    }));
    vaiAllElenco();
  }

  function scambiaStato(key: DeviceStatus) {
    const stati = filtri.stati.includes(key) ? filtri.stati.filter((s) => s !== key) : [...filtri.stati, key];
    cambia({ stati, avviso: null });
  }

  function ordinaPer(ordine: Ordine) {
    setFiltri((f) => ({ ...f, ordine, inverso: f.ordine === ordine ? !f.inverso : false }));
  }

  function apri(scheda: SchedaAperta) {
    setDetail(scheda);
    setDetailKey((k) => k + 1);
  }

  function duplica(d: Device) {
    apri({
      device: {
        ...NUOVA_SCHEDA,
        categoria: d.categoria,
        sottocategoria: d.sottocategoria,
        marca: d.marca,
        modello: d.modello,
        larghezza: d.larghezza,
        prezzoAcquisto: d.prezzoAcquisto,
        prezzoVendita: d.prezzoVendita,
      },
      isNew: true,
      duplicatoDa: d.codice,
    });
  }

  async function azioneRapida(d: Device, tipo: AzioneRapida) {
    if (inCorso) return;
    const { conferma, fatto } = AZIONI[tipo];
    if (conferma && !(await confirmAction({ ...conferma, title: conferma.title(d.codice) }))) return;
    setInCorso(d.codice);
    setErrore(null);
    try {
      const res = await fetch(`/api/dispositivi/${encodeURIComponent(d.codice)}/eventi?foto=no`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo }),
      });
      const body = await readJson(res);
      if (!res.ok) {
        // Lo stato può essere cambiato altrove o proprio adesso: si mostra quello vero.
        if (res.status === 409 || res.status >= 500) void refreshDevices();
        throw new Error(body.error || "Operazione non riuscita");
      }
      applicaModifica(body.devices);
      showToast(`${d.codice} ${fatto}`);
      // Il ritorno svuota cliente/telefono/contratto sul dispositivo: usiamo
      // "d" (lo stato di prima) per il verbale di restituzione, non la
      // versione aggiornata appena arrivata dall'API.
      if (tipo === "restituzione") setDocPrompt({ device: d, tipo });
    } catch (err) {
      // Un riquadro che resta, non un toast: un errore sparito dopo due
      // secondi passa per un'operazione riuscita.
      setErrore(`${d.codice}: ${networkErrorMessage(err)}`);
    } finally {
      setInCorso(null);
    }
  }

  const intestazione = (ordine: Ordine, label: string) => (
    <th aria-sort={filtri.ordine === ordine ? (filtri.inverso ? "descending" : "ascending") : undefined}>
      <button type="button" className="mag-ordina" onClick={() => ordinaPer(ordine)}>
        {label}
        <span aria-hidden="true">{filtri.ordine === ordine ? (filtri.inverso ? "↓" : "↑") : "↕"}</span>
      </button>
    </th>
  );

  const schedaViva = detail && !detail.isNew ? devices.find((d) => d.codice === detail.device.codice) : undefined;

  return (
    <div className="wrap wide mag">
      <header className="page-header with-action">
        <div className="page-header-text">
          <h1>Magazzino</h1>
          <p className="sub">
            {attivi.length === 1 ? "1 ausilio" : `${attivi.length} ausili`}
            {archiviati > 0 ? ` · ${archiviati} ${archiviati === 1 ? "archiviato" : "archiviati"}` : ""}
            <button
              type="button"
              className={`refresh-hint ${aggiornamento.stato === "fallito" ? "mag-fallito" : ""}`}
              onClick={() => refreshDevices()}
              disabled={aggiornamento.stato === "in-corso"}
            >
              {aggiornamento.stato === "in-corso"
                ? "· aggiornamento…"
                : aggiornamento.stato === "fallito"
                  ? "· aggiornamento non riuscito, riprova"
                  : aggiornamento.ora
                    ? `· aggiornato alle ${aggiornamento.ora.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`
                    : "· aggiorna"}
            </button>
          </p>
        </div>
        <div className="mag-testata-azioni">
          <button className="btn" type="button" aria-expanded={mostraStats} onClick={() => setMostraStats((v) => !v)}>
            Statistiche
          </button>
          <button className="btn primary" type="button" onClick={() => apri({ device: NUOVA_SCHEDA, isNew: true })}>
            + Aggiungi ausilio
          </button>
        </div>
      </header>

      {mostraStats ? <DeviceYearlyStats devices={devices} /> : null}

      <StatTiles
        tiles={[
          {
            key: TUTTI,
            label: "Totale",
            value: attivi.length,
            color: "var(--accent)",
            active: filtri.stati.length === 0 && filtri.avviso === null,
          },
          ...STATUS_OPTIONS.map((o) => ({
            key: o.key,
            label: o.label,
            value: perStato[o.key],
            color: STATUS_COLOR[o.key],
            active: filtri.stati.includes(o.key),
          })),
        ]}
        onSelect={scegliTessera}
      />

      {avvisi.length > 0 ? (
        <section className="mag-avvisi" aria-label="Da controllare">
          <span className="mag-avvisi-titolo">Da controllare</span>
          {avvisi.map((a) => (
            <button
              key={a.key}
              type="button"
              className="mag-avviso"
              aria-pressed={filtri.avviso === a.key}
              style={{ "--mag-colore": COLORE_AVVISO[a.key] } as React.CSSProperties}
              onClick={() => scegliAvviso(a.key)}
            >
              <b>{a.n}</b> {testoAvviso(a.key, a.n)}
            </button>
          ))}
        </section>
      ) : null}

      {errore ? (
        <div className="banner error mag-errore" role="alert">
          <span>{errore}</span>
          <button type="button" className="btn" onClick={() => setErrore(null)}>
            Ho capito
          </button>
        </div>
      ) : null}

      <section className="panel mag-elenco" ref={elencoRef} aria-label="Elenco degli ausili">
        <div className="mag-strumenti">
          <input
            className="searchbox mag-cerca"
            type="search"
            aria-label="Cerca nel magazzino"
            placeholder="Cerca codice, modello, cliente, telefono…"
            value={filtri.q}
            onChange={(e) => cambia({ q: e.target.value })}
          />
          <label className="mag-select">
            <span>Categoria</span>
            <select value={filtri.categoria ?? ""} onChange={(e) => cambia({ categoria: e.target.value || null })}>
              <option value="">Tutte</option>
              {categorieFiltro.map(([c, n]) => (
                <option key={c} value={c}>
                  {c} ({n})
                </option>
              ))}
            </select>
          </label>
          <label className="mag-select">
            <span>Ordina per</span>
            <select value={filtri.ordine} onChange={(e) => cambia({ ordine: e.target.value as Ordine, inverso: false })}>
              {ORDINI.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="chips mag-stati" role="group" aria-label="Filtra per stato">
          {STATUS_OPTIONS.map((o) => (
            <button
              key={o.key}
              className={`chip ${filtri.stati.includes(o.key) ? "active" : ""}`}
              type="button"
              aria-pressed={filtri.stati.includes(o.key)}
              onClick={() => scambiaStato(o.key)}
            >
              {o.label}
            </button>
          ))}
          {archiviati > 0 ? (
            <button
              className={`chip ${filtri.archiviati ? "active" : ""}`}
              type="button"
              aria-pressed={filtri.archiviati}
              onClick={() => cambia({ archiviati: !filtri.archiviati })}
            >
              Anche archiviati ({archiviati})
            </button>
          ) : null}
        </div>

        <p className="mag-conteggio" role="status">
          <span>
            <b>{visibili.length}</b> {visibili.length === 1 ? "ausilio" : "ausili"}
            {filtri.avviso ? ` · ${testoAvviso(filtri.avviso, visibili.length)}` : ""}
          </span>
          {filtrato ? (
            <button type="button" className="mag-azzera" onClick={azzera}>
              Azzera filtri
            </button>
          ) : null}
        </p>

        {visibili.length > 0 ? (
          <table className="mag-tabella">
            <thead>
              <tr>
                <th>
                  <span className="mag-nascosto">Foto</span>
                </th>
                {intestazione("codice", "Codice")}
                {intestazione("modello", "Ausilio")}
                {intestazione("stato", "Stato")}
                {intestazione("cliente", "Cliente o nota")}
                <th>
                  <span className="mag-nascosto">Azione</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibili.map((d) => {
                const foto = fotoSicura(d.foto);
                const nome = [d.marca, d.modello].filter(Boolean).join(" ");
                const noleggiato = d.stato === "noleggiato" && !d.archiviato;
                return (
                  <tr key={d.codice} className={d.archiviato ? "archiviato" : undefined} onClick={() => apri({ device: d, isNew: false })}>
                    <td className="mag-c-foto">
                      {foto && idratato ? (
                        // Le foto sono data URI già compresse nel foglio: il loader remoto di
                        // next/image non può ottimizzarle ulteriormente.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={foto} alt="" loading="lazy" decoding="async" />
                      ) : null}
                    </td>
                    <td className="mag-c-codice">
                      <button
                        type="button"
                        aria-label={`Apri la scheda ${d.codice}${nome ? `, ${nome}` : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          apri({ device: d, isNew: false });
                        }}
                      >
                        {d.codice}
                      </button>
                    </td>
                    <td className="mag-c-ausilio">
                      <b>{nome || "Marca e modello da completare"}</b>
                      <span>
                        {[d.categoria, d.sottocategoria, d.larghezza != null ? `seduta ${String(d.larghezza).replace(".", ",")} cm` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    <td className="mag-c-stato">
                      {d.archiviato ? (
                        <span className="pill archiviato">{ARCHIVE_LABEL[d.archiviato]}</span>
                      ) : (
                        <span className={`pill ${d.stato}`}>{STATUS_LABEL[d.stato]}</span>
                      )}
                    </td>
                    <td className="mag-c-info">
                      {noleggiato ? (
                        <>
                          <b>{d.cliente ?? "Cliente non indicato"}</b>
                          <span>
                            {d.dal ? `dal ${fmtDate(d.dal)} · ` : ""}
                            <Rientro device={d} oggi={oggi} />
                          </span>
                        </>
                      ) : d.archiviato ? (
                        <span>{d.dataArchiviazione ? `dal ${fmtDate(d.dataArchiviazione)}` : ""}</span>
                      ) : d.nota ? (
                        <span className="mag-nota" title={d.nota}>
                          {d.nota}
                        </span>
                      ) : null}
                    </td>
                    <td className="mag-c-azione">
                      <PulsanteAzione
                        device={d}
                        inCorso={inCorso}
                        onNoleggia={() => apri({ device: d, isNew: false, autoRent: true })}
                        onAzione={(tipo) => azioneRapida(d, tipo)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="empty">
            {attivi.length === 0 && !filtrato ? (
              <>
                <b>Il magazzino è vuoto</b>
                Aggiungi il primo ausilio per iniziare a noleggiarlo.
              </>
            ) : (
              <>
                <b>Nessun ausilio trovato</b>
                {archiviatiTrovati > 0
                  ? `${archiviatiTrovati === 1 ? "Ce n'è uno archiviato" : `Ce ne sono ${archiviatiTrovati} archiviati`} che corrisponde alla ricerca.`
                  : filtrato
                    ? "Prova a togliere qualche filtro o a scrivere solo una parte del codice o del nome."
                    : "Tutti gli ausili sono archiviati."}
                <span className="mag-vuoto-azioni">
                  {archiviatiTrovati > 0 ? (
                    <button
                      className="btn primary"
                      type="button"
                      onClick={() => setFiltri((f) => ({ ...FILTRI_VUOTI, q: f.q, archiviati: true }))}
                    >
                      Mostra archiviati
                    </button>
                  ) : null}
                  {filtrato ? (
                    <button className="btn" type="button" onClick={azzera}>
                      Azzera filtri
                    </button>
                  ) : null}
                </span>
              </>
            )}
          </div>
        )}
      </section>

      {detail ? (
        <DeviceDetailModal
          key={detailKey}
          device={schedaViva ?? detail.device}
          isNew={detail.isNew}
          autoRent={detail.autoRent}
          categories={categories}
          sottocategorie={sottocategorie}
          marche={marche}
          tariffe={tariffe}
          clienti={clienti}
          suggerisciCodice={(categoria) => prossimoCodice(devices, categoria, detail.duplicatoDa)}
          onClose={() => setDetail(null)}
          onUpdated={applicaModifica}
          onConflict={() => void refreshDevices()}
          onCreated={(updated, creato, avviso) => {
            applicaModifica(updated);
            setDetail(null);
            showToast(`${creato.codice} aggiunto al magazzino`);
            if (avviso) setErrore(`${creato.codice} è stato aggiunto, ma la foto no: ${avviso}`);
          }}
          onCreatedAndDuplicate={(updated, creato, avviso) => {
            applicaModifica(updated);
            showToast(`${creato.codice} aggiunto: compila il prossimo`);
            if (avviso) setErrore(`${creato.codice} è stato aggiunto, ma la foto no: ${avviso}`);
            duplica(creato);
          }}
          onDeleted={(updated, codice) => {
            applicaModifica(updated);
            setDetail(null);
            showToast(`${codice} eliminato`);
          }}
          onDuplicate={duplica}
        />
      ) : null}
      {docPrompt ? (
        <DocumentPanel device={docPrompt.device} forcedTipo={docPrompt.tipo} onClose={() => setDocPrompt(null)} />
      ) : null}
      <Toast message={toast} />
    </div>
  );
}
