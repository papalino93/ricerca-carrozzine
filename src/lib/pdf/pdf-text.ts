/**
 * I PDF usano Helvetica, il carattere standard incluso in ogni lettore, che
 * però conosce solo l'alfabeto dell'Europa occidentale: un nome come
 * "Ștefan" o "Małgorzata" usciva con segni a caso al posto delle lettere.
 * Le lettere fuori da quell'insieme diventano quelle di base ("Stefan",
 * "Malgorzata"), tutto il resto — accenti italiani ed euro compresi — resta
 * identico.
 */
const EXTRA_WINANSI = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
const SENZA_SCOMPOSIZIONE: Record<string, string> = {
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ħ: "h",
  Ħ: "H",
  ı: "i",
  "−": "-",
  "→": "->",
  "′": "'",
  "″": '"',
};

function supportato(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return c === 10 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || EXTRA_WINANSI.includes(ch);
}

export function pdfText(value: string | null | undefined): string {
  if (!value) return "";
  let out = "";
  for (const ch of String(value).normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ")) {
    if (supportato(ch)) out += ch;
    else if (SENZA_SCOMPOSIZIONE[ch]) out += SENZA_SCOMPOSIZIONE[ch];
    else {
      const base = ch.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
      out += [...base].filter(supportato).join("");
    }
  }
  return out;
}
