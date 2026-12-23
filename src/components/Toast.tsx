"use client";

interface ToastProps {
  message: string | null;
}

// Notifica temporanea per confermare un'operazione (salvato, eliminato,
// stato aggiornato...). Il chiamante gestisce il proprio stato/timer, vedi
// showToast negli altri componenti.
//
// Il contenitore resta sempre nella pagina, anche vuoto: i lettori di
// schermo annunciano solo ciò che cambia dentro una regione che conoscevano
// già. Se comparisse insieme al messaggio, l'esito non verrebbe letto.
export function Toast({ message }: ToastProps) {
  return (
    <div className="toast-region" role="status" aria-live="polite" aria-atomic="true">
      {message ? (
        <div className="toast" key={message}>
          {message}
        </div>
      ) : null}
    </div>
  );
}
