/**
 * Riporta una riga del foglio nell'ordine di colonne che il codice si
 * aspetta, cercandole per NOME nell'intestazione vera del foglio.
 *
 * Il foglio conserva l'intestazione dell'ultima scrittura: dopo un
 * aggiornamento che aggiunge colonne, le righe già presenti hanno ancora
 * l'ordine vecchio. Leggerle per posizione farebbe scivolare ogni valore
 * nel campo accanto, senza nessun errore visibile.
 */
export function allineaColonne(
  intestazione: string[] | undefined,
  attese: readonly string[],
  riga: string[]
): string[] {
  const nomi = (intestazione ?? []).map((n) => (n ?? "").trim());
  // Nessuna intestazione riconoscibile: resta solo la posizione.
  if (!attese.some((n) => nomi.includes(n))) return riga;

  return attese.map((nome, i) => {
    const pos = nomi.indexOf(nome);
    if (pos !== -1) return riga[pos] ?? "";
    // Colonna rinominata a mano nel foglio: vale ancora la sua posizione.
    // Se invece lì c'è un'altra colonna nota, questa ancora non esiste.
    return nomi[i] && !attese.includes(nomi[i]) ? (riga[i] ?? "") : "";
  });
}
