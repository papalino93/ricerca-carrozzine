import type { Metadata } from "next";
import Image from "next/image";
import "@/app/styles/accesso.css";

export const metadata: Metadata = { title: "Recupero accesso · Medical Center" };

export default function RecoveryLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="login-page">
      <section className="login-card accesso-solo" aria-labelledby="recovery-title">
        <div className="login-brand">
          <Image src="/medical-center-brand.png" alt="Medical Center" width={318} height={111} priority />
        </div>
        {children}
      </section>
    </main>
  );
}
