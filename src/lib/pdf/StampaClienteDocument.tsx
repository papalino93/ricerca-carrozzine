import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { CompanySettings } from "@/lib/settings";
import type { ClientRecord } from "@/lib/clients";
import type { FascicoloRecord } from "@/lib/fascicoli-types";
import { FASCICOLO_STATO_LABEL } from "@/lib/fascicoli-types";
import { CONDIZIONI_GENERALI_FORNITURA, INFORMATIVA_PRIVACY_FASCICOLO } from "@/lib/fascicoli-testi";
import { pdfText } from "./pdf-text";
import { Check, DocFooter, DocHeader, DocTitleBlock, Field, FieldLast, fmtDate, fmtEuro, INK, sharedStyles } from "./shared";

/** Spazio per scrivere SOPRA la riga (nome a penna, o data già compilata). */
const signSpace = {
  height: 40,
  borderBottomWidth: 1,
  borderBottomColor: INK,
  marginBottom: 5,
  justifyContent: "flex-end",
} as const;

export interface StampaClienteDocumentProps {
  settings: CompanySettings;
  cliente: ClientRecord;
  fascicolo: FascicoloRecord;
}

/**
 * Stampa cliente — primo appuntamento: quello che si consegna e fa firmare
 * al cliente il giorno della misurazione/ordine. Niente dati clinici
 * dettagliati (anamnesi, esame del piede, scheda di produzione interna):
 * solo anagrafica, prezzo, tempistiche, e i due testi che il cliente deve
 * poter leggere e firmare (privacy, condizioni di fornitura). Per tutto il
 * resto vedi la stampa interna completa.
 */
export function StampaClienteDocument({ settings, cliente, fascicolo }: StampaClienteDocumentProps) {
  const c = fascicolo.contenuto;
  // cliente.nome è già il nome completo: aggiungerci il cognome lo ripeteva
  // ("Rossi Mario Rossi") quando in anagrafica manca solo il nome proprio.
  const nomeCompleto =
    cliente.nomeProprio && cliente.cognome ? `${cliente.nomeProprio} ${cliente.cognome}` : cliente.nome;
  const indirizzoCompleto = [cliente.indirizzo, [cliente.cap, cliente.localita, cliente.provincia].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(", ");
  const telefono = [cliente.telefono, cliente.cellulare].filter(Boolean).join(" · ");
  const footerLeft = `Fascicolazione ${fascicolo.numero} · ${pdfText(cliente.nome)}`;
  // Senza numero non si stampa nulla: né la riga né un trattino al suo posto.
  const haPraticaAsl = c.prescrizione.praticaAsl && Boolean(c.prescrizione.autorizzazioneAslNumero?.trim());
  const haPrescrizioneMedica = c.prescrizione.richiestaMedica;

  return (
    <Document>
      <Page size="A4" style={sharedStyles.page}>
        <DocHeader settings={settings} />
        {/* Stacco ripetuto su ogni pagina: dalla seconda in poi il testo
            ripartiva attaccato ai recapiti dell'intestazione. */}
        <View fixed style={{ height: 12 }} />
        <DocFooter left={footerLeft} />

        <DocTitleBlock
          title="Fascicolazione plantare — primo appuntamento"
          fascicoloNumero={fascicolo.numero}
          stato={FASCICOLO_STATO_LABEL[fascicolo.stato]}
        />

        <Text style={sharedStyles.sectionLabel}>Dati cliente</Text>
        <View style={sharedStyles.table}>
          <Field label="Nome e cognome" value={pdfText(nomeCompleto)} />
          <Field label="Codice fiscale" value={cliente.codiceFiscale || "—"} />
          <Field label="Residente in" value={pdfText(indirizzoCompleto) || "—"} />
          <FieldLast label="Recapiti" value={telefono || "—"} />
        </View>

        <Text style={sharedStyles.sectionLabel}>Materiale, prezzo e tempistiche</Text>
        <View style={sharedStyles.table}>
          <Field label="Materiale richiesto" value={pdfText(`${c.prescrizione.quantita} — ${c.prescrizione.descrizioneMateriale}`)} />
          <Field label="Importo (IVA inclusa)" value={fmtEuro(c.prescrizione.importo)} />
          <FieldLast label="Data di consegna prevista" value={fmtDate(c.consegna.dataConsegnaPrevista)} />
        </View>

        {haPraticaAsl || haPrescrizioneMedica ? (
          <>
            <Text style={sharedStyles.sectionLabel}>Prescrizione e pratica ASL/SSN</Text>
            <View style={sharedStyles.table}>
              {haPrescrizioneMedica && haPraticaAsl ? (
                <Field
                  label="Prescrizione medica"
                  value={`${pdfText(c.prescrizione.medicoPrescrittore) || "—"} — ${fmtDate(c.prescrizione.dataPrescrizione)}`}
                />
              ) : null}
              {haPrescrizioneMedica && !haPraticaAsl ? (
                <FieldLast
                  label="Prescrizione medica"
                  value={`${pdfText(c.prescrizione.medicoPrescrittore) || "—"} — ${fmtDate(c.prescrizione.dataPrescrizione)}`}
                />
              ) : null}
              {haPraticaAsl ? <FieldLast label="Numero pratica ASL/SSN" value={pdfText(c.prescrizione.autorizzazioneAslNumero)} /> : null}
            </View>
          </>
        ) : null}

        <View>
          <Text style={sharedStyles.sectionLabel}>Informativa privacy e consenso al trattamento dati</Text>
          <Text style={sharedStyles.para}>{INFORMATIVA_PRIVACY_FASCICOLO}</Text>
          {/* Consensi e firma sempre sulla stessa pagina: una firma separata
              dalle caselle a cui si riferisce non dimostra nulla. */}
          <View wrap={false}>
            <Check checked={c.consensi.consensoTrattamentoDati} label="Acconsento al trattamento dei miei dati personali e particolari alle condizioni previste nell'informativa" />
            <Check checked={c.consensi.presaVisioneInformativa} label="Presa visione dell'informativa privacy" />
            <Check checked={c.consensi.consensoDocumentazione} label="Consenso alla documentazione tecnica del dispositivo" />
            <View style={[sharedStyles.signatureRow, { marginTop: 14 }]}>
              <View style={sharedStyles.signatureBlock}>
                <View style={signSpace} />
                <Text style={sharedStyles.signatureLabel}>Firma del cliente</Text>
              </View>
              <View style={sharedStyles.signatureBlock}>
                <View style={signSpace}>
                  {c.consensi.dataConsenso ? (
                    <Text style={[sharedStyles.metaValue, { textAlign: "center", marginBottom: 4 }]}>
                      {fmtDate(c.consensi.dataConsenso)}
                    </Text>
                  ) : null}
                </View>
                <Text style={sharedStyles.signatureLabel}>Data</Text>
              </View>
            </View>
          </View>
        </View>

        <View>
          <Text style={sharedStyles.sectionLabel}>Condizioni generali di fornitura</Text>
          <Text style={sharedStyles.para}>{CONDIZIONI_GENERALI_FORNITURA}</Text>
        </View>
      </Page>
    </Document>
  );
}
