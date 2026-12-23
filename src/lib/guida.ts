/** Testi della guida (/guida). I nomi fra virgolette sono quelli scritti sui
 * pulsanti: se si rinomina un pulsante, va cambiato anche qui. */

export interface VoceGuida {
  /** Ancora nell'indirizzo: /guida#privacy apre quella voce. */
  id: string;
  titolo: string;
  /** Risposta breve o premessa. */
  testo?: string;
  passi?: string[];
  nota?: string;
  link?: { href: string; label: string };
}

export interface CapitoloGuida {
  id: string;
  titolo: string;
  voci: VoceGuida[];
}

export const GUIDA: CapitoloGuida[] = [
  {
    id: "noleggi",
    titolo: "Noleggi",
    voci: [
      {
        id: "nuovo-noleggio",
        titolo: "Fare un nuovo noleggio",
        passi: [
          "Dalla home tocca “Noleggia” e cerca l'ausilio per codice, tipo o misura.",
          "Sulla scheda dell'ausilio libero tocca “Noleggia”.",
          "Scrivi il cliente: se è già in anagrafica te lo suggerisce. Completa telefono, indirizzo, inizio e tariffa.",
          "Tocca “Conferma noleggio”. Il numero si assegna da solo e si apre il contratto da stampare.",
        ],
        link: { href: "/noleggi", label: "Vai ai noleggi" },
      },
      {
        id: "contratto",
        titolo: "Stampare il contratto",
        passi: [
          "Si apre da solo dopo “Conferma noleggio”. Per ritrovarlo tocca “Documenti” sulla scheda dell'ausilio.",
          "Completa quello che manca: rientro previsto, documento d'identità, codice fiscale, dati di nascita.",
          "Tocca “Stampa” oppure “Scarica PDF”.",
          "Fai firmare il cliente due volte: per il contratto e per le clausole da approvare a parte.",
        ],
        nota: "Il documento d'identità resta solo sul foglio stampato: il gestionale non lo conserva.",
      },
      {
        id: "restituzione",
        titolo: "Registrare un rientro",
        passi: [
          "Cerca l'ausilio e tocca “Restituito”: passa a “Da pulire”.",
          "Se serve il foglio di riconsegna, apri “Documenti” e scegli “Restituzione”.",
          "Quando è pulito tocca “Sanificato”: torna disponibile e la data resta registrata.",
        ],
        link: { href: "/noleggi", label: "Vai ai noleggi" },
      },
      {
        id: "prolungare",
        titolo: "Prolungare un noleggio",
        passi: [
          "Vai in Amministrazione, Magazzino, e apri la scheda dell'ausilio.",
          "In “Noleggio in corso” cambia “Rientro previsto”, oppure tocca “Proroga 30 giorni”.",
          "Tocca “Salva data”.",
        ],
        link: { href: "/admin", label: "Vai al magazzino" },
      },
    ],
  },
  {
    id: "commesse",
    titolo: "Commesse",
    voci: [
      {
        id: "nuova-commessa",
        titolo: "Aprire una commessa",
        passi: [
          "Dalla home tocca “Commesse”, poi “Nuova commessa”.",
          "Scrivi cliente, cosa ordina e prezzo da saldare.",
          "Tocca “Crea commessa” e stampa la scheda.",
        ],
        link: { href: "/commesse", label: "Vai alle commesse" },
      },
      {
        id: "consegna-commessa",
        titolo: "Avvisare il cliente e consegnare",
        passi: [
          "Quando il lavoro è pronto e hai sentito il cliente, tocca “Avvisato cliente”: la commessa passa in “Da ritirare”.",
          "Al ritiro apri la consegna, controlla “Saldo incassato” e tocca “Conferma consegna”.",
          "La commessa va in “Archivio” e i punti fedeltà si accreditano da soli, una volta sola.",
        ],
        nota: "“Avvisato cliente” non manda messaggi: serve a ricordare che lo hai già chiamato o scritto.",
      },
    ],
  },
  {
    id: "clienti",
    titolo: "Clienti e privacy",
    voci: [
      {
        id: "scheda-cliente",
        titolo: "La scheda del cliente",
        testo:
          "Raccoglie anagrafica, noleggi in corso, commesse, fascicolazioni e punti. Da lì puoi anche aprire un noleggio, una commessa o una fascicolazione con il nome già scritto. Per correggere i dati tocca “Modifica” e poi “Salva anagrafica”.",
        link: { href: "/clienti", label: "Vai ai clienti" },
      },
      {
        id: "privacy",
        titolo: "La privacy si firma una volta sola",
        passi: [
          "Se il cliente non l'ha ancora firmata, il foglio esce da solo insieme al contratto o alla scheda commessa, già compilato.",
          "Fallo firmare e conservalo a parte, nel raccoglitore delle privacy.",
          "Nella scheda del cliente (o nella finestra del contratto) controlla la data e indica se vuole gli avvisi su WhatsApp.",
          "Tocca “Segna come firmata”. Da quel momento il foglio non esce più: su contratti e commesse resta solo una riga con la data.",
        ],
        nota: "Finché non la segni come firmata, il foglio continua a uscire. Tessera fedeltà e plantari hanno il loro modulo, che si firma a parte.",
      },
      {
        id: "tessera",
        titolo: "Tessera fedeltà e punti",
        passi: [
          "Cliente nuovo: da Fidelity tocca “Nuova iscrizione”, poi “Iscrivi e assegna tessera” e stampa il modulo.",
          "Cliente già in anagrafica: aprilo e tocca “Assegna tessera”.",
          "Per una vendita al banco scrivi quanto ha speso e tocca “Accredita punti”.",
          "Quando raggiunge il premio compare “Usa il premio”.",
        ],
        link: { href: "/fidelity", label: "Vai a Fidelity" },
      },
    ],
  },
  {
    id: "plantari",
    titolo: "Fascicolazioni plantari",
    voci: [
      {
        id: "fascicolazione",
        titolo: "Compilare una fascicolazione",
        passi: [
          "Dalla home tocca “+ Nuova fascicolazione”, scegli il cliente e tocca “Crea fascicolazione”.",
          "Compila le sezioni nell'ordine che vuoi: si salva da sola, in alto leggi “Tutto salvato”.",
          "Dal menu di stampa scegli il foglio che ti serve. Se manca qualcosa, te lo segnala.",
        ],
        link: { href: "/admin/fascicoli", label: "Vai alle fascicolazioni" },
      },
    ],
  },
  {
    id: "gestione",
    titolo: "Magazzino e impostazioni",
    voci: [
      {
        id: "aggiungere-ausilio",
        titolo: "Aggiungere o togliere un ausilio",
        testo:
          "In Amministrazione, Magazzino, tocca “+ Aggiungi ausilio”. Per uno venduto o non più in uso apri la scheda e archivialo: sparisce dal banco, ma lo storico resta e si può ripristinare.",
        link: { href: "/admin", label: "Vai al magazzino" },
      },
      {
        id: "tariffe-testi",
        titolo: "Cambiare tariffe, clausole e testo della privacy",
        testo:
          "Tutto in Impostazioni. “Tariffe” ha i prezzi per categoria, “Azienda” ha i dati del negozio, le clausole del contratto e l'informativa. Le modifiche valgono dalla stampa successiva.",
        link: { href: "/admin/impostazioni", label: "Vai alle impostazioni" },
      },
      {
        id: "utenti",
        titolo: "Dare l'accesso a una persona",
        testo:
          "In Impostazioni, “Utenti e operatori”, tocca “Autorizza una persona”. Meglio un accesso a testa: così in “Chi ha fatto cosa” si vede chi ha fatto ogni operazione. Quando qualcuno va via, tocca “Revoca accesso”.",
        link: { href: "/admin/impostazioni", label: "Vai alle impostazioni" },
      },
    ],
  },
  {
    id: "faq",
    titolo: "Domande frequenti",
    voci: [
      {
        id: "cliente-salvato",
        titolo: "Il cliente resta salvato dopo il primo noleggio?",
        testo:
          "Sì. Nome, telefono e indirizzo entrano in anagrafica con il primo noleggio. La volta dopo bastano le prime lettere del nome. Data di nascita e codice fiscale restano se li scrivi nella sua scheda.",
      },
      {
        id: "schede-doppie",
        titolo: "Lo stesso cliente compare due volte: come sistemo?",
        testo:
          "Apri la scheda da tenere e tocca “Unisci a questa scheda”. Noleggi, commesse, fascicolazioni e punti passano tutti lì. In Clienti la vista “Possibili doppioni” li elenca. L'unione non si annulla: controlla che sia davvero la stessa persona.",
        link: { href: "/clienti", label: "Vai ai clienti" },
      },
      {
        id: "privacy-ristampa",
        titolo: "Il cliente ha già firmato, ma il foglio privacy esce ancora. Perché?",
        testo:
          "Non è stato segnato. Apri la sua scheda e tocca “Segna come firmata”, mettendo la data scritta sul foglio.",
      },
      {
        id: "avvisi-whatsapp",
        titolo: "Posso avvisare il cliente su WhatsApp?",
        testo:
          "Sì, se sul foglio privacy ha scelto di ricevere gli avvisi lì: lo leggi nella sua scheda, sotto “Privacy firmata il…”. Se cambia idea tocca “Correggi”, sistema la spunta e salva. I messaggi li mandi tu: il gestionale non è collegato a WhatsApp.",
      },
      {
        id: "noleggio-sbagliato",
        titolo: "Ho sbagliato cliente o tariffa in un noleggio",
        testo:
          "Tocca “Restituito”, poi “Sanificato”, e registra di nuovo il noleggio con i dati giusti. Avrà un numero nuovo: butta il contratto sbagliato e ristampa. Se è sbagliata solo la data di rientro, basta cambiarla dalla scheda in Magazzino.",
      },
      {
        id: "commessa-sbagliata",
        titolo: "Ho segnato una commessa avvisata o ritirata per sbaglio",
        testo: "Apri “Modifica” sulla commessa: c'è “Segnata per sbaglio?” che la riporta al passaggio precedente.",
        link: { href: "/commesse", label: "Vai alle commesse" },
      },
      {
        id: "password",
        titolo: "Ho dimenticato la password",
        testo:
          "Nella pagina di accesso tocca “Hai dimenticato username o password?”. Se non arriva niente, chi amministra può assegnarne una nuova da Impostazioni, “Utenti e operatori”.",
      },
      {
        id: "telefono-perso",
        titolo: "Ho cambiato o perso il telefono dei codici",
        testo:
          "All'accesso tocca “Non hai il telefono? Usa un codice di recupero”. Poi, da Impostazioni, “Il tuo accesso”, collega il telefono nuovo. Se non hai nemmeno i codici di recupero, un altro utente può toccare “Disattiva 2FA” accanto al tuo nome.",
      },
      {
        id: "chi-e-stato",
        titolo: "Come vedo chi ha fatto una modifica?",
        testo: "In Amministrazione, “Chi ha fatto cosa”: trovi data, persona e operazione.",
        link: { href: "/admin/attivita", label: "Apri il registro" },
      },
      {
        id: "due-persone",
        titolo: "Possiamo usarlo in due nello stesso momento?",
        testo:
          "Sì. Se l'altra persona ha appena cambiato qualcosa e non lo vedi, ricarica la pagina. Evitate solo di correggere insieme la stessa scheda.",
      },
      {
        id: "copie",
        titolo: "I dati sono al sicuro?",
        testo:
          "Ogni notte parte una copia automatica. Prima di un lavoro grosso, come un'importazione, puoi farne una subito: Impostazioni, “Backup”, “Esegui backup ora”.",
        link: { href: "/admin/impostazioni", label: "Vai alle impostazioni" },
      },
    ],
  },
];
