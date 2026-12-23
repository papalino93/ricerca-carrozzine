/** Oltre questa attesa non si aspetta più chi sta davanti: una chiamata a
 * Google rimasta appesa non deve bloccare i salvataggi di tutti gli altri. */
const ATTESA_MASSIMA_MS = 15_000;

/**
 * Crea una "fila": le operazioni che ci passano dentro si eseguono una alla
 * volta, nell'ordine di arrivo.
 *
 * Serve alle scritture "leggi, modifica, riscrivi" su Google Sheets, che non
 * ha transazioni: senza fila, due richieste quasi simultanee partono dalla
 * stessa lettura e la seconda cancella (o riassegna) il lavoro della prima.
 *
 * LIMITE: la fila vive nella memoria di una singola istanza del server. Su
 * Vercel due istanze diverse possono ancora accavallarsi: è una protezione in
 * più, non una transazione vera.
 */
export function creaFila() {
  let ultima: Promise<unknown> = Promise.resolve();
  return function inFila<T>(operazione: () => Promise<T>): Promise<T> {
    const precedente = ultima;
    const corrente = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        precedente,
        new Promise((resolve) => {
          timer = setTimeout(resolve, ATTESA_MASSIMA_MS);
        }),
      ]);
      clearTimeout(timer);
      return operazione();
    })();
    ultima = corrente.catch(() => {});
    return corrente;
  };
}
