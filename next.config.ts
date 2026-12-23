import type { NextConfig } from "next";

// Radunato qui in fase di build (Vercel imposta VERCEL_GIT_COMMIT_SHA senza
// bisogno di attivare "Automatically expose System Environment Variables":
// quel toggle serve solo per l'ambiente delle funzioni a runtime, non per la
// build) e passato al client tramite NEXT_PUBLIC_*, per il piccolo indicatore
// di versione in fondo alla pagina (vedi BuildInfo.tsx): serve a distinguere
// a colpo d'occhio se quello che si sta guardando è davvero l'ultimo deploy.

// Protezioni di base che il browser applica da sé, valide su ogni risposta.
// Volutamente niente Content-Security-Policy completa: andrebbe prima
// provata su PDF, firma e stampa. "frame-ancestors" riguarda solo chi può
// incorniciare il sito, quindi non tocca nulla di ciò che le pagine caricano.
const securityHeaders = [
  // Il browser non prova a indovinare il tipo di un file caricato.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Nessun altro sito può mostrare il gestionale dentro una propria pagina
  // per farci cliccare chi è già collegato.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  // Gli indirizzi contengono nomi di clienti (/clienti/…): non devono
  // arrivare ad altri siti quando si segue un link verso l'esterno.
  { key: "Referrer-Policy", value: "same-origin" },
  // Mai usati qui. Scattare una foto dal telefono passa dal selettore di
  // file del sistema, che non dipende da questa regola.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  // Non dichiara a chiunque quale software gira sul server.
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // Marchio e icone compaiono su ogni pagina e non cambiano quasi mai:
        // senza questo il browser li richiede al server a ogni apertura.
        source: "/:file(medical-center-brand.png|logo.png|favicon-32.png|apple-icon.png|icon-192.png|icon-512.png)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
    ];
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.npm_package_version ?? "1.0.23",
    NEXT_PUBLIC_BUILD_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7),
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
};

export default nextConfig;
