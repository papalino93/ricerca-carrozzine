import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ClientRecord } from "@/lib/clients";
import { fmtEuro, puntiLabel } from "@/lib/fidelity-types";
import type { CompanySettings } from "@/lib/settings";
import { ACCENT, DocHeader, fmtDate, INK, INK_SOFT, LINE } from "./shared";

export interface FidelityModuleProps {
  settings: CompanySettings;
  /** Cliente già iscritto: i suoi dati escono già scritti e resta solo da
   * firmare. Senza, il modulo è in bianco. I consensi privacy restano
   * SEMPRE da barrare a mano: li esprime il cliente, non il gestionale. */
  cliente?: ClientRecord | null;
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 34,
    paddingHorizontal: 42,
    paddingBottom: 40,
    fontSize: 10,
    color: INK,
    fontFamily: "Helvetica",
  },
  testata: { marginBottom: 14 },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 4,
  },
  titleBlock: { flex: 1, marginRight: 20 },
  title: { fontSize: 16, fontWeight: 700, color: INK },
  subtitle: { fontSize: 9, color: INK_SOFT, marginTop: 4 },
  tessera: {
    width: 128,
    borderWidth: 1,
    borderColor: ACCENT,
    borderRadius: 4,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  tesseraValue: { fontSize: 12, fontWeight: 700, color: INK, height: 15, marginTop: 3 },
  accentBar: { height: 2.5, backgroundColor: ACCENT, borderRadius: 2, marginTop: 10, marginBottom: 2 },
  sectionLabel: { fontSize: 9.5, fontWeight: 700, color: ACCENT, marginBottom: 5, marginTop: 11 },
  grid: { borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  gridRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  gridRowLast: { borderBottomWidth: 0 },
  // Altezza minima pensata per scriverci a penna; cresce da sola se un
  // indirizzo lungo va a capo.
  fieldBox: {
    minHeight: 33,
    paddingTop: 5,
    paddingBottom: 4,
    paddingHorizontal: 8,
    borderRightWidth: 1,
    borderRightColor: LINE,
  },
  fieldBoxLast: { borderRightWidth: 0 },
  fieldLabel: { fontSize: 7.5, color: INK_SOFT },
  fieldValue: { fontSize: 10, fontWeight: 700, color: INK, marginTop: 3 },
  bodyText: { fontSize: 7.8, color: INK, lineHeight: 1.38 },
  consentRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 7,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 4,
  },
  consentText: { fontSize: 8.1, color: INK, flex: 1, marginRight: 12 },
  choice: { flexDirection: "row", alignItems: "center", marginLeft: 12 },
  // Quadratini disegnati: il carattere "☐" non esiste in Helvetica e in
  // stampa spariva, lasciando il cliente senza una casella da barrare.
  checkBox: { width: 10, height: 10, borderWidth: 1, borderColor: INK, marginRight: 5 },
  choiceText: { fontSize: 8.5, color: INK },
  signatureRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 40 },
  signatureBlock: { width: "45%", borderTopWidth: 1, borderTopColor: INK, paddingTop: 4 },
  signatureLabel: { fontSize: 8.5, color: INK_SOFT, textAlign: "center" },
  footer: { position: "absolute", bottom: 18, left: 42, right: 42, fontSize: 7, color: INK_SOFT, textAlign: "right" },
});

interface Campo {
  label: string;
  value?: string | null;
  flex?: number;
}

function Riga({ campi, ultima = false }: { campi: Campo[]; ultima?: boolean }) {
  return (
    <View style={ultima ? [styles.gridRow, styles.gridRowLast] : styles.gridRow} wrap={false}>
      {campi.map((c, i) => (
        <View
          key={c.label}
          style={[styles.fieldBox, { flex: c.flex ?? 1 }, ...(i === campi.length - 1 ? [styles.fieldBoxLast] : [])]}
        >
          <Text style={styles.fieldLabel}>{c.label}</Text>
          {c.value ? <Text style={styles.fieldValue}>{c.value}</Text> : null}
        </View>
      ))}
    </View>
  );
}

function Consenso({ testo }: { testo: string }) {
  return (
    <View style={styles.consentRow} wrap={false}>
      <Text style={styles.consentText}>{testo}</Text>
      {["Do il consenso", "Nego il consenso"].map((scelta) => (
        <View key={scelta} style={styles.choice}>
          <View style={styles.checkBox} />
          <Text style={styles.choiceText}>{scelta}</Text>
        </View>
      ))}
    </View>
  );
}

/** Cognome e nome nelle due caselle, quando si sa dove finisce l'uno e
 * comincia l'altro; altrimenti il nome intero in una casella sola, che è
 * meglio di un "DE" nella casella del cognome. */
function campiNome(cliente: ClientRecord | null | undefined): Campo[] {
  if (!cliente) return [{ label: "Cognome" }, { label: "Nome" }];
  if (cliente.cognome && cliente.nomeProprio) {
    return [
      { label: "Cognome", value: cliente.cognome },
      { label: "Nome", value: cliente.nomeProprio },
    ];
  }
  return [{ label: "Cognome e nome", value: cliente.nome }];
}

export function FidelityModule({ settings, cliente }: FidelityModuleProps) {
  const regole = [
    `${puntiLabel(settings.puntiPerEuro)} per ogni euro speso`,
    ...(settings.sogliaPremioPunti > 0
      ? [`premio a ${puntiLabel(settings.sogliaPremioPunti)}: ${fmtEuro(settings.sogliaPremioEuro)}`]
      : []),
  ].join(", ");

  return (
    <Document title="Modulo di adesione alla carta fedeltà" language="it">
      <Page size="A4" style={styles.page}>
        <View style={styles.testata} fixed>
          <DocHeader settings={settings} />
        </View>

        <View style={styles.titleRow}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>Modulo di adesione alla carta fedeltà</Text>
            <Text style={styles.subtitle}>{regole}</Text>
          </View>
          <View style={styles.tessera}>
            <Text style={styles.fieldLabel}>Tessera n.</Text>
            <Text style={styles.tesseraValue}>{cliente?.fidelity ?? ""}</Text>
          </View>
        </View>
        <View style={styles.accentBar} />

        <Text style={styles.sectionLabel}>Dati del cliente</Text>
        <View style={styles.grid}>
          <Riga campi={campiNome(cliente)} />
          <Riga
            campi={[
              { label: "Data di nascita", value: cliente?.dataNascita ? fmtDate(cliente.dataNascita) : null },
              { label: "Luogo di nascita", value: cliente?.luogoNascita },
            ]}
          />
          <Riga campi={[{ label: "Indirizzo", value: cliente?.indirizzo }]} />
          <Riga
            campi={[
              { label: "CAP", value: cliente?.cap },
              { label: "Località", value: cliente?.localita, flex: 3 },
              { label: "Provincia", value: cliente?.provincia },
            ]}
          />
          <Riga
            campi={[
              { label: "Telefono", value: cliente?.telefono },
              { label: "Cellulare", value: cliente?.cellulare },
            ]}
          />
          <Riga campi={[{ label: "Email", value: cliente?.email }]} ultima />
        </View>

        <Text style={styles.sectionLabel} minPresenceAhead={30}>
          Regolamento
        </Text>
        <Text style={styles.bodyText}>{settings.regolamentoFedelta}</Text>

        <Text style={styles.sectionLabel} minPresenceAhead={30}>
          Informativa privacy
        </Text>
        <Text style={styles.bodyText}>{settings.informativaPrivacyFedelta}</Text>

        {/* Consensi e firma sempre insieme: se i testi si allungano e serve
            un secondo foglio, la firma non resta da sola lontana da ciò che
            si sta firmando. */}
        <View wrap={false}>
          <Text style={styles.sectionLabel}>Consensi facoltativi</Text>
          <Consenso testo="Presto il mio consenso alle attività di marketing diretto (es. invio di promozioni)" />
          <Consenso testo="Presto il mio consenso alle attività di profilazione (es. analisi delle abitudini d'acquisto)" />

          <View style={styles.signatureRow}>
            <View style={styles.signatureBlock}>
              <Text style={styles.signatureLabel}>Luogo e data</Text>
            </View>
            <View style={styles.signatureBlock}>
              <Text style={styles.signatureLabel}>Firma leggibile del cliente</Text>
            </View>
          </View>
        </View>

        <Text
          style={styles.footer}
          fixed
          render={({ pageNumber, totalPages }) => (totalPages > 1 ? `Pagina ${pageNumber} di ${totalPages}` : "")}
        />
      </Page>
    </Document>
  );
}
