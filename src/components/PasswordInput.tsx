"use client";

import { useState, type InputHTMLAttributes, type Ref } from "react";
import "@/app/styles/accesso.css";

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  id: string;
  ref?: Ref<HTMLInputElement>;
}

/** Campo password con "Mostra" e avviso di blocco maiuscole: le due cause più
 * comuni di una password giusta che sembra sbagliata. */
export function PasswordInput({ id, ref, "aria-describedby": describedBy, ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const capsId = `${id}-maiuscole`;

  function checkCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    // Il riempimento automatico genera eventi senza getModifierState.
    setCapsLock(e.getModifierState?.("CapsLock") ?? false);
  }

  return (
    <>
      <div className="accesso-password">
        <input
          {...props}
          id={id}
          ref={ref}
          type={visible ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={[describedBy, capsLock ? capsId : null].filter(Boolean).join(" ") || undefined}
          onKeyDown={checkCapsLock}
          onKeyUp={checkCapsLock}
          onBlur={() => setCapsLock(false)}
        />
        <button
          type="button"
          className="accesso-password-toggle"
          aria-pressed={visible}
          aria-label="Mostra password"
          aria-controls={id}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? "Nascondi" : "Mostra"}
        </button>
      </div>
      {capsLock ? (
        <p id={capsId} className="accesso-caps" role="status">
          Blocco maiuscole attivo
        </p>
      ) : null}
    </>
  );
}
