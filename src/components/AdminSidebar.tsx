"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  IconAttivita,
  IconBanco,
  IconChiudi,
  IconClienti,
  IconCommessa,
  IconFascicoli,
  IconFidelity,
  IconGuida,
  IconImpostazioni,
  IconMagazzino,
  IconMenu,
  IconNoleggio,
} from "./ReceptionIcons";
import { LogoutButton } from "./LogoutButton";

// Gestione e configurazione (il "dietro le quinte"): il lavoro di ogni
// giorno al banco vive altrove, vedi il link "Operatore banco" più sotto —
// qui restano le stesse aree ma con il dettaglio in più che serve per la
// configurazione (tariffe, controllo qualità sulle commesse, ecc.).
const NAV_ITEMS = [
  { href: "/admin", label: "Magazzino", icon: <IconMagazzino /> },
  { href: "/admin/registro", label: "Registro noleggi", icon: <IconNoleggio /> },
  { href: "/admin/importa-noleggi", label: "Importa noleggi", icon: <IconNoleggio /> },
  { href: "/admin/commesse", label: "Commesse", icon: <IconCommessa /> },
  { href: "/admin/fascicoli", label: "Fascicolazioni Plantari", icon: <IconFascicoli /> },
  { href: "/admin/clienti", label: "Clienti", icon: <IconClienti /> },
  { href: "/admin/fidelity", label: "Fidelity", icon: <IconFidelity /> },
  { href: "/admin/attivita", label: "Chi ha fatto cosa", icon: <IconAttivita /> },
];

const SETTINGS_HREF = "/admin/impostazioni";

function isActive(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
}

export function AdminSidebar() {
  const pathname = usePathname();
  // Solo su schermi stretti: su desktop il pulsante resta nascosto via CSS
  // e il menu è sempre visibile come prima (vedi media query in globals.css).
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setOpen(false);
      toggleRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const section =
    pathname === SETTINGS_HREF
      ? "Impostazioni"
      : (NAV_ITEMS.find((item) => isActive(pathname, item.href))?.label ?? "Amministrazione");

  function ariaCurrent(href: string) {
    if (!isActive(pathname, href)) return undefined;
    return pathname === href ? ("page" as const) : ("true" as const);
  }

  return (
    <>
      <a href="#contenuto" className="skip-link">
        Vai al contenuto
      </a>
      <aside className="admin-sidebar" aria-label="Menu amministrazione">
        <div className="admin-sidebar-top">
          <Link href="/" className="admin-sidebar-brand" onClick={() => setOpen(false)}>
            {/* Versione bianca del marchio: la sidebar è verde scuro, quindi qui
                serve il logo in negativo, non quello a colori caricato da
                Impostazioni (usato invece sulle pagine a sfondo chiaro). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/medical-center-brand.png" alt="Medical Center, vai alla home" width={86} height={30} />
            <p className="eyebrow">Amministrazione</p>
          </Link>
          {/* Solo su telefono e tablet, dove il menu è chiuso e senza questa
              scritta non si saprebbe in quale sezione ci si trova. */}
          <span className="admin-sidebar-section">{section}</span>
          <button
            type="button"
            ref={toggleRef}
            className="admin-sidebar-toggle"
            aria-expanded={open}
            aria-controls="admin-sidebar-menu"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <IconChiudi /> : <IconMenu />}
            {open ? "Chiudi" : "Menu"}
          </button>
        </div>
        <div id="admin-sidebar-menu" className={`admin-sidebar-menu ${open ? "open" : ""}`}>
          <nav aria-label="Sezioni dell'amministrazione">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`admin-sidebar-link ${isActive(pathname, item.href) ? "active" : ""}`}
                aria-current={ariaCurrent(item.href)}
                onClick={() => setOpen(false)}
              >
                <span className="admin-sidebar-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="admin-sidebar-divider" />
          <Link href="/" className="admin-sidebar-link muted" onClick={() => setOpen(false)}>
            <span className="admin-sidebar-icon" aria-hidden="true">
              <IconBanco />
            </span>
            Operatore banco ↗
          </Link>
          {/* Dentro al menu, non fuori: su telefono il menu si chiude e questo
              resterebbe l'unica voce visibile accanto al logo. In fondo alla
              sidebar ci va comunque su desktop, grazie a margin-top: auto. */}
          <div className="admin-sidebar-footer">
            <Link
              href={SETTINGS_HREF}
              className={`admin-sidebar-link muted ${isActive(pathname, SETTINGS_HREF) ? "active" : ""}`}
              aria-current={ariaCurrent(SETTINGS_HREF)}
              onClick={() => setOpen(false)}
            >
              <span className="admin-sidebar-icon" aria-hidden="true">
                <IconImpostazioni />
              </span>
              Impostazioni
            </Link>
            <Link href="/guida" className="admin-sidebar-link muted" onClick={() => setOpen(false)}>
              <span className="admin-sidebar-icon" aria-hidden="true">
                <IconGuida />
              </span>
              Guida
            </Link>
            <LogoutButton
              className="admin-sidebar-link muted admin-sidebar-logout"
              onLogout={() => setOpen(false)}
            />
          </div>
        </div>
        {open ? (
          <div className="admin-sidebar-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
        ) : null}
      </aside>
      <span id="contenuto" className="skip-target" tabIndex={-1} />
    </>
  );
}
