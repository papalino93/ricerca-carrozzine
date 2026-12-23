/**
 * Le 15 clausole del contratto di noleggio, trascritte dal modulo cartaceo del
 * negozio. Cambiano la 1 e la 2 (qui i dati stanno sopra, non in calce), la 11
 * (il negozio non applica più la penale) e il riferimento al regolamento
 * privacy nella 12. Una per riga: il numero davanti va in una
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
  "La mancata restituzione dei beni noleggiati entro la data riportata nel prospetto “Durata del noleggio” comporterà il pagamento da parte del cliente/utilizzatore del corrispettivo giornaliero di noleggio concordato sino alla data effettiva di riconsegna dei beni; decorsi comunque 30 giorni dalla data prevista per la riconsegna il noleggiatore è autorizzato a richiedere al cliente/utilizzatore la immediata restituzione dei beni locati ed il pagamento del noleggio, salvo ogni altro diritto di risarcimento conseguente al ritardo.",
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

/** Testo del foglio privacy che il cliente firma una volta sola: riprende
 * l'informativa del negozio, con i dati attuali della società. */
export const INFORMATIVA_PRIVACY_CLIENTI = [
  "Informativa sul trattamento dei dati personali, comuni e particolari (artt. 13 e 14 del Regolamento UE 2016/679).",
  "1. Titolare del trattamento: Medical Center S.r.l., Via di Scandicci 55/B-C-D, 50018 Scandicci (FI), in persona della legale rappresentante Claudia Amulfi; email medicalcenter.scandicci@gmail.com, tel. 055 254170.",
  "2. Dati e finalità: i dati anagrafici, di contatto e quelli relativi a noleggi, commesse, acquisti e tessera fedeltà sono trattati per fornire i prodotti e i servizi richiesti e per i relativi obblighi amministrativi e fiscali. I dati che possono rivelare lo stato di salute, anche solo per il tipo di ausilio, sono trattati con il consenso dell'interessato e soltanto per queste finalità, compresa la realizzazione di dispositivi ortopedici.",
  "3. Come La contattiamo: per avvisi su noleggi, scadenze, ordini e ritiri possiamo usare telefono, email o WhatsApp. Promozioni e novità su WhatsApp, anche tramite il canale di Medical Center, sono inviate solo con il consenso facoltativo qui sotto, che può essere revocato in ogni momento. WhatsApp è un servizio di Meta, che tratta i dati secondo la propria informativa.",
  "4. A chi possono essere comunicati: i dati non vengono diffusi. Possono riceverli, per le sole finalità indicate, chi collabora con Medical Center per le procedure amministrative e fiscali, gli enti competenti nei casi previsti dalle norme e i fornitori dei servizi informatici usati per conservarli, alcuni dei quali li trattano negli Stati Uniti con le garanzie previste dal Regolamento.",
  "5. Conservazione: 10 anni per i dati di rilievo fiscale e 5 anni per la fascicolazione tecnica dei dispositivi, salvo tempi più lunghi in caso di procedure, accertamenti o contestazioni. Per le promozioni, fino alla revoca del consenso.",
  "6. Diritti: l'interessato può chiedere accesso, copia, rettifica, cancellazione, limitazione, opposizione e portabilità dei dati, e revocare i consensi, scrivendo al Titolare, che risponde entro 1 mese. Può proporre reclamo al Garante per la protezione dei dati personali.",
  "7. Se il consenso manca: senza i dati necessari e senza il primo consenso non è possibile fornire i servizi richiesti, salvo urgenze. Il rifiuto delle promozioni non ha conseguenze. Per minori o persone sotto tutela firma chi ne ha la rappresentanza legale.",
].join("\n");
