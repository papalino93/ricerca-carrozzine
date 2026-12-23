import type { Metadata } from "next";
import { FrontBar } from "@/components/FrontBar";
import { GuidaClient } from "@/components/GuidaClient";
import { GUIDA } from "@/lib/guida";
import "@/app/styles/guida.css";

export const metadata: Metadata = { title: "Guida — Medical Center" };

export default function GuidaPage() {
  return (
    <>
      <FrontBar />
      <div className="wrap wide">
        <header className="page-header">
          <h1>Guida</h1>
          <p className="sub">Come si fanno le cose di ogni giorno, passo per passo, e le domande frequenti.</p>
        </header>
        <GuidaClient capitoli={GUIDA} />
      </div>
    </>
  );
}
