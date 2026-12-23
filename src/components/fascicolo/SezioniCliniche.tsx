"use client";

// Privacy, anamnesi ed esame del piede: le sezioni che si compilano davanti
// al cliente, spesso da tablet.

import { useRef } from "react";
import { todayIso } from "@/lib/dates";
import { emptyEsamePiede, type EsamePiedeLato, type FascicoloRecord } from "@/lib/fascicoli-types";
import { useConfirm } from "../ConfirmDialog";
import { CampoData, CampoNote, CampoNumero, CampoTesto, Gruppo, Scelta, SceltaDita, SceltaMultipla, Spunta } from "./campi";
import type { EditorFascicolo } from "./useFascicolo";

export type DataSincronizzata = "dataOrdine" | "dataConsenso" | "dataInizioLavori" | "dataPrimoAppuntamento";

/**
 * Data ordine, consenso, inizio lavori e 1° appuntamento coincidono quasi
 * sempre: la prima compilata si ripropone in quelle ancora vuote. Restano
 * indipendenti la data di prescrizione medica (arriva spesso in un giorno
 * diverso) e le date rivolte in avanti.
 */
export function conDataSincronizzata(f: FascicoloRecord, campo: DataSincronizzata, valore: string | null): FascicoloRecord {
  const { prescrizione, consensi, produzione, consegna } = f.contenuto;
  const scegli = (nome: DataSincronizzata, attuale: string | null) => (nome === campo ? valore : attuale || valore);
  return {
    ...f,
    contenuto: {
      ...f.contenuto,
      prescrizione: { ...prescrizione, dataOrdine: scegli("dataOrdine", prescrizione.dataOrdine) },
      consensi: { ...consensi, dataConsenso: scegli("dataConsenso", consensi.dataConsenso) },
      produzione: { ...produzione, dataInizioLavori: scegli("dataInizioLavori", produzione.dataInizioLavori) },
      consegna: { ...consegna, dataPrimoAppuntamento: scegli("dataPrimoAppuntamento", consegna.dataPrimoAppuntamento) },
    },
  };
}

export function SezionePrivacy({ editor }: { editor: EditorFascicolo }) {
  const { fascicolo, modifica } = editor;
  const c = fascicolo.contenuto.consensi;

  function segna(patch: Partial<typeof c>) {
    modifica((f) => {
      const next = { ...f, contenuto: { ...f.contenuto, consensi: { ...f.contenuto.consensi, ...patch } } };
      const serveData = patch.consensoTrattamentoDati && !f.contenuto.consensi.dataConsenso;
      return serveData ? conDataSincronizzata(next, "dataConsenso", todayIso()) : next;
    });
  }
  const tutti = c.consensoTrattamentoDati && c.presaVisioneInformativa && c.consensoDocumentazione;

  return (
    <Gruppo
      titolo="Consensi del cliente"
      azioni={
        tutti ? null : (
          <button
            type="button"
            className="fe-rapido"
            onClick={() => segna({ consensoTrattamentoDati: true, presaVisioneInformativa: true, consensoDocumentazione: true })}
          >
            Segna tutti e tre
          </button>
        )
      }
    >
      <Spunta
        checked={c.consensoTrattamentoDati}
        label="Consenso al trattamento dei dati personali e particolari"
        onChange={(v) => segna({ consensoTrattamentoDati: v })}
      />
      <Spunta
        checked={c.presaVisioneInformativa}
        label="Presa visione dell'informativa privacy"
        onChange={(v) => segna({ presaVisioneInformativa: v })}
      />
      <Spunta
        checked={c.consensoDocumentazione}
        label="Consenso relativo alla documentazione tecnica del dispositivo"
        onChange={(v) => segna({ consensoDocumentazione: v })}
      />
      <div className="form-grid" style={{ marginTop: 14 }}>
        <CampoData
          label="Data consenso"
          value={c.dataConsenso}
          onChange={(v) => modifica((f) => conDataSincronizzata(f, "dataConsenso", v))}
        />
      </div>
      <p className="hint">
        Il cliente firma su carta: stampa &quot;Primo appuntamento&quot; dal menu Stampa, contiene informativa e condizioni.
      </p>
    </Gruppo>
  );
}

export function SezioneAnamnesi({ editor }: { editor: EditorFascicolo }) {
  const { fascicolo, modificaSezione } = editor;
  const a = fascicolo.contenuto.anamnesi;
  const allergiePrima = useRef<string | null>(null);

  return (
    <>
      <Gruppo titolo="Misure">
        <div className="form-grid">
          <CampoNumero campo="altezzaCm" label="Altezza" unita="cm" value={a.altezzaCm} onChange={(v) => modificaSezione("anamnesi", { altezzaCm: v })} />
          <CampoNumero campo="pesoKg" label="Peso" unita="kg" value={a.pesoKg} onChange={(v) => modificaSezione("anamnesi", { pesoKg: v })} />
        </div>
      </Gruppo>
      <Gruppo titolo="Patologie">
        <CampoNote
          label="Patologia correlata al dispositivo"
          value={a.patologiaCorrelata}
          onChange={(v) => modificaSezione("anamnesi", { patologiaCorrelata: v })}
        />
        <CampoNote label="Altre patologie" value={a.altrePatologie} onChange={(v) => modificaSezione("anamnesi", { altrePatologie: v })} />
      </Gruppo>
      <Gruppo titolo="Allergie">
        <Spunta
          checked={a.nessunaAllergia}
          label="Dichiara di non avere allergie"
          onChange={(v) => {
            // Le allergie già scritte si mettono da parte: una spunta
            // sfiorata per sbaglio non deve cancellarle.
            if (v) allergiePrima.current = a.allergie;
            modificaSezione("anamnesi", { nessunaAllergia: v, allergie: v ? null : allergiePrima.current });
          }}
        />
        {!a.nessunaAllergia ? (
          <CampoNote
            label="Quali allergie"
            value={a.allergie}
            placeholder="Es. lattice, nichel, colle…"
            onChange={(v) => modificaSezione("anamnesi", { allergie: v })}
          />
        ) : null}
      </Gruppo>
    </>
  );
}

const LATI = ["sinistro", "destro"] as const;

function vuoto(l: EsamePiedeLato): boolean {
  return JSON.stringify(l) === JSON.stringify({ ...l, ...emptyEsamePiede().sinistro });
}

export function SezioneEsamePiede({ editor }: { editor: EditorFascicolo }) {
  const { fascicolo, modificaSezione } = editor;
  const confirm = useConfirm();
  const e = fascicolo.contenuto.esamePiede;
  const uso = e.destinazioneUso;
  const calzatura = e.calzaturaCollegamento;

  const setLato = (lato: "sinistro" | "destro", patch: (prev: EsamePiedeLato) => Partial<EsamePiedeLato>) =>
    modificaSezione("esamePiede", (prev) => ({ [lato]: { ...prev[lato], ...patch(prev[lato]) } }));
  const setUso = (patch: Partial<typeof uso>) =>
    modificaSezione("esamePiede", (prev) => ({ destinazioneUso: { ...prev.destinazioneUso, ...patch } }));
  const setCalzatura = (patch: Partial<typeof calzatura>) =>
    modificaSezione("esamePiede", (prev) => ({ calzaturaCollegamento: { ...prev.calzaturaCollegamento, ...patch } }));
  const conDito = (elenco: number[], n: number, attivo: boolean) =>
    (attivo ? [...elenco.filter((x) => x !== n), n] : elenco.filter((x) => x !== n)).sort((a, b) => a - b);

  async function copia(da: "sinistro" | "destro", a: "sinistro" | "destro") {
    if (!vuoto(e[a])) {
      const ok = await confirm({
        title: `Copiare sul piede ${a}?`,
        description: `I rilievi già segnati sul piede ${a} vengono sostituiti con quelli del piede ${da}.`,
        confirmLabel: "Copia",
      });
      if (!ok) return;
    }
    modificaSezione("esamePiede", (prev) => ({ [a]: structuredClone(prev[da]) }));
  }

  return (
    <>
      <Gruppo titolo="Visita">
        <CampoNote label="Motivo della visita" value={e.motivoVisita} onChange={(v) => modificaSezione("esamePiede", { motivoVisita: v })} />
        <div className="form-grid">
          <CampoTesto
            label="Numero di scarpa"
            value={e.numeroPiede}
            placeholder="Es. 42 o 42,5"
            onChange={(v) => modificaSezione("esamePiede", { numeroPiede: v })}
          />
        </div>
        <CampoNote label="Note" value={e.note} onChange={(v) => modificaSezione("esamePiede", { note: v })} />
      </Gruppo>

      <div className="fe-piedi">
        {LATI.map((lato) => {
          const l = e[lato];
          const altro = lato === "sinistro" ? "destro" : "sinistro";
          return (
            <Gruppo
              key={lato}
              titolo={`Piede ${lato}`}
              azioni={
                vuoto(e[altro]) ? null : (
                  <button type="button" className="fe-rapido" onClick={() => copia(altro, lato)}>
                    Copia dal {altro}
                  </button>
                )
              }
            >
              <Scelta
                label="Piede piatto"
                value={l.piedePiatto}
                options={[
                  { key: "riducibile", label: "Riducibile" },
                  { key: "irriducibile", label: "Irriducibile" },
                ]}
                onChange={(v) => setLato(lato, () => ({ piedePiatto: v }))}
              />
              <Scelta
                label="Piede cavo"
                value={l.piedeCavo}
                options={[
                  { key: "anteriore", label: "Anteriore" },
                  { key: "posteriore", label: "Posteriore" },
                ]}
                onChange={(v) => setLato(lato, () => ({ piedeCavo: v }))}
              />
              <Scelta
                label="Pronazione"
                value={l.pronazione}
                options={[
                  { key: "avampiede", label: "Avampiede" },
                  { key: "retropiede", label: "Retropiede" },
                ]}
                onChange={(v) => setLato(lato, () => ({ pronazione: v }))}
              />
              <Scelta
                label="Alluce"
                value={l.alluce}
                options={[
                  { key: "valgo", label: "Valgo" },
                  { key: "varo", label: "Varo" },
                ]}
                onChange={(v) => setLato(lato, () => ({ alluce: v }))}
              />
              <SceltaDita
                label="Dita a griffe"
                value={l.ditaAGriffe}
                onChange={(n, attivo) => setLato(lato, (p) => ({ ditaAGriffe: conDito(p.ditaAGriffe, n, attivo) }))}
              />
              <SceltaDita
                label="Sovraccarico teste metatarsali"
                value={l.sovraccaricoMetatarsali}
                onChange={(n, attivo) =>
                  setLato(lato, (p) => ({ sovraccaricoMetatarsali: conDito(p.sovraccaricoMetatarsali, n, attivo) }))
                }
              />
              <SceltaMultipla
                label="Tallone"
                options={[
                  {
                    label: "Talalgie",
                    checked: l.tallone.talalgie,
                    onChange: (v) => setLato(lato, (p) => ({ tallone: { ...p.tallone, talalgie: v } })),
                  },
                  {
                    label: "Spina calcaneare",
                    checked: l.tallone.spinaCalcaneare,
                    onChange: (v) => setLato(lato, (p) => ({ tallone: { ...p.tallone, spinaCalcaneare: v } })),
                  },
                ]}
              />
              <Scelta
                label="Ginocchio"
                value={l.ginocchio}
                options={[
                  { key: "valgo", label: "Valgo" },
                  { key: "varo", label: "Varo" },
                ]}
                onChange={(v) => setLato(lato, () => ({ ginocchio: v }))}
              />
              <SceltaMultipla
                label="Tibia"
                options={[{ label: "Vara", checked: l.tibiaVara, onChange: (v) => setLato(lato, () => ({ tibiaVara: v })) }]}
              />
              <SceltaMultipla
                label="Ulcerazioni"
                options={(["dorsali", "plantari", "calcaneari"] as const).map((k) => ({
                  label: k[0].toUpperCase() + k.slice(1),
                  checked: l.ulcerazioni[k],
                  onChange: (v) => setLato(lato, (p) => ({ ulcerazioni: { ...p.ulcerazioni, [k]: v } })),
                }))}
              />
              <CampoTesto label="Traumi" value={l.traumi} onChange={(v) => setLato(lato, () => ({ traumi: v }))} />
            </Gruppo>
          );
        })}
      </div>

      <Gruppo titolo="Destinazione d'uso">
        <div className="form-grid">
          <CampoTesto label="Attività lavorativa" value={uso.attivitaLavorativa} onChange={(v) => setUso({ attivitaLavorativa: v })} />
          <CampoTesto label="Attività sportiva" value={uso.attivitaSportiva} onChange={(v) => setUso({ attivitaSportiva: v })} />
          <CampoTesto label="Tempo libero" value={uso.attivitaTempoLibero} onChange={(v) => setUso({ attivitaTempoLibero: v })} />
        </div>
        <SceltaMultipla
          label="Calzatura di collegamento"
          options={[
            { label: "Ciabatta predisposta", checked: calzatura.ciabattaPredisposta, onChange: (v) => setCalzatura({ ciabattaPredisposta: v }) },
            { label: "Scarpa predisposta", checked: calzatura.scarpaPredisposta, onChange: (v) => setCalzatura({ scarpaPredisposta: v }) },
            { label: "Antinfortunistica", checked: calzatura.antinfortunistica, onChange: (v) => setCalzatura({ antinfortunistica: v }) },
            { label: "Scarpa da ginnastica", checked: calzatura.scarpaGinnastica, onChange: (v) => setCalzatura({ scarpaGinnastica: v }) },
          ]}
        />
      </Gruppo>
    </>
  );
}
