import { Document, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { CompanySettings } from "@/lib/settings";
import { dividiClausole } from "@/lib/contratto-testi";
import { daysBetweenIso, isIsoDay } from "@/lib/dates";
import { parseNumero } from "@/lib/importo";
import { fmtEuro } from "@/lib/tariffe-types";
import { pdfText } from "./pdf-text";
import { LogoMedicalCenter } from "./logo";
import { PaginaPrivacy, rigaPrivacy, type StatoPrivacy } from "./PrivacyDocument";

const INK = "#17301b";
const INK_SOFT = "#5c6b5e";
const ACCENT = "#175c22";
const LINE = "#e1e7df";

export type DocumentoTipo = "consegna" | "restituzione";

/** Tariffa applicata al noleggio, calcolata lato client (DocumentPanel):
 * il PDF si limita a stamparla. Sempre inclusa quando il noleggio ha una
 * tariffa applicata: niente più interruttore per nasconderla. */
export interface TariffaDocumento {
  importo: number;
  unita: "giorno" | "settimana";
  /** Tariffa fissa di consegna e ritiro per questo noleggio, se presente. */
  costoConsegna?: number | null;
  /** Nota accessoria della tariffa (es. "+ 35€ materassino"): testo libero,
   * NON un importo — stampata così com'è, mai sommata al totale. */
  nota?: string | null;
}

/** Dati che servono solo al contratto. Quelli vuoti si stampano in bianco, da
 * completare a penna. */
export interface DatiContratto {
  /** Rientro previsto (ISO). */
  al?: string | null;
  luogoNascita?: string | null;
  dataNascita?: string | null;
  codiceFiscale?: string | null;
  documento?: string | null;
  /** Importo come l'ha scritto l'operatore ("50", "2,50"). */
  cauzione?: string | null;
}

export interface VerbaleDocumentProps {
  tipo: DocumentoTipo;
  numeroContratto: string;
  data: string;
  settings: CompanySettings;
  dispositivo: {
    codice: string;
    categoria: string;
    marca: string;
    modello: string;
    larghezza: number | null;
    /** Inizio del noleggio (ISO), riportato sul verbale di restituzione. */
    dal?: string | null;
  };
  cliente: {
    nome: string;
    telefono: string;
    indirizzo: string;
  };
  note: string;
  /** Assente quando il noleggio non ha una tariffa applicata: niente
   * riquadro tariffa sul documento. */
  tariffa?: TariffaDocumento | null;
  /** Firme come PNG data URI (vedi SignaturePad): assenti finché il Drive di
   * archiviazione non è configurato, o se non si è firmato su schermo — in
   * quel caso restano le righe vuote da firmare a penna, come sempre. */
  firmaClienteUrl?: string | null;
  firmaOperatoreUrl?: string | null;
  /** Seconda firma del cliente, per le clausole da approvare a parte. */
  firmaClausoleUrl?: string | null;
  contratto?: DatiContratto | null;
  privacy: StatoPrivacy;
}

const styles = StyleSheet.create({
  page: {
    padding: 40,
    // Spazio per il piè di pagina, che è a posizione fissa.
    paddingBottom: 50,
    fontSize: 10,
    color: INK,
    fontFamily: "Helvetica",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  companyBlock: {
    alignItems: "flex-end",
    maxWidth: 260,
  },
  companyLine: {
    fontSize: 9,
    color: INK_SOFT,
    textAlign: "right",
  },
  titleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginTop: 18,
  },
  title: {
    fontSize: 17,
    fontWeight: 700,
    color: INK,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    maxWidth: 320,
  },
  metaBlock: {
    alignItems: "flex-end",
  },
  metaLine: {
    fontSize: 9,
    color: INK_SOFT,
    textAlign: "right",
  },
  metaValue: {
    fontSize: 10,
    fontWeight: 700,
    color: INK,
    textAlign: "right",
  },
  accentBar: {
    height: 3,
    backgroundColor: ACCENT,
    borderRadius: 2,
    marginTop: 8,
    marginBottom: 14,
  },
  sectionLabel: {
    fontSize: 9,
    fontWeight: 700,
    color: INK_SOFT,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
    marginTop: 10,
  },
  table: {
    borderWidth: 1,
    borderColor: LINE,
    borderRadius: 4,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  rowLast: {
    flexDirection: "row",
  },
  cellLabel: {
    width: "34%",
    padding: 8,
    fontSize: 9,
    color: INK_SOFT,
    borderRightWidth: 1,
    borderRightColor: LINE,
    backgroundColor: "#f2f5f0",
  },
  cellValue: {
    width: "66%",
    padding: 8,
    fontSize: 10,
    color: INK,
    fontWeight: 700,
  },
  noteBox: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: ACCENT,
    borderRadius: 4,
    padding: 10,
  },
  noteLabel: {
    fontSize: 9,
    fontWeight: 700,
    color: ACCENT,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  noteText: {
    fontSize: 10,
    color: INK,
    lineHeight: 1.4,
  },
  signatureRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 18,
  },
  signatureBlock: {
    width: "45%",
  },
  // Lo spazio per firmare sta SOPRA la riga, che la firma sia a penna o
  // presa dallo schermo.
  signatureSpace: {
    height: 48,
    borderBottomWidth: 1,
    borderBottomColor: INK,
    marginBottom: 5,
    justifyContent: "flex-end",
    alignItems: "center",
  },
  signatureImage: {
    height: 46,
    maxWidth: "100%",
    objectFit: "contain",
  },
  signatureLabel: {
    fontSize: 9,
    color: INK_SOFT,
    textAlign: "center",
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    backgroundColor: "#e7f1e6",
  },
  codeLabel: {
    width: "34%",
    padding: 8,
    fontSize: 9,
    fontWeight: 700,
    color: ACCENT,
  },
  codeValue: {
    width: "66%",
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 24,
    fontWeight: 700,
    color: INK,
  },
  clause: {
    flexDirection: "row",
    marginBottom: 3,
  },
  clauseNumber: {
    width: 18,
    fontSize: 8,
    fontWeight: 700,
    lineHeight: 1.3,
  },
  clauseText: {
    flex: 1,
    fontSize: 8,
    lineHeight: 1.3,
  },
  pair: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  pairLast: {
    flexDirection: "row",
  },
  pairCell: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pairDivider: {
    borderLeftWidth: 1,
    borderLeftColor: LINE,
  },
  pairLabel: {
    fontSize: 7.5,
    color: INK_SOFT,
    marginBottom: 2,
  },
  pairValue: {
    fontSize: 10,
    fontWeight: 700,
    minHeight: 16,
  },
  statement: {
    fontSize: 8,
    lineHeight: 1.3,
    marginTop: 10,
  },
  footer: {
    position: "absolute",
    bottom: 22,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: INK_SOFT,
  },
  privacy: {
    marginTop: 14,
    fontSize: 7,
    color: INK_SOFT,
    lineHeight: 1.25,
  },
});

/** Solo immagini incorporate nella richiesta: @react-pdf scaricherebbe dal
 * server qualunque indirizzo (o file) ricevuto al posto della firma. */
function immagineIncorporata(src: string | null | undefined): string | null {
  return src && /^data:image\/(png|jpe?g);base64,/i.test(src) ? src : null;
}

const TITLE: Record<DocumentoTipo, string> = {
  consegna: "Contratto di noleggio",
  restituzione: "Verbale di restituzione ausilio",
};

const DATE_LABEL: Record<DocumentoTipo, string> = {
  consegna: "Data di inizio noleggio",
  restituzione: "Data di restituzione",
};

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const [y, m, d] = (iso.includes("T") ? iso.slice(0, 10) : iso).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/** Riga d'etichetta e valore. Un valore mancante resta in bianco, così sul
 * foglio stampato lo si può completare a penna. */
function Riga({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={last ? styles.rowLast : styles.row} wrap={false}>
      <Text style={styles.cellLabel}>{label}</Text>
      <Text style={styles.cellValue}>{pdfText(value) || " "}</Text>
    </View>
  );
}

/** Caselle affiancate del contratto, con l'etichetta sopra: chi compila a
 * penna quelle vuote ha tutta la larghezza per scrivere. */
function Caselle({ celle, last }: { celle: [string, string][]; last?: boolean }) {
  return (
    <View style={last ? styles.pairLast : styles.pair} wrap={false}>
      {celle.map(([label, value], i) => (
        <View key={label} style={i ? [styles.pairCell, styles.pairDivider] : styles.pairCell}>
          <Text style={styles.pairLabel}>{label}</Text>
          <Text style={styles.pairValue}>{pdfText(value) || " "}</Text>
        </View>
      ))}
    </View>
  );
}

const giorno = (iso: string | null | undefined) => (iso ? fmtDate(iso) : "");

/** "50" diventa "50,00 €"; quello che non è un numero ("compresa") resta com'è. */
function importo(testo: string | null | undefined): string {
  const pulito = testo?.replace(/€/g, "").trim() ?? "";
  const n = parseNumero(pulito);
  return n == null ? pulito : fmtEuro(n);
}

/** I quattro prospetti citati dalle clausole, con gli stessi nomi. */
function Prospetti({
  data,
  dispositivo,
  cliente,
  tariffa,
  contratto,
}: Pick<VerbaleDocumentProps, "data" | "dispositivo" | "cliente" | "tariffa" | "contratto">) {
  const al = contratto?.al ?? "";
  // Il giorno del ritiro e quello della riconsegna contano tutti e due.
  const tra = isIsoDay(data) && isIsoDay(al) ? daysBetweenIso(data, al) : null;
  const totale = tra != null && tra >= 0 ? String(tra + 1) : "";
  return (
    <>
      <Text style={styles.sectionLabel}>Dati cliente/utilizzatore</Text>
      <View style={styles.table}>
        <Caselle celle={[["Cognome e nome", cliente.nome], ["Recapito telefonico", cliente.telefono]]} />
        <Caselle celle={[["Nato/a a", contratto?.luogoNascita ?? ""], ["Il", giorno(contratto?.dataNascita)]]} />
        <Caselle celle={[["Residente in", cliente.indirizzo]]} />
        <Caselle
          celle={[["Codice fiscale", contratto?.codiceFiscale ?? ""], ["Documento", contratto?.documento ?? ""]]}
          last
        />
      </View>

      {/* Marca e modello non si stampano: a identificare l'ausilio è il
          codice sull'etichetta, che deve saltare all'occhio. */}
      <Text style={styles.sectionLabel}>Descrizione del bene</Text>
      <View style={styles.table}>
        <View style={styles.codeRow} wrap={false}>
          <Text style={styles.codeLabel}>Codice ausilio</Text>
          <Text style={styles.codeValue}>{pdfText(dispositivo.codice)}</Text>
        </View>
        <Caselle
          celle={[
            ["Categoria", dispositivo.categoria],
            ...(dispositivo.larghezza != null
              ? [["Larghezza seduta", `${dispositivo.larghezza} cm`] as [string, string]]
              : []),
          ]}
          last
        />
      </View>

      <Text style={styles.sectionLabel}>Durata del noleggio</Text>
      <View style={styles.table}>
        <Caselle celle={[["Dal", giorno(data)], ["Al", giorno(al)], ["Totale giorni", totale]]} last />
      </View>

      <Text style={styles.sectionLabel}>Prospetto contabile</Text>
      <View style={styles.table}>
        <Caselle
          celle={[
            [
              "Corrispettivo noleggio",
              tariffa
                ? `${fmtEuro(tariffa.importo)} ${tariffa.unita === "settimana" ? "alla settimana" : "al giorno"}`
                : "",
            ],
            ["Deposito cauzionale", importo(contratto?.cauzione)],
          ]}
        />
        <Caselle
          celle={[
            ["Consegna e ritiro a domicilio", tariffa?.costoConsegna != null ? fmtEuro(tariffa.costoConsegna) : ""],
          ]}
          last={!tariffa?.nota}
        />
        {tariffa?.nota ? <Caselle celle={[["Nota", tariffa.nota]]} last /> : null}
      </View>
    </>
  );
}

/** Una clausola per riga, così come scritte in Impostazioni; il numero, se
 * c'è, va in una colonna sua per far risaltare l'inizio di ognuna. */
function Clausole({ righe }: { righe: string[] }) {
  if (righe.length === 0) return null;
  return (
    <>
      <Text style={styles.sectionLabel}>Condizioni di noleggio</Text>
      {righe.map((riga, i) => {
        const [, numero, resto] = /^(\d{1,2})\s*[.)\-–]\s*(\S.*)$/.exec(riga) ?? [];
        return (
          <View key={i} style={styles.clause} wrap={false}>
            {numero ? <Text style={styles.clauseNumber}>{numero}.</Text> : null}
            <Text style={styles.clauseText}>{pdfText(resto ?? riga)}</Text>
          </View>
        );
      })}
    </>
  );
}

function Firma({ label, src }: { label: string; src: string | null }) {
  return (
    <View style={styles.signatureBlock}>
      <View style={styles.signatureSpace}>
        {src ? (
          // eslint-disable-next-line jsx-a11y/alt-text
          <Image style={styles.signatureImage} src={src} />
        ) : null}
      </View>
      <Text style={styles.signatureLabel}>{label}</Text>
    </View>
  );
}

export function VerbaleDocument({
  tipo,
  numeroContratto,
  data,
  settings,
  dispositivo,
  cliente,
  note,
  tariffa,
  firmaClienteUrl,
  firmaOperatoreUrl,
  firmaClausoleUrl,
  contratto,
  privacy,
}: VerbaleDocumentProps) {
  const { clausole, approvazione } = dividiClausole(settings.condizioniGenerali);
  const inizioNoleggio =
    tipo === "restituzione" && dispositivo.dal ? fmtDate(dispositivo.dal) : null;

  return (
    <Document
      title={`${TITLE[tipo]} ${dispositivo.codice}`}
      author={settings.ragioneSociale || undefined}
      language="it"
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          <View>
            <LogoMedicalCenter />
          </View>
          <View style={styles.companyBlock}>
            {settings.ragioneSociale ? (
              <Text style={[styles.companyLine, { fontWeight: 700, color: INK }]}>
                {settings.ragioneSociale}
              </Text>
            ) : null}
            {settings.indirizzo ? (
              <Text style={styles.companyLine}>{pdfText(settings.indirizzo)}</Text>
            ) : null}
            {settings.partitaIva ? (
              <Text style={styles.companyLine}>P.IVA {settings.partitaIva}</Text>
            ) : null}
            {settings.telefono ? (
              <Text style={styles.companyLine}>Tel. {settings.telefono}</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.titleRow}>
          <Text style={styles.title}>{TITLE[tipo]}</Text>
          <View style={styles.metaBlock}>
            <Text style={styles.metaLine}>Contratto n.</Text>
            <Text style={styles.metaValue}>{pdfText(numeroContratto) || "—"}</Text>
            <Text style={[styles.metaLine, { marginTop: 6 }]}>Data</Text>
            <Text style={styles.metaValue}>{fmtDate(data)}</Text>
          </View>
        </View>
        <View style={styles.accentBar} />

        {tipo === "consegna" ? (
          <Prospetti
            data={data}
            dispositivo={dispositivo}
            cliente={cliente}
            tariffa={tariffa}
            contratto={contratto}
          />
        ) : (
          <>
            <Text style={styles.sectionLabel}>Cliente</Text>
            <View style={styles.table}>
              <Riga label="Nome e cognome" value={cliente.nome} />
              <Riga label="Indirizzo" value={cliente.indirizzo} />
              <Riga label="Telefono" value={cliente.telefono} last />
            </View>

            <Text style={styles.sectionLabel}>Ausilio</Text>
            <View style={styles.table}>
              <View style={styles.codeRow} wrap={false}>
                <Text style={styles.codeLabel}>Codice ausilio</Text>
                <Text style={styles.codeValue}>{pdfText(dispositivo.codice)}</Text>
              </View>
              <Riga label="Categoria" value={dispositivo.categoria} />
              {dispositivo.larghezza != null ? (
                <Riga label="Larghezza seduta" value={`${dispositivo.larghezza} cm`} />
              ) : null}
              {inizioNoleggio ? <Riga label="A noleggio dal" value={inizioNoleggio} /> : null}
              <Riga label={DATE_LABEL[tipo]} value={fmtDate(data)} last />
            </View>

            {/* Il verbale non riporta mai un totale calcolato: solo le tariffe
                così come sono. La nota è testo libero (es. "+ 35€ materassino"),
                mai sommata. */}
            {tariffa ? (
              <>
                <Text style={styles.sectionLabel}>Tariffa</Text>
                <View style={styles.table}>
                  <Riga
                    label="Tariffa applicata"
                    value={`${fmtEuro(tariffa.importo)} ${tariffa.unita === "settimana" ? "alla settimana" : "al giorno"}`}
                    last={tariffa.costoConsegna == null && !tariffa.nota}
                  />
                  {tariffa.costoConsegna != null ? (
                    <Riga
                      label="Costo consegna"
                      value={fmtEuro(tariffa.costoConsegna)}
                      last={!tariffa.nota}
                    />
                  ) : null}
                  {tariffa.nota ? <Riga label="Nota" value={tariffa.nota} last /> : null}
                </View>
              </>
            ) : null}
          </>
        )}

        {note.trim() || tipo === "restituzione" ? (
          <View style={styles.noteBox}>
            <Text style={styles.noteLabel}>Note</Text>
            <Text style={styles.noteText}>{pdfText(note) || " "}</Text>
          </View>
        ) : null}

        {tipo === "consegna" ? <Clausole righe={clausole} /> : null}

        <View wrap={false}>
          {tipo === "consegna" ? (
            <Text style={styles.statement}>
              Il/la sottoscritto/a dichiara sotto la propria responsabilità che le notizie fornite sul presente
              modulo sono complete e veritiere.
            </Text>
          ) : null}
          <View style={styles.signatureRow}>
            <Firma
              label={tipo === "consegna" ? "Firma cliente/utilizzatore" : "Firma cliente"}
              src={immagineIncorporata(firmaClienteUrl)}
            />
            <Firma
              label={tipo === "consegna" ? "Firma del noleggiatore" : "Firma operatore"}
              src={immagineIncorporata(firmaOperatoreUrl)}
            />
          </View>
        </View>

        {tipo === "consegna" && approvazione ? (
          <View wrap={false}>
            <Text style={styles.statement}>{pdfText(approvazione)}</Text>
            <View style={styles.signatureRow}>
              <Firma label="Firma cliente/utilizzatore" src={immagineIncorporata(firmaClausoleUrl)} />
            </View>
          </View>
        ) : null}

        {tipo === "consegna" || privacy.firmata ? (
          <Text style={styles.privacy}>{rigaPrivacy(privacy)}</Text>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            {pdfText(
              [TITLE[tipo], dispositivo.codice, numeroContratto ? `n. ${numeroContratto}` : ""]
                .filter(Boolean)
                .join(" · ")
            )}
          </Text>
          <Text render={({ subPageNumber, subPageTotalPages }) => `Pagina ${subPageNumber} di ${subPageTotalPages}`} />
        </View>
      </Page>
      {tipo === "consegna" && privacy.foglio ? <PaginaPrivacy settings={settings} cliente={privacy.foglio} /> : null}
    </Document>
  );
}
