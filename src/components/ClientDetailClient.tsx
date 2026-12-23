"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { ClientRecord } from "@/lib/clients";
import type { HistoryEvent } from "@/lib/history";
import {
  clientHref,
  clientPhones,
  composeNome,
  displayFullName,
  normalizeName,
  telHref,
  indirizzoCompleto,
} from "@/lib/client-names";
import { FASCICOLO_STATO_LABEL, type FascicoloRecord } from "@/lib/fascicoli-types";
import { COMMESSA_STATUS_LABEL, type CommessaRecord } from "@/lib/commesse-types";
import { codiceFiscaleAvviso } from "@/lib/codice-fiscale";
import { todayIso } from "@/lib/dates";
import { networkErrorMessage, readJson } from "@/lib/fetch-json";
import { Campo, ClientFields, clientFormToPatch, type ClientForm } from "./ClientFields";
import { useConfirm } from "./ConfirmDialog";
import { IconModifica } from "./ReceptionIcons";
import { Toast } from "./Toast";
import { PrivacyCliente } from "./PrivacyCliente";
import "@/app/styles/clienti.css";

const TABS = ["panoramica", "storico", "commesse", "fascicoli", "fidelity"] as const;
type ClientTab = (typeof TABS)[number];

// Le chiavi restano quelle di sempre: sono negli indirizzi (?tab=…).
const TAB_LABEL: Record<ClientTab, string> = {
  panoramica: "Panoramica",
  storico: "Noleggi",
  commesse: "Commesse",
  fascicoli: "Fascicolazioni",
  fidelity: "Fidelity",
};

function isClientTab(v: string | null): v is ClientTab {
  return (TABS as readonly string[]).includes(v ?? "");
}

type Commessa = Pick<
  CommessaRecord,
  "numero" | "stato" | "vendita" | "riparazione" | "dataOrdine" | "richiesteParticolari"
>;

interface ClientDetailClientProps {
  initialClient: ClientRecord;
  history: (Pick<HistoryEvent, "data" | "codice" | "evento" | "contratto"> & { ausilio: string })[];
  noleggi: { codice: string; ausilio: string; dal: string | null; contratto: string | null }[];
  fascicoli: Pick<FascicoloRecord, "numero" | "stato" | "tipoDispositivo" | "dataCreazione">[];
  commesse: Commessa[];
  /** Altre schede che sembrano la stessa persona. */
  doppioni: { nome: string; telefono: string | null; fidelity: string | null }[];
  premio: { punti: number; euro: number } | null;
  /** Aree che il server non è riuscito a leggere in questo caricamento. */
  nonLetti: string[];
}

const STATUS_PILL: Record<CommessaRecord["stato"], string> = {
  in_lavorazione: "noleggiato",
  pronta: "disponibile",
  ritirata: "archiviato",
};

const EVENT_LABEL: Record<HistoryEvent["evento"], string> = {
  noleggio: "Noleggio",
  restituzione: "Restituzione",
  sanificazione: "Sanificazione",
  verifica: "Verifica completata",
};

const EVENT_PILL: Record<HistoryEvent["evento"], string> = {
  noleggio: "noleggiato",
  restituzione: "da_pulire",
  sanificazione: "disponibile",
  verifica: "disponibile",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/** "da oggi", "da 1 giorno", "da 43 giorni", o null se la data non si legge. */
function daQuanto(iso: string | null): string | null {
  const giorni = Math.round((Date.parse(todayIso()) - Date.parse(iso ?? "")) / 86_400_000);
  if (!Number.isFinite(giorni) || giorni < 0) return null;
  return giorni === 0 ? "da oggi" : giorni === 1 ? "da 1 giorno" : `da ${giorni} giorni`;
}

function tipoCommessa(c: Commessa): string {
  return [c.vendita && "Vendita", c.riparazione && "Riparazione"].filter(Boolean).join(" + ");
}

const plurale = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;

type EditForm = ClientForm & { nome: string };

function formFromClient(c: ClientRecord): EditForm {
  return {
    nome: c.nome,
    cognome: c.cognome ?? "",
    nomeProprio: c.nomeProprio ?? "",
    codiceFiscale: c.codiceFiscale ?? "",
    dataNascita: c.dataNascita ?? "",
    luogoNascita: c.luogoNascita ?? "",
    indirizzo: c.indirizzo ?? "",
    cap: c.cap ?? "",
    localita: c.localita ?? "",
    provincia: c.provincia ?? "",
    telefono: c.telefono ?? "",
    cellulare: c.cellulare ?? "",
    email: c.email ?? "",
  };
}

function Dato({ label, children, larga }: { label: string; children: React.ReactNode; larga?: boolean }) {
  return (
    <div className={larga ? "cli-larga" : undefined}>
      <dt>{label}</dt>
      <dd>{children || <span className="cli-tenue">Non registrato</span>}</dd>
    </div>
  );
}

export function ClientDetailClient({
  initialClient,
  history,
  noleggi,
  fascicoli,
  commesse,
  doppioni,
  premio,
  nonLetti,
}: ClientDetailClientProps) {
  const router = useRouter();
  const confirmAction = useConfirm();
  const [client, setClient] = useState(initialClient);
  // La tab sta nell'indirizzo: tornando indietro da una commessa si ritrova
  // quella da cui si era partiti.
  const tabParam = useSearchParams().get("tab");
  const [tab, setTab] = useState<ClientTab>(isClientTab(tabParam) ? tabParam : "panoramica");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<EditForm>(() => formFromClient(initialClient));
  const [formError, setFormError] = useState<string | null>(null);
  /** Nome già usato da un'altra scheda, dopo una rinomina rifiutata. */
  const [conflitto, setConflitto] = useState<string | null>(null);
  const [puntiDelta, setPuntiDelta] = useState("");
  const [busy, setBusy] = useState<"salva" | "punti" | "tessera" | "elimina" | "unisci" | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(msg: string, durata = 3000) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), durata);
  }

  function apriTab(t: ClientTab) {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "panoramica") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    window.history.replaceState(null, "", url);
  }

  // Arrivando con ?tab=… su un telefono la tab aperta può essere fuori dallo
  // schermo, in fondo alla fila che scorre.
  useEffect(() => {
    document.querySelector(".cli-tabs .tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);

  const anagraficaRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (editing) anagraficaRef.current?.scrollIntoView({ block: "start" });
  }, [editing]);

  const modificato = editing && JSON.stringify(form) !== JSON.stringify(formFromClient(client));
  useEffect(() => {
    if (!modificato) return;
    const avvisa = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avvisa);
    return () => window.removeEventListener("beforeunload", avvisa);
  }, [modificato]);

  function startEdit() {
    setForm(formFromClient(client));
    setFormError(null);
    setConflitto(null);
    setEditing(true);
    apriTab("panoramica");
  }

  async function cancelEdit() {
    if (
      modificato &&
      !(await confirmAction({
        title: "Lasciare le modifiche?",
        description: "Quello che hai scritto in questa scheda non è ancora stato salvato.",
        confirmLabel: "Lascia senza salvare",
        tone: "danger",
      }))
    )
      return;
    setEditing(false);
  }

  function changeForm(campi: Partial<ClientForm>) {
    setForm((prev) => {
      const next = { ...prev, ...campi };
      // Se il nome in elenco era proprio "COGNOME Nome", correggere uno dei
      // due lo corregge anche lì; se era stato scritto in altro modo non lo
      // si tocca, perché è il nome che compare su noleggi e commesse.
      if (
        prev.cognome &&
        prev.nomeProprio &&
        normalizeName(prev.nome) === normalizeName(composeNome(prev.cognome, prev.nomeProprio))
      ) {
        const composto = composeNome(next.cognome, next.nomeProprio);
        if (normalizeName(composto) !== normalizeName(prev.nome)) next.nome = composto;
      }
      return next;
    });
  }

  async function patchClient(payload: Record<string, unknown>) {
    const res = await fetch("/api/clienti", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, body: await readJson(res) };
  }

  async function handleSaveAnagrafica(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!form.nome.trim()) {
      setFormError("Il nome in elenco non può essere vuoto.");
      return;
    }
    setBusy("salva");
    setFormError(null);
    setConflitto(null);
    try {
      const { nome, ...campi } = form;
      const { ok, body } = await patchClient({
        nome: client.nome,
        nuovoNome: nome.trim(),
        azione: "anagrafica",
        patch: clientFormToPatch(campi),
      });
      if (!ok) {
        setConflitto(body.esistente ?? null);
        throw new Error(body.error || "Salvataggio non riuscito");
      }
      const rinominato = body.client.nome !== client.nome;
      setClient(body.client);
      setEditing(false);
      showToast("Anagrafica aggiornata");
      // L'indirizzo di questa pagina è per nome: dopo una correzione va
      // aggiornato, altrimenti un ricaricamento cercherebbe il nome vecchio.
      if (rinominato) router.replace(clientHref(body.client.nome));
      // Fa rileggere al server anche l'elenco a cui si tornerà.
      else router.refresh();
    } catch (err) {
      setFormError(networkErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function unisci(origine: string, destinazione: string) {
    // Una tessera sola resta valida: se entrambe le schede ne hanno una, va
    // detto prima, perché l'altra è una tessera fisica in mano al cliente.
    const tesseraDi = (nome: string) =>
      nome === client.nome ? client.fidelity : doppioni.find((d) => d.nome === nome)?.fidelity;
    const [vecchia, resta] = [tesseraDi(origine), tesseraDi(destinazione)];
    const tesseraPersa = !vecchia
      ? ""
      : resta
        ? ` La tessera ${vecchia} non sarà più valida: resta la ${resta}.`
        : ` Se «${destinazione}» ha già una sua tessera, la ${vecchia} non sarà più valida.`;
    const conferma = await confirmAction({
      title: `Unire le due schede in «${destinazione}»?`,
      description: `Noleggi, commesse, fascicolazioni e punti di «${origine}» passano a «${destinazione}», poi la scheda «${origine}» sparisce. Non si può annullare.${tesseraPersa}`,
      confirmLabel: "Unisci le schede",
      tone: "danger",
    });
    if (!conferma) return;
    setBusy("unisci");
    try {
      const { ok, body } = await patchClient({ nome: origine, destinazione, azione: "unisci" });
      if (!ok) throw new Error(body.error || "Unione non riuscita");
      setClient(body.client);
      setEditing(false);
      setConflitto(null);
      showToast("Schede unite");
      if (body.client.nome !== initialClient.nome) router.replace(clientHref(body.client.nome));
      else router.refresh();
    } catch (err) {
      showToast(networkErrorMessage(err), 7000);
    } finally {
      setBusy(null);
    }
  }

  async function handleAdjustPunti(sign: 1 | -1) {
    const n = Number(puntiDelta);
    if (!Number.isInteger(n) || n <= 0) {
      showToast("Scrivi un numero intero di punti");
      return;
    }
    if (sign < 0 && n > client.punti) {
      showToast(`Il saldo è di ${client.punti.toLocaleString("it-IT")} punti: non puoi toglierne di più`, 5000);
      return;
    }
    const nuovo = client.punti + n * sign;
    const conferma = await confirmAction({
      title: sign > 0 ? `Aggiungere ${n.toLocaleString("it-IT")} punti?` : `Togliere ${n.toLocaleString("it-IT")} punti?`,
      description: `Il saldo di ${displayFullName(client)} passa da ${client.punti.toLocaleString("it-IT")} a ${nuovo.toLocaleString("it-IT")} punti.`,
      confirmLabel: sign > 0 ? "Aggiungi" : "Togli",
    });
    if (!conferma) return;
    setBusy("punti");
    try {
      const { ok, body } = await patchClient({ nome: client.nome, delta: n * sign });
      if (!ok) throw new Error(body.error || "Aggiornamento non riuscito");
      setClient(body.client);
      setPuntiDelta("");
      showToast("Punti aggiornati");
      router.refresh();
    } catch (err) {
      showToast(networkErrorMessage(err), 7000);
    } finally {
      setBusy(null);
    }
  }

  async function handleAssignTessera() {
    setBusy("tessera");
    try {
      const { ok, body } = await patchClient({ nome: client.nome, azione: "tessera" });
      if (!ok) throw new Error(body.error || "Assegnazione non riuscita");
      setClient(body.client);
      showToast(`Tessera n. ${body.client.fidelity} assegnata`, 5000);
      router.refresh();
    } catch (err) {
      showToast(networkErrorMessage(err), 7000);
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(e: React.FormEvent) {
    e.preventDefault();
    if (busy || normalizeName(deleteConfirmText) !== normalizeName(client.nome)) return;
    setBusy("elimina");
    try {
      const res = await fetch(`/api/clienti?nome=${encodeURIComponent(client.nome)}`, { method: "DELETE" });
      const body = await readJson(res);
      if (!res.ok) throw new Error(body.error || "Eliminazione non riuscita");
      router.replace("/clienti");
      router.refresh();
    } catch (err) {
      showToast(networkErrorMessage(err), 7000);
      setBusy(null);
    }
  }

  function handleTabKey(e: React.KeyboardEvent, t: ClientTab) {
    const passo = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!passo) return;
    e.preventDefault();
    const prossima = TABS[(TABS.indexOf(t) + passo + TABS.length) % TABS.length];
    apriTab(prossima);
    document.getElementById(`cli-tab-${prossima}`)?.focus();
  }

  const nomeVisibile = displayFullName(client);
  const telefoni = clientPhones(client);
  const aperte = commesse.filter((c) => c.stato !== "ritirata");
  const avvisate = commesse.filter((c) => c.stato === "pronta").length;
  const fascicoliAperti = fascicoli.filter((f) => f.stato === "bozza" || f.stato === "in_lavorazione").length;
  const premioRaggiunto = premio != null && client.punti >= premio.punti;
  const cfAvviso = codiceFiscaleAvviso(client.codiceFiscale);
  const nomeUrl = encodeURIComponent(client.nome);
  const indirizzo = indirizzoCompleto(client);

  const conteggi: Record<ClientTab, number | null> = {
    panoramica: null,
    storico: noleggi.length || null,
    commesse: commesse.length || null,
    fascicoli: fascicoli.length || null,
    fidelity: null,
  };

  // Ciò che resta senza anagrafica se si elimina la scheda.
  const collegati = [
    noleggi.length ? plurale(noleggi.length, "noleggio in corso", "noleggi in corso") : null,
    commesse.length ? plurale(commesse.length, "commessa", "commesse") : null,
    fascicoli.length ? plurale(fascicoli.length, "fascicolazione", "fascicolazioni") : null,
  ].filter(Boolean);

  const rigaCommessa = (c: Commessa) => (
    <li key={c.numero}>
      <Link href={`/admin/commesse?q=${encodeURIComponent(c.numero)}`} className="cli-voce" prefetch={false}>
        <span className="cli-voce-testo">
          <strong>Commessa {c.numero}</strong>
          <span className="cli-voce-dettaglio">
            {[tipoCommessa(c), c.richiesteParticolari].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="cli-voce-data">{fmtDate(c.dataOrdine)}</span>
        <span className={`pill ${STATUS_PILL[c.stato]}`}>{COMMESSA_STATUS_LABEL[c.stato]}</span>
      </Link>
    </li>
  );

  const rigaNoleggio = (n: ClientDetailClientProps["noleggi"][number]) => (
    <li key={n.codice}>
      <Link href={`/noleggi?q=${encodeURIComponent(n.codice)}`} className="cli-voce" prefetch={false}>
        <span className="cli-voce-testo">
          <strong>{n.codice}</strong>
          <span className="cli-voce-dettaglio">{n.ausilio}</span>
        </span>
        <span className="cli-voce-data">{[`Dal ${fmtDate(n.dal)}`, daQuanto(n.dal)].filter(Boolean).join(", ")}</span>
        <span className="pill noleggiato">In corso</span>
      </Link>
    </li>
  );

  return (
    <div className="wrap wide">
      <Link href="/clienti" className="cli-indietro">
        ‹ Tutti i clienti
      </Link>

      <header className="client-detail-header cli-testata">
        <div className="cli-testata-nome">
          <h1>{nomeVisibile}</h1>
          <p className="sub">
            {[
              normalizeName(nomeVisibile) !== normalizeName(client.nome) ? `In elenco: ${client.nome}` : null,
              client.codiceFiscale ? `CF ${client.codiceFiscale}` : null,
              client.fidelity ? `Tessera ${client.fidelity}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Scheda da completare"}
          </p>
          {telefoni.length || client.email ? (
            <p className="cli-contatti">
              {telefoni.map((t) => (
                <a key={t} href={telHref(t)}>
                  {t}
                </a>
              ))}
              {client.email ? <a href={`mailto:${client.email}`}>{client.email}</a> : null}
            </p>
          ) : null}
        </div>
        <nav className="cli-azioni" aria-label="Azioni per questo cliente">
          <Link className="btn" href={`/noleggi?cliente=${nomeUrl}`} prefetch={false}>
            Nuovo noleggio
          </Link>
          <Link className="btn" href={`/commesse?cliente=${nomeUrl}`} prefetch={false}>
            Nuova commessa
          </Link>
          <Link className="btn" href={`/admin/fascicoli/nuovo?cliente=${nomeUrl}`} prefetch={false}>
            Nuova fascicolazione
          </Link>
        </nav>
      </header>

      {nonLetti.length > 0 ? (
        <div className="banner error" role="alert">
          Non sono riuscito a leggere: {nonLetti.join(", ")}. Quello che vedi sotto è incompleto, ricarica la pagina tra
          poco.
        </div>
      ) : null}

      {(editing ? [] : doppioni).map((d, i) => (
        <div className="cli-doppione" key={`${d.nome}-${i}`}>
          <p>
            Forse è la stessa persona di <Link href={clientHref(d.nome)}>{d.nome}</Link>
            {d.telefono ? ` (tel. ${d.telefono})` : ""}.
          </p>
          <button type="button" className="btn" disabled={busy != null} onClick={() => unisci(d.nome, client.nome)}>
            {busy === "unisci" ? "Un attimo…" : "Unisci a questa scheda"}
          </button>
        </div>
      ))}

      <div className="tabs cli-tabs" role="tablist" aria-label="Sezioni della scheda">
        {TABS.map((t) => (
          <button
            key={t}
            id={`cli-tab-${t}`}
            type="button"
            role="tab"
            aria-selected={tab === t}
            aria-controls="cli-tabpanel"
            tabIndex={tab === t ? 0 : -1}
            className={`tab ${tab === t ? "active" : ""}`}
            onClick={() => apriTab(t)}
            onKeyDown={(e) => handleTabKey(e, t)}
          >
            {TAB_LABEL[t]}
            {conteggi[t] ? <span className="tab-count">{conteggi[t]}</span> : null}
          </button>
        ))}
      </div>

      <div id="cli-tabpanel" role="tabpanel" aria-labelledby={`cli-tab-${tab}`}>
        {tab === "panoramica" ? (
          <>
            {!editing ? (
              <section className="panel">
                <h2>Situazione</h2>
                <ul className="cli-situazione">
                  <li>
                    <button type="button" onClick={() => apriTab("storico")}>
                      <b>{noleggi.length}</b> {noleggi.length === 1 ? "noleggio in corso" : "noleggi in corso"}
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => apriTab("commesse")}>
                      <b>{aperte.length}</b> {aperte.length === 1 ? "commessa aperta" : "commesse aperte"}
                      {avvisate ? <span className="cli-tenue">{avvisate} da ritirare</span> : null}
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => apriTab("fascicoli")}>
                      <b>{fascicoli.length}</b> {fascicoli.length === 1 ? "fascicolazione" : "fascicolazioni"}
                      {fascicoliAperti ? <span className="cli-tenue">{fascicoliAperti} da completare</span> : null}
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => apriTab("fidelity")}>
                      <b>{client.punti.toLocaleString("it-IT")}</b> {client.punti === 1 ? "punto" : "punti"} fidelity
                      {premioRaggiunto ? <span className="cli-ok">Premio raggiunto</span> : null}
                    </button>
                  </li>
                </ul>
                {noleggi.length + aperte.length > 0 ? (
                  <ul className="cli-voci">
                    {noleggi.map(rigaNoleggio)}
                    {aperte.map(rigaCommessa)}
                  </ul>
                ) : null}
              </section>
            ) : null}

            {!editing ? (
              <PrivacyCliente
                key={client.privacyFirmata ?? "manca"}
                nome={client.nome}
                stato={client}
                onChange={(p) => setClient((c) => ({ ...c, ...p }))}
                avviso="Il foglio da firmare esce insieme al prossimo contratto o alla prossima commessa. Quando il cliente l'ha firmato, segnalo qui."
              />
            ) : null}

            <section className="panel cli-anagrafica" ref={anagraficaRef}>
              <div className="cli-panel-head">
                <h2>Anagrafica</h2>
                {!editing ? (
                  <button className="btn" type="button" onClick={startEdit}>
                    <span className="btn-icon">
                      <IconModifica />
                    </span>{" "}
                    Modifica
                  </button>
                ) : null}
              </div>

              {!editing ? (
                <dl className="cli-dati">
                  <Dato label="Cognome e nome">
                    {client.cognome && client.nomeProprio ? `${client.cognome} ${client.nomeProprio}` : client.nome}
                  </Dato>
                  <Dato label="Codice fiscale">
                    {client.codiceFiscale}
                    {client.codiceFiscale && cfAvviso ? <span className="cli-avviso">{cfAvviso}</span> : null}
                  </Dato>
                  <Dato label="Nascita">
                    {[
                      client.dataNascita ? fmtDate(client.dataNascita) : null,
                      client.luogoNascita ? `a ${client.luogoNascita}` : null,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </Dato>
                  <Dato label="Telefono">{telefoni.join(" · ")}</Dato>
                  <Dato label="Email">{client.email}</Dato>
                  <Dato label="Indirizzo">{indirizzo}</Dato>
                </dl>
              ) : (
                <form onSubmit={handleSaveAnagrafica}>
                  <ClientFields form={form} onChange={changeForm} />
                  <Campo
                    label="Nome in elenco"
                    value={form.nome}
                    onChange={(nome) => setForm((f) => ({ ...f, nome }))}
                    maxLength={120}
                    required
                    avviso="È il nome che compare in elenco, sui noleggi e sulle commesse. Cambiandolo qui si aggiorna dappertutto."
                  />
                  {formError ? (
                    <div className="banner error cli-errore" role="alert">
                      <span>{formError}</span>
                      {conflitto ? (
                        <button
                          type="button"
                          className="btn"
                          disabled={busy != null}
                          onClick={() => unisci(client.nome, conflitto)}
                        >
                          È la stessa persona: unisci le schede
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="card-actions cli-salva">
                    <button className="btn primary" type="submit" disabled={busy != null}>
                      {busy === "salva" ? "Salvataggio…" : "Salva anagrafica"}
                    </button>
                    <button className="btn ghost" type="button" disabled={busy != null} onClick={cancelEdit}>
                      Annulla
                    </button>
                  </div>
                </form>
              )}
            </section>

            {!editing ? (
              <div className="danger-zone">
                {!confirmingDelete ? (
                  <button
                    className="btn danger"
                    type="button"
                    onClick={() => {
                      setDeleteConfirmText("");
                      setConfirmingDelete(true);
                    }}
                  >
                    Elimina cliente dall&apos;anagrafica
                  </button>
                ) : (
                  <form className="delete-confirm" onSubmit={handleDelete}>
                    <p className="cli-elimina-testo">
                      Si perdono indirizzo, contatti{client.punti ? `, ${plurale(client.punti, "punto", "punti")}` : ""}
                      {client.fidelity ? " e tessera" : ""}, senza poter annullare.
                      {collegati.length
                        ? ` ${collegati.join(", ")}: non vengono eliminati, ma restano senza anagrafica.`
                        : ""}
                      {doppioni.length ? " Se è un doppione, unisci le schede invece di eliminarla." : ""}
                    </p>
                    <label htmlFor="cli-elimina">
                      Per confermare scrivi <b>{client.nome}</b>
                    </label>
                    <div className="card-actions">
                      <input
                        id="cli-elimina"
                        className="input-inline"
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        autoComplete="off"
                        autoFocus
                      />
                      <button className="btn" type="button" onClick={() => setConfirmingDelete(false)} disabled={busy != null}>
                        Annulla
                      </button>
                      <button
                        className="btn danger"
                        type="submit"
                        disabled={busy != null || normalizeName(deleteConfirmText) !== normalizeName(client.nome)}
                      >
                        {busy === "elimina" ? "Eliminazione…" : "Elimina"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : null}
          </>
        ) : null}

        {tab === "storico" ? (
          <>
            {noleggi.length > 0 ? (
              <section className="panel">
                <h2>In corso</h2>
                <ul className="cli-voci">{noleggi.map(rigaNoleggio)}</ul>
              </section>
            ) : null}
            <section className="panel">
              <h2>Storico</h2>
              {history.length === 0 ? (
                <p className="cli-vuoto">Nessun noleggio registrato per questo cliente.</p>
              ) : (
                <ul className="cli-voci">
                  {history.map((e, i) => {
                    const contenuto = (
                      <>
                        <span className="cli-voce-testo">
                          <strong>{e.codice}</strong>
                          <span className="cli-voce-dettaglio">
                            {[e.ausilio, e.contratto ? `noleggio n. ${e.contratto}` : null].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="cli-voce-data">{fmtDate(e.data)}</span>
                        <span className={`pill ${EVENT_PILL[e.evento]}`}>{EVENT_LABEL[e.evento]}</span>
                      </>
                    );
                    return (
                      <li key={i}>
                        {e.contratto ? (
                          <Link
                            href={`/admin/registro?q=${encodeURIComponent(e.contratto)}`}
                            className="cli-voce"
                            prefetch={false}
                          >
                            {contenuto}
                          </Link>
                        ) : (
                          <div className="cli-voce">{contenuto}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        ) : null}

        {tab === "commesse" ? (
          <section className="panel">
            <h2>Commesse</h2>
            {commesse.length === 0 ? (
              <p className="cli-vuoto">Nessuna commessa registrata per questo cliente.</p>
            ) : (
              <ul className="cli-voci">{commesse.map(rigaCommessa)}</ul>
            )}
          </section>
        ) : null}

        {tab === "fascicoli" ? (
          <section className="panel">
            <h2>Fascicolazioni plantari</h2>
            {fascicoli.length === 0 ? (
              <p className="cli-vuoto">Nessuna fascicolazione plantare per questo cliente.</p>
            ) : (
              <ul className="cli-voci">
                {fascicoli.map((f) => (
                  <li key={f.numero}>
                    <Link href={`/admin/fascicoli/${encodeURIComponent(f.numero)}`} className="cli-voce" prefetch={false}>
                      <span className="cli-voce-testo">
                        <strong>{f.numero}</strong>
                        <span className="cli-voce-dettaglio">{f.tipoDispositivo}</span>
                      </span>
                      <span className="cli-voce-data">{fmtDate(f.dataCreazione)}</span>
                      <span className={`pill fascicolo-${f.stato}`}>{FASCICOLO_STATO_LABEL[f.stato]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {tab === "fidelity" ? (
          <section className="panel">
            <h2>Fidelity</h2>
            <div className="cli-fidelity">
              <p className="cli-saldo">
                <b>{client.punti.toLocaleString("it-IT")}</b> {client.punti === 1 ? "punto" : "punti"}
              </p>
              {premio ? (
                <p className={premioRaggiunto ? "cli-ok" : "cli-testo"}>
                  {premioRaggiunto
                    ? `Premio raggiunto: ${premio.euro.toFixed(2).replace(".", ",")} € ogni ${premio.punti.toLocaleString("it-IT")} punti`
                    : `Mancano ${(premio.punti - client.punti).toLocaleString("it-IT")} punti al premio da ${premio.euro.toFixed(2).replace(".", ",")} €`}
                </p>
              ) : null}
              {client.fidelity ? (
                <p className="cli-testo">Tessera n. {client.fidelity}</p>
              ) : (
                <div className="card-actions">
                  <button className="btn primary" type="button" disabled={busy != null} onClick={handleAssignTessera}>
                    {busy === "tessera" ? "Un attimo…" : "Rilascia tessera fedeltà"}
                  </button>
                </div>
              )}
            </div>
            <div className="cli-rettifica">
              <h3>Correggi il saldo a mano</h3>
              <p className="cli-testo">
                I punti delle commesse si aggiungono da soli al ritiro. Usa questo solo per le eccezioni.
              </p>
              <div className="card-actions">
                <input
                  className="input-inline"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  aria-label="Quanti punti"
                  placeholder="Quanti punti?"
                  value={puntiDelta}
                  onChange={(e) => setPuntiDelta(e.target.value.replace(/\D/g, ""))}
                />
                <button className="btn" type="button" disabled={busy != null || !puntiDelta} onClick={() => handleAdjustPunti(1)}>
                  Aggiungi
                </button>
                <button
                  className="btn"
                  type="button"
                  disabled={busy != null || !puntiDelta || client.punti === 0}
                  onClick={() => handleAdjustPunti(-1)}
                >
                  Togli
                </button>
              </div>
            </div>
          </section>
        ) : null}
      </div>

      <Toast message={toast} />
    </div>
  );
}
