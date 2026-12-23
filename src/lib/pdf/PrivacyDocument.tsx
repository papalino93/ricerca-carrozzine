import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ClientRecord } from "@/lib/clients";
import { indirizzoCompleto } from "@/lib/client-names";
import type { CompanySettings } from "@/lib/settings";
import { pdfText } from "./pdf-text";
import { DocHeader, fmtDate, INK, INK_SOFT, LINE, sharedStyles } from "./shared";

const styles = StyleSheet.create({
  page: { paddingHorizontal: 44, paddingTop: 36, paddingBottom: 40, fontSize: 9, color: INK, fontFamily: "Helvetica" },
  griglia: { borderWidth: 1, borderColor: LINE, borderRadius: 4, marginBottom: 10 },
  riga: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  ultima: { flexDirection: "row" },
  casella: { flex: 1, paddingHorizontal: 7, paddingVertical: 4 },
  etichetta: { fontSize: 7, color: INK_SOFT, marginBottom: 2 },
  valore: { fontSize: 9.5, fontWeight: 700, minHeight: 13 },
  testo: { fontSize: 8, lineHeight: 1.4, marginBottom: 4 },
  consenso: {
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: LINE,
    paddingVertical: 6,
  },
  consensoTesto: { flex: 1, fontSize: 8.5, lineHeight: 1.35, paddingRight: 12 },
  scelta: { flexDirection: "row", alignItems: "center", width: 34 },
  quadrato: { width: 11, height: 11, borderWidth: 1, borderColor: INK, marginRight: 4 },
  firme: { flexDirection: "row", justifyContent: "space-between", marginTop: 34 },
  linea: { borderTopWidth: 1, borderTopColor: INK, paddingTop: 4, textAlign: "center", fontSize: 8, color: INK_SOFT },
  piede: { position: "absolute", bottom: 20, left: 44, right: 44, fontSize: 7, color: INK_SOFT },
});

export const CONSENSI = [
  "Ho letto l'informativa e acconsento al trattamento dei miei dati, compresi quelli che possono rivelare lo stato di salute.",
  "Facoltativo: acconsento a ricevere su WhatsApp le comunicazioni che mi riguardano (arrivo di una commessa, scadenza di un noleggio, promemoria per i plantari).",
];

function Caselle({ celle, ultima }: { celle: [string, string | null | undefined][]; ultima?: boolean }) {
  return (
    <View style={ultima ? styles.ultima : styles.riga}>
      {celle.map(([etichetta, valore]) => (
        <View key={etichetta} style={styles.casella}>
          <Text style={styles.etichetta}>{etichetta}</Text>
          <Text style={styles.valore}>{pdfText(valore) || " "}</Text>
        </View>
      ))}
    </View>
  );
}

/** Quello che il documento sa della privacy del cliente. `foglio`: il modulo
 * da firmare esce in coda a questo stesso PDF. */
export interface StatoPrivacy {
  firmata: string | null;
  foglio: DatiFoglio | null;
}

export type DatiFoglio = Pick<
  ClientRecord,
  "nome" | "telefono" | "cellulare" | "email" | "codiceFiscale" | "dataNascita" | "luogoNascita" | "indirizzo" | "cap" | "localita" | "provincia"
>;

/** La riga che su contratti e commesse prende il posto dell'informativa intera. */
export function rigaPrivacy({ firmata, foglio }: StatoPrivacy): string {
  if (firmata) return `Informativa privacy già consegnata e firmata dal cliente il ${fmtDate(firmata)}.`;
  return foglio
    ? "Informativa privacy: vedi il foglio allegato, da firmare."
    : "Informativa privacy da consegnare e firmare su foglio a parte.";
}

/** Il foglio che il cliente firma una volta sola. */
export function PaginaPrivacy({ settings, cliente }: { settings: CompanySettings; cliente: DatiFoglio | null }) {
  return (
    <Page size="A4" style={styles.page}>
      <DocHeader settings={settings} />
      <Text style={sharedStyles.title}>Informativa privacy e consenso</Text>
      <View style={[sharedStyles.accentBar, { marginBottom: 8 }]} />

      <View style={styles.griglia}>
        <Caselle
          celle={[
            ["Cognome e nome", cliente?.nome],
            ["Codice fiscale", cliente?.codiceFiscale],
          ]}
        />
        <Caselle
          celle={[
            ["Nato/a a", cliente?.luogoNascita],
            ["Il", cliente?.dataNascita ? fmtDate(cliente.dataNascita) : null],
          ]}
        />
        <Caselle celle={[["Residente in", cliente ? indirizzoCompleto(cliente) : null]]} />
        <Caselle
          celle={[
            ["Telefono", cliente ? [cliente.telefono, cliente.cellulare].filter(Boolean).join(" · ") : null],
            ["Email", cliente?.email],
          ]}
          ultima
        />
      </View>

      {settings.informativaPrivacy.split(/\n+/).map((paragrafo, i) => (
        <Text key={i} style={styles.testo}>
          {pdfText(paragrafo)}
        </Text>
      ))}

      <View wrap={false} style={{ marginTop: 6 }}>
        {CONSENSI.map((testo) => (
          <View key={testo} style={styles.consenso}>
            <Text style={styles.consensoTesto}>{testo}</Text>
            {["Sì", "No"].map((s) => (
              <View key={s} style={styles.scelta}>
                <View style={styles.quadrato} />
                <Text>{s}</Text>
              </View>
            ))}
          </View>
        ))}
        <View style={styles.firme}>
          <Text style={[styles.linea, { width: "32%" }]}>Luogo e data</Text>
          <Text style={[styles.linea, { width: "60%" }]}>Firma del cliente (o di chi lo rappresenta, con nome e cognome)</Text>
        </View>
      </View>

      <Text style={styles.piede} fixed>
        Si firma una volta sola: vale per noleggi, commesse e acquisti fino a revoca.
      </Text>
    </Page>
  );
}

export function PrivacyDocument(props: { settings: CompanySettings; cliente: DatiFoglio | null }) {
  return (
    <Document title="Informativa privacy e consenso" language="it">
      <PaginaPrivacy {...props} />
    </Document>
  );
}
