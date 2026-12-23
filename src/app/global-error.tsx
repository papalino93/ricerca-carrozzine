"use client";

/**
 * Ultima rete di sicurezza: l'errore ha colpito il layout principale, quindi
 * qui non ci sono né fogli di stile né componenti del gestionale su cui
 * contare. Per questo è l'unica pagina con gli stili scritti a mano.
 */
export default function ErroreGenerale({ error }: { error: unknown }) {
  const codice = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  const pulsante: React.CSSProperties = {
    padding: "13px 22px",
    borderRadius: 12,
    border: "1px solid #175c22",
    background: "#175c22",
    color: "#fff",
    font: "inherit",
    fontWeight: 600,
    cursor: "pointer",
  };

  return (
    <html lang="it">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: 20,
          boxSizing: "border-box",
          background: "#f6f5ee",
          color: "#17301b",
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
        }}
      >
        <title>Errore — Medical Center</title>
        <main role="alert" style={{ maxWidth: 440, textAlign: "center" }}>
          <h1 style={{ margin: 0, fontSize: 24 }}>Il gestionale non si è aperto</h1>
          <p style={{ margin: "12px 0 24px", lineHeight: 1.55, color: "#5c6b5e" }}>
            Ricarica la pagina: di solito basta. I dati già salvati sono al sicuro. Se succede ancora, avvisa chi si
            occupa del gestionale.
          </p>
          {/* Ricarica completa invece di `retry`: se a rompersi è stato il
              layout, ripartire da zero è la strada più sicura. */}
          <button type="button" style={pulsante} onClick={() => window.location.reload()}>
            Ricarica la pagina
          </button>
          {codice ? <p style={{ marginTop: 24, fontSize: 12, color: "#5c6b5e" }}>Codice errore: {codice}</p> : null}
        </main>
      </body>
    </html>
  );
}
