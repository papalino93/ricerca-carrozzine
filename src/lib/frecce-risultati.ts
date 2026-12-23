/**
 * Frecce su/giù tra una casella di ricerca e i suoi risultati (elementi con
 * `data-risultato`), da mettere come onKeyDown sul contenitore di entrambi.
 * Invio sulla casella apre il risultato solo se è l'unico: con più omonimi
 * scegliere il primo al posto dell'operatore sarebbe un errore.
 */
export function frecceNeiRisultati(e: React.KeyboardEvent<HTMLElement>): void {
  const target = e.target as HTMLElement;
  const voci = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-risultato]")];
  const nellaCasella = target instanceof HTMLInputElement;
  const attuale = voci.indexOf(target);
  if (!nellaCasella && attuale === -1) return;

  if (e.key === "Enter" && nellaCasella) {
    e.preventDefault();
    if (voci.length === 1) voci[0].click();
  } else if (e.key === "ArrowDown" && voci.length > 0) {
    e.preventDefault();
    voci[Math.min(attuale + 1, voci.length - 1)].focus();
  } else if (e.key === "ArrowUp" && !nellaCasella) {
    e.preventDefault();
    if (attuale === 0) e.currentTarget.querySelector<HTMLInputElement>("input.searchbox")?.focus();
    else voci[attuale - 1].focus();
  }
}
