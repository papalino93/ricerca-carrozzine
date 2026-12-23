import { Image, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { CompanySettings } from "@/lib/settings";
import { LogoMedicalCenter } from "./logo";

/**
 * Palette e stili di base condivisi da tutti i documenti PDF del fascicolo
 * plantare (stampa interna completa, stampa cliente, dichiarazione di
 * conformità, visita di controllo, allegato A): un solo posto per la
 * gerarchia tipografica, non quattro copie leggermente diverse che nel
 * tempo finiscono per divergere.
 */
export const INK = "#17301b";
export const INK_SOFT = "#5c6b5e";
export const ACCENT = "#175c22";
export const LINE = "#e1e7df";

// NOTA: "lineHeight" va sempre sui singoli stili di testo, MAI su "page" —
// impostato sul contenitore pagina, in questa versione di
// @react-pdf/renderer rompe silenziosamente il posizionamento assoluto
// (il footer con position:"absolute" spariva del tutto, su ogni pagina,
// senza errori). Comportamento verificato isolatamente, vedi git history.
export const sharedStyles = StyleSheet.create({
  page: { padding: 44, fontSize: 9.5, color: INK, fontFamily: "Helvetica" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 },
  companyBlock: { alignItems: "flex-end", maxWidth: 260 },
  companyLine: { fontSize: 8, color: INK_SOFT, textAlign: "right" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: 4 },
  title: { fontSize: 14, fontWeight: 700, color: INK, textTransform: "uppercase", letterSpacing: 0.2 },
  sub: { fontSize: 9, color: INK_SOFT, marginTop: 2, lineHeight: 1.4 },
  // flexShrink 0 qui e flex 1 sul titolo: un titolo lungo va a capo, invece
  // di finire stampato sopra lo stato della fascicolazione.
  titleBox: { flex: 1, paddingRight: 16 },
  metaBlock: { alignItems: "flex-end", flexShrink: 0 },
  metaLine: { fontSize: 8, color: INK_SOFT, textAlign: "right" },
  metaValue: { fontSize: 9.5, fontWeight: 700, color: INK, textAlign: "right" },
  accentBar: { height: 2.5, backgroundColor: ACCENT, borderRadius: 2, marginTop: 8, marginBottom: 14 },
  sectionLabel: {
    fontSize: 8.5,
    fontWeight: 700,
    color: INK_SOFT,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 5,
    marginTop: 12,
  },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: LINE },
  rowLast: { flexDirection: "row" },
  cellLabel: {
    width: "32%",
    padding: 6,
    fontSize: 8.5,
    color: INK_SOFT,
    borderRightWidth: 1,
    borderRightColor: LINE,
    backgroundColor: "#f2f5f0",
  },
  cellValue: { width: "68%", padding: 6, fontSize: 9, color: INK, fontWeight: 700, lineHeight: 1.3 },
  twoCol: { flexDirection: "row", gap: 10 },
  col: { flex: 1 },
  para: { fontSize: 8, color: INK_SOFT, lineHeight: 1.45, marginBottom: 4, textAlign: "justify" },
  legalTitle: { fontSize: 9, fontWeight: 700, color: INK, marginBottom: 4, marginTop: 8 },
  checkRow: { flexDirection: "row", alignItems: "center", marginBottom: 3 },
  checkBox: { width: 9, height: 9, borderWidth: 1, borderColor: INK, marginRight: 5 },
  checkBoxFilled: { width: 9, height: 9, backgroundColor: ACCENT, marginRight: 5 },
  checkBoxTick: { width: 9, height: 9 },
  checkLabel: { fontSize: 8.5, color: INK, lineHeight: 1.3 },
  signatureRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 14, marginBottom: 6, alignItems: "flex-end" },
  signatureBlock: { width: "45%" },
  // La riga sta SOTTO lo spazio bianco: si firma sopra la riga, con la
  // dicitura subito sotto.
  signatureLine: { borderBottomWidth: 1, borderBottomColor: INK, marginBottom: 5, height: 34 },
  signatureImage: { height: 30, marginBottom: 5, objectFit: "contain" },
  signatureLabel: { fontSize: 8, color: INK_SOFT, textAlign: "center" },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 44,
    right: 44,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: INK_SOFT,
    borderTopWidth: 1,
    borderTopColor: LINE,
    paddingTop: 4,
  },
});

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const datePart = iso.includes("T") ? iso.slice(0, 10) : iso;
  const [y, m, d] = datePart.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

export function fmtEuro(n: number | null): string {
  if (n == null) return "—";
  const [intero, decimali] = Math.abs(n).toFixed(2).split(".");
  return `${n < 0 ? "-" : ""}${intero.replace(/\B(?=(\d{3})+$)/g, ".")},${decimali} €`;
}

/** Intestazione fissa (logo/ragione sociale a sinistra, recapiti a destra),
 * ripetuta identica su ogni pagina di ogni documento del fascicolo. */
export function DocHeader({ settings }: { settings: CompanySettings }) {
  return (
    <View style={sharedStyles.headerRow} fixed>
      <View>
        <LogoMedicalCenter />
      </View>
      <View style={sharedStyles.companyBlock}>
        {settings.ragioneSociale ? (
          <Text style={[sharedStyles.companyLine, { fontWeight: 700, color: INK }]}>{settings.ragioneSociale}</Text>
        ) : null}
        {settings.indirizzo ? <Text style={sharedStyles.companyLine}>{settings.indirizzo}</Text> : null}
        {settings.partitaIva ? <Text style={sharedStyles.companyLine}>P.IVA {settings.partitaIva}</Text> : null}
        {settings.telefono ? <Text style={sharedStyles.companyLine}>Tel. {settings.telefono}</Text> : null}
      </View>
    </View>
  );
}

/** Piè di pagina fisso: due righe di testo a sinistra/destra (di solito un
 * riferimento del documento e "Pagina N di M"), stesso su ogni pagina. */
export function DocFooter({ left, right }: { left: string; right?: (info: { pageNumber: number; totalPages: number }) => string }) {
  return (
    <View style={sharedStyles.footer} fixed>
      <Text>{left}</Text>
      <Text render={right ?? (({ pageNumber, totalPages }) => `Pagina ${pageNumber} di ${totalPages}`)} />
    </View>
  );
}

/** Casella da sola, spuntata o vuota. La spunta è un disegno, non un "✓": quel
 * carattere non esiste nei font standard dei PDF e usciva come spazio vuoto. */
export function CheckBox({ checked }: { checked: boolean }) {
  if (!checked) return <View style={sharedStyles.checkBox} />;
  return (
    <View style={sharedStyles.checkBoxFilled}>
      <Svg style={sharedStyles.checkBoxTick} viewBox="0 0 9 9">
        <Path d="M 1.9 4.7 L 3.8 6.6 L 7.2 2.6" stroke="#ffffff" strokeWidth={1.3} fill="none" />
      </Svg>
    </View>
  );
}

export function Check({ checked, label }: { checked: boolean; label: string }) {
  return (
    <View style={sharedStyles.checkRow}>
      <CheckBox checked={checked} />
      <Text style={sharedStyles.checkLabel}>{label}</Text>
    </View>
  );
}

export function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={sharedStyles.row}>
      <Text style={sharedStyles.cellLabel}>{label}</Text>
      <Text style={sharedStyles.cellValue}>{value}</Text>
    </View>
  );
}

export function FieldLast({ label, value }: { label: string; value: string }) {
  return (
    <View style={sharedStyles.rowLast}>
      <Text style={sharedStyles.cellLabel}>{label}</Text>
      <Text style={sharedStyles.cellValue}>{value}</Text>
    </View>
  );
}

/** Blocco titolo/numero fascicolo in cima al documento, comune a tutti e
 * quattro i tipi di stampa (solo il "title" cambia da uno all'altro). */
export function DocTitleBlock({
  title,
  fascicoloNumero,
  stato,
}: {
  title: string;
  fascicoloNumero: string;
  stato?: string;
}) {
  return (
    <>
      <View style={sharedStyles.titleRow}>
        <View style={sharedStyles.titleBox}>
          <Text style={sharedStyles.title}>{title}</Text>
        </View>
        <View style={sharedStyles.metaBlock}>
          <Text style={sharedStyles.metaLine}>N. Fascicolazione</Text>
          <Text style={sharedStyles.metaValue}>{fascicoloNumero}</Text>
          {stato ? (
            <>
              <Text style={[sharedStyles.metaLine, { marginTop: 5 }]}>Stato</Text>
              <Text style={sharedStyles.metaValue}>{stato}</Text>
            </>
          ) : null}
        </View>
      </View>
      <View style={sharedStyles.accentBar} />
    </>
  );
}

/** Titoletto più testo che restano sempre sulla stessa pagina: senza, il
 * titolo poteva restare da solo in fondo al foglio. */
export function Paragrafo({ titolo, testo }: { titolo: string; testo: string }) {
  return (
    <View wrap={false}>
      <Text style={sharedStyles.legalTitle}>{titolo}</Text>
      <Text style={sharedStyles.para}>{testo}</Text>
    </View>
  );
}

/** Testo lungo a paragrafi: tra un paragrafo e l'altro si può cambiare
 * pagina, dentro un paragrafo no (niente singole righe orfane). */
export function TestoLungo({ titolo, testo }: { titolo: string; testo: string }) {
  const [primo, ...altri] = testo.split("\n\n");
  return (
    <>
      <View wrap={false}>
        <Text style={sharedStyles.sectionLabel}>{titolo}</Text>
        <Text style={[sharedStyles.para, { marginBottom: 7 }]}>{primo}</Text>
      </View>
      {altri.map((p, i) => (
        <View key={i} wrap={false}>
          <Text style={[sharedStyles.para, { marginBottom: 7 }]}>{p}</Text>
        </View>
      ))}
    </>
  );
}

/** Riga per la firma con la data accanto. Con `firma` (immagine) la riga
 * vuota viene sostituita dalla firma già pronta. */
export function RigaFirma({ dicitura, data, firma }: { dicitura: string; data: string; firma?: string | null }) {
  return (
    <View style={sharedStyles.signatureRow} wrap={false}>
      <View style={sharedStyles.signatureBlock}>
        {firma ? (
          // eslint-disable-next-line jsx-a11y/alt-text
          <Image style={sharedStyles.signatureImage} src={firma} />
        ) : (
          <View style={sharedStyles.signatureLine} />
        )}
        <Text style={sharedStyles.signatureLabel}>{dicitura}</Text>
      </View>
      <View style={sharedStyles.signatureBlock}>
        <Text style={[sharedStyles.metaValue, { textAlign: "center" }]}>{data}</Text>
      </View>
    </View>
  );
}
