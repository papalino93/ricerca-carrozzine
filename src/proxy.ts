import { NextRequest, NextResponse } from "next/server";
import { requireBasicAuth, safeEqual } from "@/lib/basic-auth";
import {
  authCookieOptions,
  needsRevalidation,
  readSessionToken,
  revalidateSession,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/session";

const SITE_URL = "https://medical-center-scandicci.vercel.app";
const TITLE = "Medical Center";
const DESCRIPTION =
  "Gestionale per noleggio ausili, commesse, fidelity e anagrafica clienti a Scandicci.";

// I crawler delle anteprime social (WhatsApp, Facebook, Telegram, ecc.) non
// sanno autenticarsi con Basic Auth: senza login non ricevono altro che un
// 401, quindi condividere il link non mostra nessuna anteprima. Questi user
// agent sono pubblici e ben noti, e a loro serviamo solo una paginetta
// statica con i tag Open Graph (nessun dato del magazzino: lo stesso testo
// già presente nei metadata del sito, mai protetto).
const CRAWLER_UA =
  /facebookexternalhit|WhatsApp|Twitterbot|Slackbot|TelegramBot|LinkedInBot|Discordbot|SkypeUriPreview|Googlebot|bingbot/i;

function previewHtml(pageUrl: string): string {
  const image = `${SITE_URL}/og-image.png`;
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8" />
<meta name="robots" content="noindex, nofollow" />
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}" />
<meta property="og:title" content="${TITLE}" />
<meta property="og:description" content="${DESCRIPTION}" />
<meta property="og:url" content="${pageUrl}" />
<meta property="og:site_name" content="${TITLE}" />
<meta property="og:type" content="website" />
<meta property="og:locale" content="it_IT" />
<meta property="og:image" content="${image}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${TITLE}" />
<meta name="twitter:description" content="${DESCRIPTION}" />
<meta name="twitter:image" content="${image}" />
</head>
<body>${TITLE} — accesso riservato, richiede login.</body>
</html>`;
}

/**
 * Vero se una richiesta che modifica qualcosa arriva da un altro sito (CSRF):
 * una pagina ostile aperta nello stesso browser potrebbe altrimenti far
 * partire operazioni con le credenziali di chi sta lavorando.
 *
 * I browser dichiarano da soli la provenienza e le pagine non possono
 * falsificarla. Si guarda prima Sec-Fetch-Site, poi Origin per i browser più
 * vecchi. Se mancano entrambi non è un browser (curl, script, cron): lì non
 * ci sono cookie altrui da sfruttare e si prosegue con i controlli normali.
 */
function isCrossSiteWrite(req: NextRequest): boolean {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return false;
  const site = req.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host !== req.headers.get("host");
  } catch {
    return true; // Origin "null" o malformato
  }
}

// L'intera applicazione richiede l'autenticazione: non esiste nessuna area
// pubblica. Sono esclusi solo gli asset statici (icone, logo, immagine di
// preview, manifest PWA) che il browser scarica prima di poter presentare
// le credenziali e che non contengono dati aziendali, più la paginetta di
// anteprima per i crawler social (vedi sopra).
export default async function proxy(req: NextRequest) {
  if (isCrossSiteWrite(req)) {
    return NextResponse.json({ error: "Richiesta rifiutata: proviene da un altro sito." }, { status: 403 });
  }

  // Vercel Cron chiama /api/backup una volta al giorno senza Basic Auth:
  // qui si lascia passare solo con il segreto giusto (la rotta lo verifica
  // di nuovo per conto suo — difesa in profondità, come le altre rotte
  // sensibili). Senza questa eccezione il backup automatico riceverebbe
  // sempre 401 prima ancora di arrivare al gestore.
  if (req.nextUrl.pathname === "/api/backup") {
    const cronSecret = process.env.CRON_SECRET;
    // safeEqual (stessa usata in basic-auth.ts per le credenziali
    // d'ambiente), non "===": CRON_SECRET è un segreto di lunga durata come
    // le altre, con la stessa esposizione a un confronto non a tempo costante.
    if (cronSecret && safeEqual(req.headers.get("authorization") ?? "", `Bearer ${cronSecret}`)) {
      return NextResponse.next();
    }
    return NextResponse.json({ error: "Accesso non autorizzato" }, { status: 401 });
  }

  // Su qualunque pagina, non solo sulla home: condividendo un link diretto
  // a una scheda (es. /noleggi?q=N130C) l'anteprima deve comparire lo
  // stesso, non solo quando si condivide l'indirizzo nudo. Il testo e
  // l'immagine restano sempre gli stessi — sono gli stessi metadata già
  // pubblici del sito, mai dati del magazzino — cambia solo l'URL riportato
  // in og:url, che rispecchia la pagina realmente condivisa.
  if (CRAWLER_UA.test(req.headers.get("user-agent") ?? "")) {
    const pageUrl = `${SITE_URL}${req.nextUrl.pathname}${req.nextUrl.search}`;
    return new NextResponse(previewHtml(pageUrl), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const isLoginRoute =
    req.nextUrl.pathname === "/login" ||
    req.nextUrl.pathname === "/api/auth/login" ||
    req.nextUrl.pathname === "/api/auth/logout" ||
    req.nextUrl.pathname === "/api/auth/verify-2fa" ||
    req.nextUrl.pathname.startsWith("/recupero-accesso") ||
    req.nextUrl.pathname.startsWith("/api/auth/recovery/");
  if (isLoginRoute) return NextResponse.next();

  // Il token è autoconsistente (username + scadenza, firmato): valido non
  // vuol dire "l'account esiste ancora davvero". Senza ricontrollarlo mai,
  // rimuovere un utente o revocare un accesso non aveva alcun effetto sulle
  // sessioni già aperte fino alla scadenza naturale (fino a 12 ore). Non lo
  // si ricontrolla ad OGNI richiesta — sarebbe una chiamata a Google Sheets
  // su ogni pagina, immagine e chiamata API di chiunque stia lavorando — ma
  // solo ogni SESSION_REVALIDATE_MS di attività (vedi needsRevalidation).
  let sessionRevocata = false;
  const sessionPayload = readSessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (sessionPayload) {
    if (!needsRevalidation(sessionPayload)) {
      return NextResponse.next();
    }
    try {
      const renewed = await revalidateSession(sessionPayload);
      if (renewed) {
        // Token rinnovato con un nuovo "verificato il": la prossima
        // rivalidazione sarà tra SESSION_REVALIDATE_MS, non alla
        // richiesta successiva.
        const res = NextResponse.next();
        res.cookies.set(SESSION_COOKIE, renewed, authCookieOptions(SESSION_MAX_AGE));
        return res;
      }
      sessionRevocata = true;
    } catch {
      // Google Sheets non raggiungibile in questo momento: non è motivo per
      // disconnettere chi sta già lavorando. Il token non viene rinnovato,
      // quindi resta "da rivalidare" e si riprova alla prossima richiesta
      // utile, non fra 12 ore.
      return NextResponse.next();
    }
  }

  // Compatibilità per integrazioni o postazioni che inviano già
  // Authorization: Basic. In assenza dell'header non restituiamo più 401
  // con WWW-Authenticate, quindi il browser non apre la vecchia finestrella.
  //
  // trustSessionCookie: false — se siamo arrivati fin qui è perché sopra
  // NON c'era una sessione valida da rivalidare (nessun cookie, oppure
  // l'account risulta revocato): requireBasicAuth rileggerebbe altrimenti
  // lo stesso cookie di sessione e lo considererebbe comunque valido,
  // riammettendo un account appena revocato attraverso questo ramo.
  if (req.headers.get("authorization")?.startsWith("Basic ")) {
    const unauthorized = await requireBasicAuth(req, { trustSessionCookie: false });
    if (!unauthorized) return NextResponse.next();
  }

  if (req.nextUrl.pathname.startsWith("/api/")) {
    const res = NextResponse.json({ error: "Sessione scaduta: accedi di nuovo." }, { status: 401 });
    if (sessionRevocata) res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("next", `${req.nextUrl.pathname}${req.nextUrl.search}`);
  if (sessionRevocata) loginUrl.searchParams.set("motivo", "revocata");
  const res = NextResponse.redirect(loginUrl);
  if (sessionRevocata) res.cookies.delete(SESSION_COOKIE);
  return res;
}

// Il matcher deve essere una stringa statica (Next.js lo analizza a
// compile-time): niente variabili o template literal, vedi
// https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|favicon-32.png|apple-icon.png|icon-192.png|icon-512.png|logo.png|medical-center-brand.png|og-image.png|manifest.webmanifest|robots.txt).*)",
  ],
};
