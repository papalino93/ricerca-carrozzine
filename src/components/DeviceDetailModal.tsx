"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { addDaysIso, todayIso } from "@/lib/dates";
import {
  ARCHIVE_LABEL,
  fotoSicura,
  STATUS_LABEL,
  STATUS_OPTIONS,
  type Device,
  type DeviceLeggero,
} from "@/lib/device-types";
import { giorniA, giorniDa } from "@/lib/device-alerts";
import { preparaFoto } from "@/lib/client-photo";
import type { DocumentoTipo } from "@/lib/pdf/VerbaleDocument";
import type { DevicePhotoMeta } from "@/lib/photos";
import {
  calcolaTotale,
  findTariffa,
  fmtEuro,
  sottocategoriaSenzaTariffaSpecifica,
  type Tariffa,
  type TariffaUnita,
} from "@/lib/tariffe-types";
import { parseNumero } from "@/lib/importo";
import { DocumentPanel } from "./DocumentPanel";
import { Toast } from "./Toast";
import { useConfirm, type ConfirmOptions } from "./ConfirmDialog";
import { useModalA11y } from "./useModalA11y";
import { AutocompleteInput } from "./AutocompleteInput";
import { CampiIndirizzo, useIndirizzoCliente } from "./CampiIndirizzo";

// Deve combaciare con MAX_PHOTOS_PER_DEVICE in src/lib/photos.ts (server-only,
// non importabile qui): solo per mostrare il conteggio, il limite reale è
// comunque imposto dal server.
const MAX_GALLERY_PHOTOS = 8;

interface HistoryEvent {
  data: string;
  codice: string;
  evento: "noleggio" | "restituzione" | "sanificazione" | "verifica";
  cliente: string | null;
  telefono: string | null;
  contratto: string | null;
  nota: string | null;
}

const EVENTO: Record<HistoryEvent["evento"], { label: string; pill: string }> = {
  noleggio: { label: "Noleggio", pill: "noleggiato" },
  restituzione: { label: "Restituzione", pill: "da_pulire" },
  sanificazione: { label: "Sanificazione", pill: "disponibile" },
  verifica: { label: "Verifica", pill: "disponibile" },
};

function fmtDate(iso: string): string {
  const [y, m, d] = (iso.includes("T") ? iso.slice(0, 10) : iso).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/** "199,00", non "199 €": il simbolo lo mostra il prefisso fisso accanto al campo. */
function fmtEuroInput(n: number | null): string {
  if (n == null) return "";
  return n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Vero se nel campo c'è qualcosa che non è un importo o una misura. */
function numeroSbagliato(testo: string): boolean {
  if (!testo.trim()) return false;
  const n = parseNumero(testo);
  return n == null || n < 0;
}

/**
 * I campi modificabili della scheda, tutti come testo: così un numero scritto
 * male resta visibile e segnalato, invece di trasformarsi in silenzio in un
 * campo vuoto.
 */
interface Bozza {
  codice: string;
  categoria: string;
  sottocategoria: string;
  marca: string;
  modello: string;
  stato: string;
  larghezza: string;
  sanificazione: string;
  dataPrimoNoleggio: string;
  prezzoAcquisto: string;
  prezzoVendita: string;
  nota: string;
}

const CAMPI_NUMERICI = ["larghezza", "prezzoAcquisto", "prezzoVendita"] as const;

function bozzaDa(d: Device): Bozza {
  return {
    codice: d.codice,
    categoria: d.categoria,
    sottocategoria: d.sottocategoria ?? "",
    marca: d.marca,
    modello: d.modello,
    stato: d.stato,
    larghezza: d.larghezza != null ? String(d.larghezza).replace(".", ",") : "",
    sanificazione: d.sanificazione ?? "",
    dataPrimoNoleggio: d.dataPrimoNoleggio ?? "",
    prezzoAcquisto: fmtEuroInput(d.prezzoAcquisto),
    prezzoVendita: fmtEuroInput(d.prezzoVendita),
    nota: d.nota ?? "",
  };
}

/** Porta nella bozza i dati nuovi, ma solo dove l'operatore non ha scritto
 * altro (cioè dove la bozza era ancora uguale al dato di prima). */
function riallinea(bozza: Bozza, prima: Bozza, dopo: Bozza): Bozza {
  const out = { ...bozza };
  for (const k of Object.keys(out) as (keyof Bozza)[]) if (bozza[k] === prima[k]) out[k] = dopo[k];
  return out;
}

function campiCambiati(bozza: Bozza, salvata: Bozza): (keyof Bozza)[] {
  return (Object.keys(bozza) as (keyof Bozza)[]).filter((k) => {
    if (bozza[k] === salvata[k]) return false;
    // "137" e "137,00" sono lo stesso importo.
    if (!(CAMPI_NUMERICI as readonly string[]).includes(k) || numeroSbagliato(bozza[k])) return true;
    return parseNumero(bozza[k]) !== parseNumero(salvata[k]);
  });
}

function valoriDa(bozza: Bozza, campi: (keyof Bozza)[]): Record<string, unknown> {
  return Object.fromEntries(
    campi.map((k) => [k, (CAMPI_NUMERICI as readonly string[]).includes(k) ? parseNumero(bozza[k]) : bozza[k]])
  );
}

type ModalTab = "dati" | "foto" | "storico";

const MODAL_TABS: { key: ModalTab; label: string }[] = [
  { key: "dati", label: "Dati" },
  { key: "foto", label: "Foto" },
  { key: "storico", label: "Storico" },
];

/** Foto a tutto schermo. */
function FotoGrande({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const ref = useModalA11y(onClose);
  return (
    <div className="modal-overlay mag-foto-grande" role="presentation" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={alt}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} />
        <button type="button" className="btn" onClick={onClose}>
          Chiudi
        </button>
      </div>
    </div>
  );
}

interface DeviceDetailModalProps {
  /** Scheda com'è salvata adesso: si aggiorna da sola quando l'elenco cambia,
   * anche per mano di un'altra postazione. */
  device: Device;
  isNew: boolean;
  autoRent?: boolean;
  categories: string[];
  sottocategorie: string[];
  marche: string[];
  tariffe: Tariffa[];
  /** Anagrafica clienti, solo nome e telefono: suggerisce i nomi già noti nel
   * campo Cliente e precompila il telefono se corrisponde esattamente. */
  clienti: { nome: string; telefono: string | null }[];
  suggerisciCodice: (categoria: string) => string | null;
  onClose: () => void;
  onUpdated: (devices: DeviceLeggero[]) => void;
  /** Il server ha rifiutato perché i dati erano già cambiati. */
  onConflict: () => void;
  onCreated: (devices: DeviceLeggero[], creato: Device, avvisoFoto: string | null) => void;
  onCreatedAndDuplicate: (devices: DeviceLeggero[], creato: Device, avvisoFoto: string | null) => void;
  onDeleted: (devices: DeviceLeggero[], codice: string) => void;
  onDuplicate: (seed: Device) => void;
}

// Vista unica per un dispositivo: informazioni, modifica, cambio stato,
// noleggio, storico e azioni (documento/duplica/elimina) in un solo posto,
// aperta con un click sulla riga dell'elenco in AdminDevicesClient.
//
// Su schermi larghi (!isNew) la scheda si divide in una colonna di riepilogo
// (foto, stato, azioni) e un'area principale con i tab; su schermi stretti il
// riepilogo diventa una fascia in cima (vedi .mag-scheda in magazzino.css).
export function DeviceDetailModal({
  device,
  isNew,
  autoRent,
  categories,
  sottocategorie,
  marche,
  tariffe,
  clienti,
  suggerisciCodice,
  onClose,
  onUpdated,
  onConflict,
  onCreated,
  onCreatedAndDuplicate,
  onDeleted,
  onDuplicate,
}: DeviceDetailModalProps) {
  const uid = useId();
  const id = (campo: string) => `${uid}-${campo}`;
  const confirmAction = useConfirm();
  const [salvato, setSalvato] = useState(device);
  const [bozza, setBozza] = useState(() => bozzaDa(device));
  const [alPrevisto, setAlPrevisto] = useState(device.alPrevisto ?? "");
  // La scheda salvata è cambiata (salvataggio, noleggio, aggiornamento
  // automatico): si riallinea durante il render, come consiglia React per lo
  // stato che dipende da una prop, senza perdere ciò che si stava scrivendo.
  if (device !== salvato) {
    setSalvato(device);
    setBozza((b) => riallinea(b, bozzaDa(salvato), bozzaDa(device)));
    if (alPrevisto === (salvato.alPrevisto ?? "")) setAlPrevisto(device.alPrevisto ?? "");
  }

  const [occupato, setOccupato] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ModalTab>("dati");
  const [renting, setRenting] = useState(Boolean(autoRent));
  const [documento, setDocumento] = useState<{ device: Device; tipo?: DocumentoTipo } | null>(null);
  const [ingrandita, setIngrandita] = useState<{ src: string; alt: string } | null>(null);
  const [events, setEvents] = useState<HistoryEvent[] | "errore" | null>(null);
  const [gallery, setGallery] = useState<DevicePhotoMeta[] | "errore" | null>(null);
  const [galleryTipo, setGalleryTipo] = useState("");
  const [nuovaFoto, setNuovaFoto] = useState<{ file: File; url: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Doppia conferma per "Elimina": un solo click è troppo facile da premere
  // per sbaglio su un'azione irreversibile. Il secondo passo è digitare il
  // codice esatto, non un semplice "OK" su cui si clicca per abitudine.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const cambiati = campiCambiati(bozza, bozzaDa(salvato));
  const rientroCambiato = !isNew && alPrevisto !== (device.alPrevisto ?? "");
  const saving = occupato !== null;
  const inNoleggio = renting && !isNew && device.stato === "disponibile" && !device.archiviato;

  // ---- Chiusura -----------------------------------------------------------

  // Ogni finestra ascolta Esc per conto suo: con una conferma, il verbale o
  // una foto aperti sopra, Esc deve chiudere solo quella davanti.
  const confermaAperta = useRef(false);
  async function chiedi(options: ConfirmOptions): Promise<boolean> {
    confermaAperta.current = true;
    try {
      return await confirmAction(options);
    } finally {
      confermaAperta.current = false;
    }
  }

  const noleggioRef = useRef<HTMLFormElement>(null);

  /** Vero se si può abbandonare la scheda senza perdere niente (o se
   * l'operatore ha detto che va bene così). */
  async function lasciaScheda(): Promise<boolean> {
    const cliente = noleggioRef.current?.querySelector<HTMLInputElement>(".autocomplete input")?.value.trim();
    if (cambiati.length === 0 && !rientroCambiato && !nuovaFoto && !cliente) return true;
    return chiedi({
      title: "Chiudere senza salvare?",
      description: isNew
        ? "I dati della nuova scheda andranno persi."
        : cliente
          ? "Il noleggio non è ancora stato confermato."
          : "Le modifiche a questa scheda non sono state salvate.",
      confirmLabel: "Chiudi senza salvare",
      tone: "danger",
    });
  }

  async function chiudi() {
    if (confermaAperta.current || documento || ingrandita || saving) return;
    if (await lasciaScheda()) onClose();
  }

  const dialogRef = useModalA11y(chiudi);
  const premutoFuori = useRef(false);

  // Il gestore comune porta il fuoco sulla × di chiusura: qui serve sul primo
  // campo da compilare, o sulla scheda stessa se non c'è niente da scrivere.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const campo = isNew
        ? dialog?.querySelector<HTMLElement>("[data-primo-campo]")
        : autoRent
          ? dialog?.querySelector<HTMLElement>(".autocomplete input")
          : dialog;
      (campo ?? dialog)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [autoRent, dialogRef, isNew]);

  const erroreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) erroreRef.current?.scrollIntoView({ block: "center" });
  }, [error]);

  useEffect(() => {
    const url = nuovaFoto?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [nuovaFoto]);

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }

  // ---- Chiamate al server -------------------------------------------------

  /** Esegue un'operazione una alla volta, con l'errore mostrato in scheda. */
  async function esegui(nome: string, lavoro: () => Promise<void>) {
    if (occupato) return;
    setOccupato(nome);
    setError(null);
    try {
      await lavoro();
    } catch (err) {
      setError(networkErrorMessage(err));
    } finally {
      setOccupato(null);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function chiama(url: string, init: RequestInit): Promise<any> {
    const res = await fetch(url, init);
    const body = await readJson(res);
    if (!res.ok) {
      if ((res.status === 409 || res.status >= 500) && !isNew) onConflict();
      throw new Error(body.error || "Operazione non riuscita");
    }
    return body;
  }

  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const base = `/api/dispositivi/${encodeURIComponent(device.codice)}`;

  // Le letture partono al montaggio e dopo ogni azione: il numero di
  // richiesta scarta una risposta lenta arrivata dopo una più recente.
  const historyRequest = useRef(0);
  const galleryRequest = useRef(0);

  async function loadHistory() {
    const n = ++historyRequest.current;
    const esito = await fetch(`${base}/eventi`)
      .then(async (res) => ({ ok: res.ok, body: await readJson(res) }))
      .catch(() => null);
    if (n !== historyRequest.current) return;
    setEvents(esito?.ok && Array.isArray(esito.body.events) ? esito.body.events : "errore");
  }

  async function loadGallery() {
    const n = ++galleryRequest.current;
    const esito = await fetch(`${base}/galleria`)
      .then(async (res) => ({ ok: res.ok, body: await readJson(res) }))
      .catch(() => null);
    if (n !== galleryRequest.current) return;
    setGallery(esito?.ok && Array.isArray(esito.body.photos) ? esito.body.photos : "errore");
  }

  // Il componente è montato con una `key` diversa per ogni scheda aperta:
  // storico e galleria si leggono solo quando si apre il loro tab.
  function apriTab(t: ModalTab) {
    setTab(t);
    if (t === "storico" && (events === null || events === "errore")) {
      setEvents(null);
      void loadHistory();
    }
    if (t === "foto" && (gallery === null || gallery === "errore")) {
      setGallery(null);
      void loadGallery();
    }
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sbagliato = CAMPI_NUMERICI.find((k) => numeroSbagliato(bozza[k]));
    if (sbagliato) {
      document.getElementById(id(sbagliato))?.focus();
      return;
    }
    const pulsante = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const ancora = pulsante?.value === "ancora";
    void esegui(ancora ? "salva-ancora" : "salva", async () => {
      if (!isNew) {
        const inviata = bozza;
        const { devices } = await chiama(
          "/api/dispositivi?foto=no",
          json("POST", { codice: device.codice, ...valoriDa(bozza, cambiati) })
        );
        onUpdated(devices);
        const nuovo = devices.find((d: Device) => d.codice === device.codice);
        // Come le ha salvate il server (spazi tolti, importi arrotondati),
        // tranne quanto scritto mentre il salvataggio era in corso.
        if (nuovo) setBozza((b) => riallinea(b, inviata, bozzaDa(nuovo)));
        showToast("Modifiche salvate");
        return;
      }
      const codice = bozza.codice.trim();
      const { devices } = await chiama(
        "/api/dispositivi?foto=no",
        json("POST", { nuovo: true, ...valoriDa(bozza, Object.keys(bozza) as (keyof Bozza)[]), codice })
      );
      let elenco: DeviceLeggero[] = devices;
      let avviso: string | null = null;
      if (nuovaFoto) {
        // La scheda ormai esiste: se la foto non parte lo si dice, ma non
        // deve sembrare fallito l'inserimento.
        try {
          elenco = (await caricaFoto(`/api/dispositivi/${encodeURIComponent(codice)}/foto?foto=no`, nuovaFoto.file))
            .devices;
        } catch (err) {
          avviso = networkErrorMessage(err);
        }
      }
      const creato = elenco.find((d) => d.codice === codice) ?? { ...device, codice };
      (ancora ? onCreatedAndDuplicate : onCreated)(elenco, creato, avviso);
    });
  }

  async function caricaFoto(url: string, file: File, tipo?: string) {
    const fd = new FormData();
    fd.append("file", await preparaFoto(file));
    if (tipo) fd.append("tipo", tipo);
    return chiama(url, { method: "POST", body: fd });
  }

  async function handleLifecycle(tipo: "restituzione" | "sanificazione" | "verifica") {
    if (
      tipo === "restituzione" &&
      !(await chiedi({
        title: `Segnare ${device.codice} come restituito?`,
        description: "L'ausilio passerà in “Da pulire”. Cliente e date restano nello storico.",
        confirmLabel: "Segna restituito",
      }))
    )
      return;
    if (
      tipo === "verifica" &&
      !(await chiedi({
        title: `Confermi di aver controllato ${device.codice}?`,
        description: "L'ausilio verrà segnato come disponibile.",
        confirmLabel: "Segna disponibile",
      }))
    )
      return;
    // Il ritorno svuota cliente/telefono/contratto sul dispositivo: per il
    // verbale di restituzione servono i dati di PRIMA della restituzione.
    const prima = device;
    await esegui(tipo, async () => {
      const { devices } = await chiama(`${base}/eventi?foto=no`, json("POST", { tipo }));
      onUpdated(devices);
      setEvents(null);
      if (tab === "storico") void loadHistory();
      showToast(
        tipo === "restituzione"
          ? "Segnato come restituito"
          : tipo === "sanificazione"
            ? "Sanificato: ora è disponibile"
            : "Verificato: ora è disponibile"
      );
      if (tipo === "restituzione") setDocumento({ device: prima, tipo: "restituzione" });
    });
  }

  function noleggioConfermato(devices: DeviceLeggero[]) {
    onUpdated(devices);
    setEvents(null);
    setRenting(false);
    setTab("dati");
    showToast("Noleggio confermato");
    setDocumento({ device: devices.find((d) => d.codice === device.codice) ?? device, tipo: "consegna" });
  }

  async function handleArchive(tipo: "venduto" | "rottamato") {
    if (cambiati.length > 0) {
      setError("Prima salva o annulla le modifiche alla scheda, poi archivia l'ausilio.");
      return;
    }
    if (
      !(await chiedi({
        title: `Segnare ${device.codice} come ${tipo}?`,
        description: "Esce dal magazzino attivo ma resta fra gli archiviati, con tutto lo storico. Si può ripristinare.",
        confirmLabel: `Segna come ${tipo}`,
        tone: "danger",
      }))
    )
      return;
    await esegui("archivia", async () => {
      onUpdated((await chiama(`${base}/archivio?foto=no`, json("POST", { tipo }))).devices);
      showToast(`Segnato come ${tipo}`);
    });
  }

  function handleUnarchive() {
    void esegui("archivia", async () => {
      onUpdated((await chiama(`${base}/archivio?foto=no`, { method: "DELETE" })).devices);
      showToast("Di nuovo in magazzino");
    });
  }

  function handleDelete() {
    void esegui("elimina", async () => {
      const { devices } = await chiama(`/api/dispositivi?foto=no&codice=${encodeURIComponent(device.codice)}`, {
        method: "DELETE",
      });
      onDeleted(devices, device.codice);
    });
  }

  /**
   * A differenza di cliente/telefono/contratto/dal, la data di rientro
   * prevista non segue il ciclo di vita: può cambiare più volte durante lo
   * stesso noleggio (es. dopo una visita di controllo che allunga la
   * prescrizione), quindi è modificabile qui senza passare da
   * restituzione+nuovo noleggio.
   */
  function salvaRientro(value: string) {
    void esegui("rientro", async () => {
      const { devices } = await chiama(
        "/api/dispositivi?foto=no",
        json("POST", { codice: device.codice, alPrevisto: value || null })
      );
      onUpdated(devices);
      setAlPrevisto(value);
      showToast(value ? "Data di rientro aggiornata" : "Data di rientro tolta");
    });
  }

  function fileScelti(e: React.ChangeEvent<HTMLInputElement>): File[] {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    return files;
  }

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const [file] = fileScelti(e);
    if (!file) return;
    if (isNew) {
      setNuovaFoto({ file, url: URL.createObjectURL(file) });
      return;
    }
    void esegui("foto", async () => {
      onUpdated((await caricaFoto(`${base}/foto?foto=no`, file)).devices);
      showToast("Foto salvata");
    });
  }

  async function handlePhotoRemove() {
    if (
      !(await chiedi({
        title: "Rimuovere la foto principale?",
        description: "La foto verrà cancellata dalla scheda.",
        confirmLabel: "Rimuovi foto",
        tone: "danger",
      }))
    )
      return;
    await esegui("foto", async () => {
      onUpdated((await chiama(`${base}/foto?foto=no`, { method: "DELETE" })).devices);
      showToast("Foto rimossa");
    });
  }

  function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = fileScelti(e);
    if (files.length === 0) return;
    const posti = MAX_GALLERY_PHOTOS - (Array.isArray(gallery) ? gallery.length : 0);
    void esegui("galleria", async () => {
      // Una alla volta: ogni foto è una scrittura sul foglio.
      for (const file of files.slice(0, posti)) {
        setGallery((await caricaFoto(`${base}/galleria`, file, galleryTipo)).photos);
      }
      setGalleryTipo("");
      if (files.length > posti) {
        throw new Error(`Aggiunte solo le prime ${posti} foto: il massimo è ${MAX_GALLERY_PHOTOS} per ausilio.`);
      }
      showToast(files.length === 1 ? "Foto aggiunta" : `${files.length} foto aggiunte`);
    });
  }

  async function handleGalleryRemove(photoId: string) {
    if (
      !(await chiedi({
        title: "Rimuovere questa foto?",
        description: "La foto verrà cancellata dalla scheda.",
        confirmLabel: "Rimuovi foto",
        tone: "danger",
      }))
    )
      return;
    await esegui("galleria", async () => {
      setGallery((await chiama(`${base}/galleria?id=${encodeURIComponent(photoId)}`, { method: "DELETE" })).photos);
    });
  }

  // ---- Pezzi della scheda -------------------------------------------------

  const campo = (k: keyof Bozza) => ({
    id: id(k),
    value: bozza[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setBozza((b) => ({ ...b, [k]: e.target.value })),
  });

  const erroreNumero = (k: (typeof CAMPI_NUMERICI)[number]) =>
    numeroSbagliato(bozza[k]) ? (
      <p className="mag-errore-campo" id={id(`${k}-errore`)}>
        Scrivi solo un numero, per esempio {k === "larghezza" ? "43" : "120,50"}.
      </p>
    ) : null;

  const numerico = (k: (typeof CAMPI_NUMERICI)[number]) => ({
    ...campo(k),
    type: "text",
    inputMode: "decimal" as const,
    autoComplete: "off",
    "aria-invalid": numeroSbagliato(bozza[k]) || undefined,
    "aria-describedby": numeroSbagliato(bozza[k]) ? id(`${k}-errore`) : undefined,
  });

  const nome = [device.marca, device.modello].filter(Boolean).join(" ");
  const foto = fotoSicura(device.foto);
  const etichettaFoto = `Foto di ${device.codice}`;
  const codiceSuggerito = isNew ? suggerisciCodice(bozza.categoria) : null;
  // La categoria della scheda potrebbe non essere più nell'elenco di
  // Impostazioni: senza la sua voce la tendina apparirebbe vuota.
  const categorie =
    bozza.categoria && !categories.includes(bozza.categoria) ? [bozza.categoria, ...categories] : categories;
  const statoBloccato = !isNew && (device.stato === "noleggiato" || device.stato === "da_pulire");

  const pulsanteCicloVita =
    device.archiviato || inNoleggio ? null : device.stato === "disponibile" ? (
      <button className="btn primary" type="button" onClick={() => setRenting(true)} disabled={saving}>
        Noleggia
      </button>
    ) : device.stato === "noleggiato" ? (
      <button className="btn primary" type="button" onClick={() => handleLifecycle("restituzione")} disabled={saving}>
        Segna restituito
      </button>
    ) : device.stato === "da_pulire" ? (
      <button className="btn primary" type="button" onClick={() => handleLifecycle("sanificazione")} disabled={saving}>
        Segna sanificato
      </button>
    ) : device.stato === "da_verificare" ? (
      <button className="btn primary" type="button" onClick={() => handleLifecycle("verifica")} disabled={saving}>
        Verificato, rendi disponibile
      </button>
    ) : null;

  const riepilogo = (
    <aside className="mag-riepilogo" aria-label="Riepilogo">
      <button
        type="button"
        className="mag-riepilogo-foto"
        onClick={() => (foto ? setIngrandita({ src: foto, alt: etichettaFoto }) : (setRenting(false), apriTab("foto")))}
        aria-label={foto ? "Ingrandisci la foto" : "Aggiungi una foto"}
      >
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt="" decoding="async" />
        ) : (
          <span>Aggiungi foto</span>
        )}
      </button>
      <div className="mag-riepilogo-stato">
        {device.archiviato ? (
          <span className="pill archiviato">{ARCHIVE_LABEL[device.archiviato]}</span>
        ) : (
          <span className={`pill ${device.stato}`}>{STATUS_LABEL[device.stato]}</span>
        )}
        <span>{[device.categoria, device.sottocategoria].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="mag-riepilogo-azioni">
        {pulsanteCicloVita}
        <button className="btn" type="button" onClick={() => setDocumento({ device })}>
          Genera documento
        </button>
        <button
          className="btn"
          type="button"
          disabled={saving}
          onClick={async () => {
            if (await lasciaScheda()) onDuplicate(device);
          }}
        >
          Duplica scheda
        </button>
      </div>
    </aside>
  );

  const moduloDati = (
    <form
      onSubmit={handleSave}
      // Invio dentro un campo non deve salvare: spesso si preme solo per
      // confermare un suggerimento o passare al campo dopo.
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (e.key === "Enter" && tag !== "TEXTAREA" && tag !== "BUTTON") e.preventDefault();
      }}
    >
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("categoria")}>Categoria</label>
          <select {...campo("categoria")} required data-primo-campo="">
            <option value="" disabled>
              Scegli…
            </option>
            {categorie.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("codice")}>Codice</label>
          <input {...campo("codice")} disabled={!isNew} required maxLength={40} autoComplete="off" />
          {codiceSuggerito && codiceSuggerito !== bozza.codice.trim() ? (
            <button
              type="button"
              className="mag-suggerimento"
              onClick={() => setBozza((b) => ({ ...b, codice: codiceSuggerito }))}
            >
              Usa il prossimo libero: <b>{codiceSuggerito}</b>
            </button>
          ) : null}
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("marca")}>Marca</label>
          <AutocompleteInput
            id={id("marca")}
            value={bozza.marca}
            onChange={(v) => setBozza((b) => ({ ...b, marca: v }))}
            options={marche.map((m) => ({ value: m }))}
          />
        </div>
        <div className="field">
          <label htmlFor={id("modello")}>Modello</label>
          <input {...campo("modello")} maxLength={200} autoComplete="off" />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("sottocategoria")}>Tipo (facoltativo)</label>
          <AutocompleteInput
            id={id("sottocategoria")}
            value={bozza.sottocategoria}
            onChange={(v) => setBozza((b) => ({ ...b, sottocategoria: v }))}
            options={sottocategorie.map((s) => ({ value: s }))}
            placeholder="es. Autospinta, Transito, Bimbi…"
          />
        </div>
        <div className="field">
          <label htmlFor={id("larghezza")}>Larghezza seduta in cm (facoltativa)</label>
          <input {...numerico("larghezza")} />
          {erroreNumero("larghezza")}
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("stato")}>Stato</label>
          {statoBloccato ? (
            <>
              <select id={id("stato")} value={device.stato} disabled>
                <option value={device.stato}>{STATUS_LABEL[device.stato]}</option>
              </select>
              <p className="hint">
                Si cambia con il pulsante “{device.stato === "noleggiato" ? "Segna restituito" : "Segna sanificato"}”,
                che aggiorna anche lo storico.
              </p>
            </>
          ) : (
            <select {...campo("stato")}>
              {/* "Noleggiato" e "Da pulire" si raggiungono solo con i pulsanti
                  dedicati: portano con sé i dati del cliente e una riga di
                  storico che questo modulo da solo non scrive. */}
              {STATUS_OPTIONS.filter((o) => o.key !== "noleggiato" && o.key !== "da_pulire").map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="field">
          <label htmlFor={id("sanificazione")}>Ultima sanificazione</label>
          <input {...campo("sanificazione")} type="date" />
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("prezzoAcquisto")}>Prezzo di acquisto</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input {...numerico("prezzoAcquisto")} />
          </div>
          {erroreNumero("prezzoAcquisto")}
        </div>
        <div className="field">
          <label htmlFor={id("prezzoVendita")}>Prezzo di vendita stimato</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input {...numerico("prezzoVendita")} />
          </div>
          {erroreNumero("prezzoVendita")}
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("dataPrimoNoleggio")}>Primo noleggio in assoluto</label>
          <input {...campo("dataPrimoNoleggio")} type="date" />
          <p className="hint">Quando l&apos;ausilio, da nuovo, è uscito la prima volta. Non cambia più.</p>
        </div>
        {isNew ? (
          <div className="field">
            <span className="mag-etichetta">Foto (facoltativa)</span>
            <div className="mag-foto-nuova">
              {nuovaFoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={nuovaFoto.url} alt="Anteprima della foto scelta" />
              ) : null}
              <label className="btn mag-file">
                {nuovaFoto ? "Cambia foto" : "Scegli o scatta"}
                <input type="file" accept="image/*" onChange={handlePhotoUpload} />
              </label>
              {nuovaFoto ? (
                <button type="button" className="btn ghost" onClick={() => setNuovaFoto(null)}>
                  Togli
                </button>
              ) : null}
            </div>
          </div>
        ) : device.dataInserimento ? (
          <div className="field">
            <span className="mag-etichetta">In magazzino dal</span>
            <p className="mag-valore">{fmtDate(device.dataInserimento)}</p>
          </div>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor={id("nota")}>Nota interna</label>
        <textarea {...campo("nota")} rows={3} placeholder="Difetti, pezzi da ordinare, accessori…" />
      </div>

      {isNew || cambiati.length > 0 ? (
        <div className="mag-salva">
          {isNew ? (
            <button className="btn" type="submit" value="ancora" disabled={saving}>
              {occupato === "salva-ancora" ? "Salvataggio…" : "Aggiungi e crea un altro uguale"}
            </button>
          ) : (
            <>
              <span>Modifiche non salvate</span>
              <button className="btn" type="button" onClick={() => setBozza(bozzaDa(salvato))} disabled={saving}>
                Annulla
              </button>
            </>
          )}
          <button className="btn primary" type="submit" disabled={saving}>
            {occupato === "salva" ? "Salvataggio…" : isNew ? "Aggiungi ausilio" : "Salva modifiche"}
          </button>
        </div>
      ) : null}
    </form>
  );

  const altreOperazioni = (
    <details className="mag-altro">
      <summary>Vendita, rottamazione o eliminazione</summary>
      {device.stato === "noleggiato" && !device.archiviato ? (
        <p className="hint">L&apos;ausilio è a noleggio: segna prima il rientro.</p>
      ) : (
        <>
          {device.archiviato ? (
            <div className="mag-altro-blocco">
              <p>
                Archiviato come <b>{ARCHIVE_LABEL[device.archiviato].toLowerCase()}</b>
                {device.dataArchiviazione ? ` il ${fmtDate(device.dataArchiviazione)}` : ""}.
              </p>
              <button className="btn" type="button" onClick={handleUnarchive} disabled={saving}>
                Riporta in magazzino
              </button>
            </div>
          ) : (
            <div className="mag-altro-blocco">
              <p>Esce dal magazzino attivo, ma resta consultabile con tutto il suo storico.</p>
              <button className="btn" type="button" onClick={() => handleArchive("venduto")} disabled={saving}>
                Segna come venduto
              </button>
              <button className="btn" type="button" onClick={() => handleArchive("rottamato")} disabled={saving}>
                Segna come rottamato
              </button>
            </div>
          )}
          {!confirmingDelete ? (
            <div className="mag-altro-blocco">
              <p>Solo per una scheda inserita per errore: elimina anche le sue foto.</p>
              <button
                className="btn danger"
                type="button"
                onClick={() => {
                  setDeleteConfirmText("");
                  setConfirmingDelete(true);
                }}
                disabled={saving}
              >
                Elimina scheda
              </button>
            </div>
          ) : (
            <div className="delete-confirm">
              <label htmlFor={id("elimina")}>
                Non si può annullare. Per confermare scrivi il codice <b>{device.codice}</b>.
              </label>
              <div className="card-actions">
                <input
                  id={id("elimina")}
                  className="input-inline"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  autoComplete="off"
                  autoFocus
                />
                <button className="btn" type="button" onClick={() => setConfirmingDelete(false)} disabled={saving}>
                  Annulla
                </button>
                <button
                  className="btn danger"
                  type="button"
                  onClick={handleDelete}
                  disabled={saving || deleteConfirmText.trim().toLowerCase() !== device.codice.trim().toLowerCase()}
                >
                  {occupato === "elimina" ? "Eliminazione…" : "Elimina definitivamente"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </details>
  );

  const schedaFoto = (
    <div className="mag-foto">
      <h4>Foto principale</h4>
      <p className="hint">È quella che si vede negli elenchi e al banco.</p>
      <div className="mag-foto-principale">
        {foto ? (
          <button type="button" onClick={() => setIngrandita({ src: foto, alt: etichettaFoto })} aria-label="Ingrandisci la foto">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={foto} alt={etichettaFoto} decoding="async" />
          </button>
        ) : null}
        <div className="card-actions">
          <label className={`btn mag-file ${saving ? "fermo" : ""}`}>
            {occupato === "foto" ? "Un attimo…" : foto ? "Cambia foto" : "Scegli o scatta"}
            <input type="file" accept="image/*" onChange={handlePhotoUpload} disabled={saving} />
          </label>
          {device.foto ? (
            <button className="btn danger" type="button" onClick={handlePhotoRemove} disabled={saving}>
              Rimuovi
            </button>
          ) : null}
        </div>
      </div>

      <h4>
        Altre foto{Array.isArray(gallery) ? ` (${gallery.length} di ${MAX_GALLERY_PHOTOS})` : ""}
      </h4>
      <p className="hint">Etichetta, numero di serie, un difetto da documentare…</p>
      {gallery === null ? <p className="hint">Caricamento…</p> : null}
      {gallery === "errore" ? (
        <p className="mag-riprova-riga">
          Le foto non si sono caricate.{" "}
          <button type="button" className="btn" onClick={() => apriTab("foto")}>
            Riprova
          </button>
        </p>
      ) : null}
      {Array.isArray(gallery) ? (
        <>
          {gallery.length > 0 ? (
            <ul className="mag-galleria">
              {gallery.map((p) => {
                // L'elenco non porta l'immagine (vedi photos.ts): ogni foto
                // si scarica da sola, e solo quando arriva a schermo.
                const src = `${base}/galleria/${encodeURIComponent(p.id)}`;
                const alt = p.tipo || `Foto di ${device.codice}`;
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => setIngrandita({ src, alt })} aria-label={`Ingrandisci: ${alt}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={alt} loading="lazy" />
                    </button>
                    <span>
                      {p.tipo || "Senza etichetta"}
                      {p.data ? <small>{fmtDate(p.data)}</small> : null}
                    </span>
                    <button className="btn danger" type="button" onClick={() => handleGalleryRemove(p.id)} disabled={saving}>
                      Rimuovi
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {gallery.length < MAX_GALLERY_PHOTOS ? (
            <div className="card-actions">
              <input
                className="input-inline"
                aria-label="Etichetta della foto da aggiungere (facoltativa)"
                value={galleryTipo}
                onChange={(e) => setGalleryTipo(e.target.value)}
                placeholder="Etichetta, es. Difetto"
                maxLength={60}
              />
              <label className={`btn mag-file ${saving ? "fermo" : ""}`}>
                {occupato === "galleria" ? "Un attimo…" : "Aggiungi foto"}
                <input type="file" accept="image/*" multiple onChange={handleGalleryUpload} disabled={saving} />
              </label>
            </div>
          ) : (
            <p className="hint">Hai raggiunto il massimo: rimuovi una foto per aggiungerne altre.</p>
          )}
        </>
      ) : null}
    </div>
  );

  const schedaStorico = (
    <div className="mag-storico">
      {events === null ? <p className="hint">Caricamento…</p> : null}
      {events === "errore" ? (
        <p className="mag-riprova-riga">
          Lo storico non si è caricato.{" "}
          <button type="button" className="btn" onClick={() => apriTab("storico")}>
            Riprova
          </button>
        </p>
      ) : null}
      {Array.isArray(events) && events.length === 0 ? (
        <p className="hint">Ancora nessun movimento per questo ausilio.</p>
      ) : null}
      {Array.isArray(events) && events.length > 0 ? (
        <ol>
          {events.map((e, i) => (
            <li key={i}>
              <time dateTime={e.data}>{fmtDate(e.data)}</time>
              <span className={`pill ${EVENTO[e.evento].pill}`}>{EVENTO[e.evento].label}</span>
              <span className="mag-storico-testo">
                {e.cliente ? <b>{e.cliente}</b> : null}
                {[e.telefono, e.contratto ? `noleggio n. ${e.contratto}` : null].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );

  const giorniRientro = giorniA(device.alPrevisto);
  const giorniFuori = giorniDa(device.dal);
  const noleggioInCorso =
    device.stato === "noleggiato" && !device.archiviato ? (
      // Sola lettura di proposito: questi dati si scrivono con
      // "Noleggia"/"Segna restituito", che registrano anche lo storico e
      // l'anagrafica clienti. La data di rientro fa eccezione (salvaRientro).
      <section className="mag-noleggio" aria-label="Noleggio in corso">
        <div className="mag-noleggio-testa">
          <div>
            {device.cliente ? (
              <Link href={`/clienti/${encodeURIComponent(device.cliente)}`}>{device.cliente}</Link>
            ) : (
              <b>Cliente non indicato</b>
            )}
            {device.telefono ? <a href={`tel:${device.telefono.replace(/[^\d+]/g, "")}`}>{device.telefono}</a> : null}
          </div>
          {giorniRientro != null && giorniRientro < 0 ? (
            <span className="mag-rientro scaduto">
              scaduto da {giorniRientro === -1 ? "1 giorno" : `${-giorniRientro} giorni`}
            </span>
          ) : giorniRientro === 0 ? (
            <span className="mag-rientro vicino">rientro oggi</span>
          ) : null}
        </div>
        <p>
          {[
            device.contratto ? `Noleggio n. ${device.contratto}` : null,
            device.dal
              ? `dal ${fmtDate(device.dal)}${giorniFuori != null && giorniFuori > 0 ? ` (${giorniFuori === 1 ? "1 giorno" : `${giorniFuori} giorni`})` : ""}`
              : null,
            device.tariffaApplicata != null
              ? `${fmtEuro(device.tariffaApplicata)} ${device.tariffaUnita === "settimana" ? "a settimana" : "al giorno"}`
              : null,
            device.costoConsegna ? `consegna ${fmtEuro(device.costoConsegna)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {device.notaTariffa ? <p>{device.notaTariffa}</p> : null}
        {device.notaNoleggio ? <p className="mag-noleggio-nota">{device.notaNoleggio}</p> : null}
        <div className="mag-noleggio-rientro">
          <label htmlFor={id("rientro")}>Rientro previsto</label>
          <input
            id={id("rientro")}
            className="input-inline"
            type="date"
            min={device.dal ?? undefined}
            value={alPrevisto}
            onChange={(e) => setAlPrevisto(e.target.value)}
          />
          {rientroCambiato ? (
            <button className="btn primary" type="button" disabled={saving} onClick={() => salvaRientro(alPrevisto)}>
              {occupato === "rientro" ? "Salvataggio…" : "Salva data"}
            </button>
          ) : (
            <button
              className="btn"
              type="button"
              disabled={saving}
              onClick={() => {
                // Proroga: dalla scadenza se è futura, altrimenti da oggi.
                const oggi = todayIso();
                setAlPrevisto(addDaysIso(alPrevisto > oggi ? alPrevisto : oggi, 30));
              }}
            >
              Proroga 30 giorni
            </button>
          )}
        </div>
        <p className="hint">
          Per correggere cliente o tariffa segna il rientro e registra di nuovo il noleggio con i dati giusti.
        </p>
      </section>
    ) : null;

  return (
    <>
      <div
        className="modal-overlay"
        role="presentation"
        // Chiude solo se il click è nato fuori: trascinando per selezionare un
        // testo e lasciando il mouse sullo sfondo, la scheda si chiudeva.
        onMouseDown={(e) => {
          premutoFuori.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && premutoFuori.current) void chiudi();
        }}
      >
        <div
          ref={dialogRef}
          className={`modal wide mag-scheda ${!isNew ? "has-sidebar" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={id("titolo")}
          tabIndex={-1}
          onKeyDown={(e) => {
            // Con i suggerimenti aperti Esc chiude quelli, non la scheda.
            if (e.key === "Escape" && (e.target as HTMLElement).closest(".autocomplete")?.querySelector(".autocomplete-menu")) {
              e.stopPropagation();
            }
          }}
        >
          <div className="modal-head">
            <h3 id={id("titolo")}>
              {isNew ? (
                "Nuovo ausilio"
              ) : (
                <>
                  <span className="mag-titolo-codice">{device.codice}</span> {nome}
                </>
              )}
            </h3>
            <button className="modal-close" onClick={() => void chiudi()} aria-label="Chiudi" type="button">
              ×
            </button>
          </div>

          {error ? (
            <div className="banner error" role="alert" ref={erroreRef}>
              {error}
            </div>
          ) : null}

          {isNew ? (
            moduloDati
          ) : (
            <div className="mag-colonne">
              {riepilogo}
              <div className="mag-principale">
                {inNoleggio ? (
                  <ModuloNoleggio
                    formRef={noleggioRef}
                    device={device}
                    tariffe={tariffe}
                    clienti={clienti}
                    occupato={occupato === "noleggio"}
                    onAnnulla={() => setRenting(false)}
                    onConferma={(dati) =>
                      void esegui("noleggio", async () => {
                        noleggioConfermato(
                          (await chiama(`${base}/eventi?foto=no`, json("POST", { tipo: "noleggio", ...dati }))).devices
                        );
                      })
                    }
                  />
                ) : (
                  <>
                    <div className="chips mag-tab" role="group" aria-label="Sezioni della scheda">
                      {MODAL_TABS.map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          aria-pressed={tab === t.key}
                          className={`chip ${tab === t.key ? "active" : ""}`}
                          onClick={() => apriTab(t.key)}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    {tab === "dati" ? (
                      <>
                        {noleggioInCorso}
                        {moduloDati}
                        {altreOperazioni}
                      </>
                    ) : null}
                    {tab === "foto" ? schedaFoto : null}
                    {tab === "storico" ? schedaStorico : null}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {ingrandita ? <FotoGrande {...ingrandita} onClose={() => setIngrandita(null)} /> : null}
      {documento ? (
        <DocumentPanel device={documento.device} forcedTipo={documento.tipo} onClose={() => setDocumento(null)} />
      ) : null}
      <Toast message={toast} />
    </>
  );
}

interface ModuloNoleggioProps {
  formRef: React.RefObject<HTMLFormElement | null>;
  device: Device;
  tariffe: Tariffa[];
  clienti: { nome: string; telefono: string | null }[];
  occupato: boolean;
  onAnnulla: () => void;
  onConferma: (dati: Record<string, unknown>) => void;
}

/** "Noleggia" dalla scheda: prende il posto dei tab, così si vede solo quello
 * che serve per consegnare l'ausilio. */
function ModuloNoleggio({ formRef, device, tariffe, clienti, occupato, onAnnulla, onConferma }: ModuloNoleggioProps) {
  const uid = useId();
  const id = (campo: string) => `${uid}-${campo}`;
  const tariffa = findTariffa(tariffe, device.categoria, device.sottocategoria);
  const tariffaGenerica = sottocategoriaSenzaTariffaSpecifica(tariffe, device.categoria, device.sottocategoria);
  const [cliente, setCliente] = useState("");
  const [telefono, setTelefono] = useState("");
  const recapito = useIndirizzoCliente(clienti);
  const [dal, setDal] = useState(todayIso());
  const [nota, setNota] = useState("");
  // Prefillati dal tariffario, ma modificabili per questo singolo noleggio
  // (es. uno sconto concordato): vedi anche QuickRentModal, stessa idea.
  const [prezzo, setPrezzo] = useState(tariffa ? fmtEuroInput(tariffa.importo) : "");
  const [consegna, setConsegna] = useState(tariffa?.costoConsegna != null ? fmtEuroInput(tariffa.costoConsegna) : "");
  // L'unità è quella del tariffario; si sceglie solo dove una tariffa non c'è.
  const [unitaScelta, setUnitaScelta] = useState<TariffaUnita>("giorno");
  const unita = tariffa?.unita ?? unitaScelta;
  const [provato, setProvato] = useState(false);

  const importo = parseNumero(prezzo);
  const prezzoSbagliato = numeroSbagliato(prezzo);
  const consegnaSbagliata = numeroSbagliato(consegna);
  const senzaCliente = provato && !cliente.trim();
  // Il rientro previsto non è un campo del modulo (vedi devices.ts, rentDevice
  // lo calcola da sé a 30 giorni): qui si dice soltanto quale sarà.
  const totale = importo != null && importo > 0 ? calcolaTotale(importo, unita, 30) : null;

  return (
    <form
      ref={formRef}
      className="mag-modulo-noleggio"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setProvato(true);
        const primo = !cliente.trim() ? "cliente" : !dal ? "dal" : prezzoSbagliato ? "prezzo" : consegnaSbagliata ? "consegna" : null;
        if (primo) {
          document.getElementById(id(primo))?.focus();
          return;
        }
        const conTariffa = importo != null && importo > 0;
        onConferma({
          cliente: cliente.trim(),
          telefono: telefono.trim(),
          ...recapito.valori,
          dal,
          alPrevisto: null,
          tariffaApplicata: conTariffa ? importo : null,
          tariffaUnita: conTariffa ? unita : null,
          costoConsegna: parseNumero(consegna),
          notaTariffa: tariffa?.nota ?? null,
          notaNoleggio: nota.trim() || null,
        });
      }}
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement).tagName;
        if (e.key === "Enter" && tag !== "TEXTAREA" && tag !== "BUTTON") e.preventDefault();
      }}
    >
      <h4>Noleggia a un cliente</h4>
      <div className="field-row">
        <div className="field" onBlur={() => void recapito.cerca(cliente)}>
          <label htmlFor={id("cliente")}>Cliente</label>
          <AutocompleteInput
            id={id("cliente")}
            value={cliente}
            onChange={setCliente}
            options={clienti.map((c) => ({ value: c.nome, sublabel: c.telefono }))}
            onSelect={(o) => {
              void recapito.cerca(o.value);
              // Non sovrascrive un telefono già scritto a mano.
              if (!telefono) {
                const match = clienti.find((c) => c.nome === o.value);
                if (match?.telefono) setTelefono(match.telefono);
              }
            }}
            placeholder="Nome e cognome"
            autoFocus
          />
          {senzaCliente ? <p className="mag-errore-campo">Scrivi il nome del cliente.</p> : null}
        </div>
        <div className="field">
          <label htmlFor={id("telefono")}>Telefono</label>
          <input
            id={id("telefono")}
            type="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            maxLength={100}
            autoComplete="off"
          />
        </div>
      </div>

      <CampiIndirizzo id={id("rec")} valori={recapito.valori} onChange={recapito.setValori} disabled={occupato} />

      {tariffaGenerica ? (
        <div className="banner mag-avvertenza">
          Per il tipo “{device.sottocategoria}” non c&apos;è una tariffa: uso quella generale di “{device.categoria}”. Se è
          un refuso, si corregge in Impostazioni → Tariffe.
        </div>
      ) : null}
      {!tariffa ? (
        <p className="hint mag-senza-tariffa">
          “{device.categoria}” non ha una tariffa in Impostazioni: scrivila qui, oppure lascia vuoto.
        </p>
      ) : null}
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("prezzo")}>
            {tariffa ? `Tariffa ${unita === "settimana" ? "a settimana" : "al giorno"}` : "Tariffa (facoltativa)"}
          </label>
          <div className="mag-prezzo">
            <div className="field-euro">
              <span className="field-euro-sign" aria-hidden="true">
                €
              </span>
              <input
                id={id("prezzo")}
                value={prezzo}
                onChange={(e) => setPrezzo(e.target.value)}
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={prezzoSbagliato || undefined}
              />
            </div>
            {!tariffa ? (
              <select
                aria-label="Unità della tariffa"
                value={unitaScelta}
                onChange={(e) => setUnitaScelta(e.target.value as TariffaUnita)}
              >
                <option value="giorno">al giorno</option>
                <option value="settimana">a settimana</option>
              </select>
            ) : null}
          </div>
          {prezzoSbagliato ? <p className="mag-errore-campo">Scrivi solo l&apos;importo, per esempio 3,50.</p> : null}
          {tariffa?.nota ? <p className="hint">{tariffa.nota}</p> : null}
        </div>
        <div className="field">
          <label htmlFor={id("consegna")}>Consegna (facoltativa)</label>
          <div className="field-euro">
            <span className="field-euro-sign" aria-hidden="true">
              €
            </span>
            <input
              id={id("consegna")}
              value={consegna}
              onChange={(e) => setConsegna(e.target.value)}
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={consegnaSbagliata || undefined}
            />
          </div>
          {consegnaSbagliata ? <p className="mag-errore-campo">Scrivi solo l&apos;importo, per esempio 25.</p> : null}
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor={id("dal")}>Dal</label>
          <input id={id("dal")} type="date" value={dal} onChange={(e) => setDal(e.target.value)} required />
          {!dal ? <p className="mag-errore-campo">Indica da quando parte il noleggio.</p> : null}
        </div>
        <div className="field">
          <span className="mag-etichetta">Rientro previsto</span>
          <p className="mag-valore">
            {dal ? fmtDate(addDaysIso(dal, 30)) : "—"}
            <small>
              30 giorni{totale != null ? `, circa ${fmtEuro(totale)}` : ""}. Si cambia poi dalla scheda.
            </small>
          </p>
        </div>
      </div>
      <div className="field">
        <label htmlFor={id("nota")}>Note sul noleggio (facoltative)</label>
        <textarea
          id={id("nota")}
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Es. consegna al piano 3, ritiro concordato per venerdì…"
          rows={2}
          maxLength={5000}
        />
      </div>
      <div className="mag-salva">
        <span>Il numero di noleggio si assegna da solo.</span>
        <button className="btn" type="button" onClick={onAnnulla} disabled={occupato}>
          Annulla
        </button>
        <button className="btn primary" type="submit" disabled={occupato}>
          {occupato ? "Salvataggio…" : "Conferma noleggio"}
        </button>
      </div>
    </form>
  );
}
