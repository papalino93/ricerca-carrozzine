import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CompanySettings } from "@/lib/settings";
import { LogoMedicalCenter } from "./logo";
import type { CommessaRecord } from "@/lib/commesse-types";
import { COMMESSA_STATUS_LABEL } from "@/lib/commesse-types";
import { fmtDate, fmtEuro } from "@/lib/commesse-form";

const INK = "#17301b";
const INK_SOFT = "#5c6b5e";
const ACCENT = "#175c22";
const LINE = "#e1e7df";

export interface CommessaDocumentProps {
  settings: CompanySettings;
  commessa: CommessaRecord;
}

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 10, color: INK, fontFamily: "Helvetica" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  companyBlock: { alignItems: "flex-end", maxWidth: 260 },
  companyLine: { fontSize: 9, color: INK_SOFT, textAlign: "right" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 26 },
  title: { fontSize: 17, fontWeight: 700, color: INK, textTransform: "uppercase", letterSpacing: 0.5, maxWidth: 320 },
  metaBlock: { alignItems: "flex-end" },
  metaLine: { fontSize: 9, color: INK_SOFT, textAlign: "right" },
  metaNumero: { fontSize: 20, fontWeight: 700, color: ACCENT, textAlign: "right" },
  accentBar: { height: 3, backgroundColor: ACCENT, borderRadius: 2, marginTop: 10, marginBottom: 20 },
  sectionLabel: {
    fontSize: 9,
    fontWeight: 700,
    color: INK_SOFT,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 6,
    marginTop: 14,
  },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  rowLast: { flexDirection: "row" },
  cellLabel: { width: "34%", padding: 8, fontSize: 9, color: INK_SOFT, borderRightWidth: 1, borderRightColor: LINE, backgroundColor: "#f2f5f0" },
  cellValue: { width: "66%", padding: 8, fontSize: 10, color: INK, fontWeight: 700 },
  prezzo: { width: "66%", padding: 8, fontSize: 14, color: INK, fontWeight: 700 },
  noteBox: { marginTop: 14, borderWidth: 1, borderColor: ACCENT, borderRadius: 4, padding: 10 },
  noteLabel: { fontSize: 9, fontWeight: 700, color: ACCENT, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 },
  noteText: { fontSize: 10, color: INK, lineHeight: 1.4 },
  signatureRow: { flexDirection: "row", justifyContent: "flex-end" },
  signatureBlock: { width: "50%" },
  // Lo spazio per firmare sta sopra la riga, la didascalia subito sotto.
  signatureLine: { borderBottomWidth: 1, borderBottomColor: INK, marginBottom: 5, height: 52 },
  signatureLabel: { fontSize: 9, color: INK_SOFT, textAlign: "center" },
  pageNumber: { position: "absolute", bottom: 22, left: 48, right: 48, fontSize: 8, color: INK_SOFT, textAlign: "center" },
  conditions: { marginTop: 24, fontSize: 7.5, color: INK_SOFT, lineHeight: 1.4 },
});

// Le lettere che non si scompongono in lettera + accento.
const LETTERE: Record<string, string> = { đ: "d", Đ: "D", ł: "l", Ł: "L", ħ: "h", ı: "i", ŋ: "n", "\u2212": "-" };
// Oltre a Latin-1, i segni che il carattere del PDF sa disegnare.
const DISEGNABILI = /[\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

/**
 * Helvetica, il carattere incorporato nei PDF, conosce solo le lettere
 * dell'Europa occidentale e lascia un vuoto al posto delle altre: "Popović"
 * usciva stampato "Popovi". Meglio la lettera senza accento che un cognome
 * monco sul foglio da firmare.
 */
function stampabile(testo: string | null): string {
  return [...(testo ?? "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ")]
    .map((ch) => {
      if (DISEGNABILI.test(ch)) return ch;
      const base = LETTERE[ch] ?? ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return [...base].every((b) => DISEGNABILI.test(b)) ? base : "";
    })
    .join("");
}

export function CommessaDocument({ settings, commessa: c }: CommessaDocumentProps) {
  const extra = [
    c.richiestaMedica && "Prescrizione medica",
    c.documentazione && "Documentazione",
    c.documentazioneDiagnostica && "Referto diagnostico",
    c.altro && "Altro",
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Document title={`Scheda commessa n. ${c.numero}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          <View>
            <LogoMedicalCenter />
          </View>
          <View style={styles.companyBlock}>
            {settings.ragioneSociale ? (
              <Text style={[styles.companyLine, { fontWeight: 700, color: INK }]}>{settings.ragioneSociale}</Text>
            ) : null}
            {settings.indirizzo ? <Text style={styles.companyLine}>{settings.indirizzo}</Text> : null}
            {settings.partitaIva ? <Text style={styles.companyLine}>P.IVA {settings.partitaIva}</Text> : null}
            {settings.telefono ? <Text style={styles.companyLine}>Tel. {settings.telefono}</Text> : null}
          </View>
        </View>

        <View style={styles.titleRow}>
          <Text style={styles.title}>Scheda commessa</Text>
          <View style={styles.metaBlock}>
            <Text style={styles.metaNumero}>N. {c.numero}</Text>
            <Text style={styles.metaLine}>Stato: {COMMESSA_STATUS_LABEL[c.stato]}</Text>
          </View>
        </View>
        <View style={styles.accentBar} />

        <View wrap={false}>
          <Text style={styles.sectionLabel}>Cliente</Text>
          <View style={styles.table}>
            <View style={styles.row}>
              <Text style={styles.cellLabel}>Nome e cognome</Text>
              <Text style={styles.cellValue}>{stampabile(c.cliente) || "—"}</Text>
            </View>
            <View style={styles.row}>
              <Text style={styles.cellLabel}>Indirizzo</Text>
              <Text style={styles.cellValue}>{stampabile(c.indirizzo) || "—"}</Text>
            </View>
            <View style={styles.rowLast}>
              <Text style={styles.cellLabel}>Telefono / cellulare</Text>
              <Text style={styles.cellValue}>{stampabile([c.telefono, c.cellulare].filter(Boolean).join(" · ")) || "—"}</Text>
            </View>
          </View>
        </View>

        {/* Subito dopo il cliente: è ciò che entrambi rileggono per
            controllare che l'ordine sia giusto. */}
        {c.richiesteParticolari ? (
          <View style={styles.noteBox}>
            <Text style={styles.noteLabel}>Cosa ordina il cliente</Text>
            <Text style={styles.noteText}>{stampabile(c.richiesteParticolari)}</Text>
          </View>
        ) : null}

        <View wrap={false}>
          <Text style={styles.sectionLabel}>Lavoro</Text>
          <View style={styles.table}>
            <View style={styles.row}>
              <Text style={styles.cellLabel}>Tipo</Text>
              <Text style={styles.cellValue}>
                {[c.vendita && "Vendita", c.riparazione && "Riparazione"].filter(Boolean).join(" + ") || "—"}
              </Text>
            </View>
            {c.operatore ? (
              <View style={styles.row}>
                <Text style={styles.cellLabel}>Operatore</Text>
                <Text style={styles.cellValue}>{stampabile(c.operatore)}</Text>
              </View>
            ) : null}
            {extra ? (
              <View style={styles.row}>
                <Text style={styles.cellLabel}>Serve anche</Text>
                <Text style={styles.cellValue}>{extra}</Text>
              </View>
            ) : null}
            <View style={styles.rowLast}>
              <Text style={styles.cellLabel}>Data ordine</Text>
              <Text style={styles.cellValue}>{fmtDate(c.dataOrdine)}</Text>
            </View>
          </View>
        </View>

        <View wrap={false}>
          <Text style={styles.sectionLabel}>Pagamento</Text>
          <View style={styles.table}>
            <View style={styles.rowLast}>
              <Text style={styles.cellLabel}>Prezzo da saldare alla consegna</Text>
              <Text style={styles.prezzo}>{fmtEuro(c.saldo)}</Text>
            </View>
          </View>
        </View>

        {c.noteChiusura ? (
          <View style={styles.noteBox}>
            <Text style={styles.noteLabel}>Note di chiusura</Text>
            <Text style={styles.noteText}>{stampabile(c.noteChiusura)}</Text>
          </View>
        ) : null}

        {/* Informativa e firma restano sulla stessa pagina: una firma da
            sola in cima al secondo foglio non dice a cosa si riferisce. */}
        <View wrap={false}>
          <Text style={styles.conditions}>{stampabile(settings.informativaPrivacy)}</Text>
          <View style={styles.signatureRow}>
            <View style={styles.signatureBlock}>
              <View style={styles.signatureLine} />
              <Text style={styles.signatureLabel}>Firma per presa visione dell&apos;informativa privacy</Text>
            </View>
          </View>
        </View>

        <Text
          style={styles.pageNumber}
          fixed
          render={({ pageNumber, totalPages }) =>
            totalPages > 1 ? `Scheda commessa n. ${c.numero} · pagina ${pageNumber} di ${totalPages}` : ""
          }
        />
      </Page>
    </Document>
  );
}
