const FUSO = "Europe/Rome";

/** Data e ora di Scandicci, qualunque sia il fuso di chi le calcola: il
 * server gira su UTC, e un portatile può avere l'orologio di un altro paese. */
export function oraDiScandicci(istante: Date): { giorno: string; data: string; ora: string } {
  const fmt = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("it-IT", { timeZone: FUSO, ...opts }).format(istante);
  return {
    giorno: fmt({ weekday: "long" }),
    data: fmt({ day: "numeric", month: "long" }),
    ora: fmt({ hour: "2-digit", minute: "2-digit" }),
  };
}
