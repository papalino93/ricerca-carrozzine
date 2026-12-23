/**
 * Le 15 clausole del contratto di noleggio, trascritte dal modulo cartaceo del
 * negozio. Cambiano solo la 1 e la 2 (qui i dati stanno sopra, non in calce) e
 * il riferimento al regolamento privacy nella 12. Una per riga: il numero davanti va in una
 * colonna sua (vedi VerbaleDocument). Si possono cambiare da Impostazioni →
 * Azienda, e in quel caso vale il testo salvato lì.
 */
const CLAUSOLE = [
  "Il presente contratto è redatto tra la società Medical Center s.r.l., con sede legale in Scandicci (Fi) Via di Scandicci nc. 55/b/c/d C.F. e P.I. 04090920481 in avanti chiamata “noleggiatore” ed il “cliente/utilizzatore” identificato nel prospetto qui sopra.",
  "Il presente contratto consta di n. 15 articoli e di n. 4 prospetti riportati qui sopra denominati “Dati cliente/utilizzatore”, “Descrizione del/i bene/i”, “Durata del noleggio” e “Prospetto contabile” che ne fanno parte integrante ed inscindibile.",
  "Il cliente/utilizzatore si impegna senza alcuna deroga ad accettare tutte le condizioni del presente atto, che dichiara di conoscere con l'apposizione della propria firma in calce.",
  "Il cliente/utilizzatore è tenuto a conoscere il modo d'impiego e di funzionamento dei beni noleggiati, sollevando da ogni responsabilità il noleggiatore in caso di eventuali danni arrecati a se stesso o a terzi.",
  "Il noleggio ha inizio con la presa in consegna dei beni noleggiati descritti nel prospetto “Descrizione del/i bene/i” che vengono consegnati in perfetto stato di funzionamento e completi di accessori.",
  "Con la consegna dei beni noleggiati il cliente/utilizzatore è costituito custode degli stessi beni e ne risponde per la riconsegna, l'uso e dei danni eventualmente arrecati ai beni stessi, al cliente/utilizzatore stesso e/o a terzi attraverso il loro uso, per tutto il tempo in cui i beni noleggiati rimangono in sua consegna e custodia.",
  "Il periodo di noleggio è stabilito in comune accordo e nel computo dei giorni sono compresi sia il giorno del ritiro che quello della riconsegna dei beni.",
  "Il noleggio comporta il pagamento del corrispettivo giornaliero che viene esposto nel “prospetto contabile” e che il cliente/utilizzatore dichiara di conoscere ed accettare.",
  "Il cliente/utilizzatore, in concomitanza con il ritiro dei beni noleggiati, versa al noleggiatore un DEPOSITO CAUZIONALE infruttifero la cui misura è riportata nel “prospetto contabile” che sarà restituito al termine del noleggio.",
  "Al momento della riconsegna i beni noleggiati devono trovarsi completi ed in perfetto stato di funzionamento nonché integri in tutte le loro parti; eventuali danni arrecati ai beni noleggiati dal cliente/utilizzatore durante il periodo di noleggio, con l'esclusione del degrado tecnico dovuto al normale uso, gli saranno addebitati al momento della riconsegna.",
  "La mancata restituzione dei beni noleggiati entro la data riportata nel prospetto “Durata del noleggio” comporterà il pagamento da parte del cliente/utilizzatore, oltre al corrispettivo giornaliero di noleggio concordato, di una penale giornaliera prevista contrattualmente specificata nel “prospetto contabile” da applicarsi dalla data prevista di riconsegna riportata nel prospetto “Durata del noleggio” alla data effettiva di riconsegna dei beni; decorsi comunque 30 giorni dalla data prevista per la riconsegna il noleggiatore è autorizzato a richiedere al cliente/utilizzatore la immediata restituzione dei beni locati ed il pagamento del noleggio e della penale, salvo ogni altro diritto di risarcimento conseguente al ritardo.",
  "Il cliente/utilizzatore con la firma in calce autorizza il noleggiatore al trattamento dei dati personali in base al Regolamento (UE) 2016/679.",
  "Per quanto non previsto nel presente atto, valgono le norme di legge in materia di locazione di cose mobili (art. 1571 e segg. Cod. Civ.).",
  "Per qualsiasi controversia il foro competente è esclusivamente quello di Firenze.",
  "Il presente «Contratto di noleggio» vale anche come documento di trasporto.",
];

/** Le clausole che pesano di più sul cliente vanno approvate con una firma a
 * parte (artt. 1341 e 1342 c.c.): questa riga si stampa sopra la seconda. */
const APPROVAZIONE =
  "Il cliente/utilizzatore agli effetti degli artt. 1341 e 1342 Codice Civile dichiara di aver letto attentamente e di accettare tutte le clausole sopra riportate ed in particolare quelle previste ai punti 3, 4, 6, 8, 10, 11 e 14.";

export const CONTRATTO_NOLEGGIO = [...CLAUSOLE.map((c, i) => `${i + 1}. ${c}`), APPROVAZIONE].join("\n");

/** Separa le clausole dalla riga di approvazione, che nel testo salvato si
 * riconosce dagli articoli citati e non ha un numero davanti. */
export function dividiClausole(testo: string): { clausole: string[]; approvazione: string | null } {
  const righe = testo.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  const approva = (r: string) => !/^\d{1,2}\s*[.)\-–]/.test(r) && /\b1341\b/.test(r);
  return {
    clausole: righe.filter((r) => !approva(r)),
    approvazione: righe.filter(approva).join(" ") || null,
  };
}
