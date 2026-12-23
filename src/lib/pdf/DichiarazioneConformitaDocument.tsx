import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { CompanySettings } from "@/lib/settings";
import type { ClientRecord } from "@/lib/clients";
import type { FascicoloRecord } from "@/lib/fascicoli-types";
import { ATTESTAZIONE_FABBRICANTE, DICHIARAZIONE_CONFORMITA_TESTO, NOTE_INFORMATIVE_USO } from "@/lib/fascicoli-testi";
import { DocFooter, DocHeader, DocTitleBlock, Field, FieldLast, fmtDate, Paragrafo, RigaFirma, sharedStyles } from "./shared";

export interface DichiarazioneConformitaDocumentProps {
  settings: CompanySettings;
  cliente: ClientRecord;
  fascicolo: FascicoloRecord;
}

/**
 * Documento consegnato al momento della consegna del plantare: dichiarazione
 * di conformità del prodotto (con i riferimenti del tecnico sanitario, sulla
 * stessa pagina i dati identificativi del cliente), il libretto d'uso
 * (note informative/istruzioni/garanzia) e — se la fornitura è autorizzata
 * da ASL/SSN — la comunicazione di avvenuta consegna da far firmare per
 * ricevuta.
 */
export function DichiarazioneConformitaDocument({ settings, cliente, fascicolo }: DichiarazioneConformitaDocumentProps) {
  const c = fascicolo.contenuto;
  const cognome = cliente.cognome || cliente.nome;
  const nomeProprio = cliente.nomeProprio || "";
  const footerLeft = `Fascicolazione ${fascicolo.numero} · ${cliente.nome}`;

  return (
    <Document>
      <Page size="A4" style={sharedStyles.page}>
        <DocHeader settings={settings} />
        <DocFooter left={footerLeft} />

        <DocTitleBlock title="Dichiarazione di conformità e consegna" fascicoloNumero={fascicolo.numero} />

        <Text style={sharedStyles.sectionLabel}>Dati cliente</Text>
        <View style={sharedStyles.table}>
          {/* Molti clienti sono registrati con nome e cognome in un campo
              solo: lì una riga "Nome —" sembrerebbe un dato dimenticato. */}
          {nomeProprio ? (
            <>
              <Field label="Cognome" value={cognome} />
              <Field label="Nome" value={nomeProprio} />
            </>
          ) : (
            <Field label="Nome e cognome" value={cliente.nome} />
          )}
          <FieldLast label="Codice fiscale" value={cliente.codiceFiscale || "—"} />
        </View>

        {/* La dichiarazione qui sotto parla del "prodotto sopra indicato": senza
            questa tabella non era indicato da nessuna parte. */}
        <Text style={sharedStyles.sectionLabel}>Dispositivo</Text>
        <View style={sharedStyles.table}>
          <Field label="Dispositivo" value={`${fascicolo.tipoDispositivo} (${c.prescrizione.quantita})`} />
          <FieldLast label="Matricola" value={c.produzione.matricola || "—"} />
        </View>

        <Text style={sharedStyles.sectionLabel}>Dichiarazione di conformità — Regolamento (UE) 2017/745</Text>
        <Text style={sharedStyles.para}>{DICHIARAZIONE_CONFORMITA_TESTO}</Text>
        <Text style={[sharedStyles.para, { marginTop: 6 }]}>
          {ATTESTAZIONE_FABBRICANTE.tecnico}
          {"\n"}
          {ATTESTAZIONE_FABBRICANTE.fabbricante}
        </Text>
        <RigaFirma
          dicitura="Firma della direzione"
          data={`Scandicci, ${fmtDate(c.consegna.dataConsegnaPrevista || c.prescrizione.dataOrdine)}`}
          firma={settings.firmaDirezioneUrl}
        />
        {c.consegna.dataFollowUp ? (
          <Text style={[sharedStyles.para, { marginTop: 4 }]}>
            Prossimo controllo: {fmtDate(c.consegna.dataFollowUp)}
          </Text>
        ) : null}

        <View>
          <Text style={sharedStyles.sectionLabel}>Note informative, istruzioni per l&apos;uso e garanzia</Text>
          <Paragrafo titolo="1 — Descrizione" testo={NOTE_INFORMATIVE_USO.descrizione} />
          <Paragrafo titolo="2 — Indicazioni d'uso" testo={NOTE_INFORMATIVE_USO.indicazioniUso} />
          <Paragrafo titolo="3 — Come si usano" testo={NOTE_INFORMATIVE_USO.comeSiUsano} />
          <Paragrafo titolo="4 — Controindicazioni" testo={NOTE_INFORMATIVE_USO.controindicazioni} />
          <Paragrafo titolo="5 — Manutenzione e conservazione" testo={NOTE_INFORMATIVE_USO.manutenzione} />
          <Paragrafo titolo="6 — Garanzia" testo={NOTE_INFORMATIVE_USO.garanzia} />
        </View>

        {c.prescrizione.praticaAsl ? (
          <View wrap={false}>
            <Text style={sharedStyles.sectionLabel}>Comunicazione di avvenuta consegna</Text>
            <Text style={sharedStyles.para}>
              Con la presente si comunica che in data odierna è stato consegnato alla/al Sig.ra/Sig.{" "}
              {[nomeProprio, cognome].filter(Boolean).join(" ") || cliente.nome}
              {c.consegna.comunicazioneAslDestinatario ? `, per conto di ${c.consegna.comunicazioneAslDestinatario},` : ""} il
              materiale autorizzato
              {c.prescrizione.autorizzazioneAslNumero ? ` con pratica n. ${c.prescrizione.autorizzazioneAslNumero}` : ""}.
            </Text>
            <RigaFirma dicitura="Firma per ricevuta" data={`Data ${fmtDate(c.consegna.dataConsegnaPrevista)}`} />
          </View>
        ) : null}
      </Page>
    </Document>
  );
}
