const BASE = "http://interno.invalid";

/**
 * Dove andare dopo l'accesso, a partire dal parametro "next" dell'indirizzo:
 * solo pagine del gestionale. Chiunque può preparare un link a /login con il
 * suo "next", e controllare che inizi con "/" non basta: i browser leggono
 * anche "/\sito.it" e "/.//sito.it" come indirizzi di un altro sito.
 */
export function safeNext(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.includes("\\")) return "/";
  try {
    const url = new URL(raw, BASE);
    const path = `${url.pathname}${url.search}${url.hash}`;
    if (url.origin !== BASE || path.startsWith("//")) return "/";
    if (/^\/(login|recupero-accesso|api)(\/|$)/.test(url.pathname)) return "/";
    return path;
  } catch {
    return "/";
  }
}
