import { useState } from "react";
import { supabase, type Bill } from "../lib/supabase";
import { storedName } from "../lib/format";
import { go, Wordmark } from "../App";

export default function Home() {
  const [name, setName] = useState(storedName.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function newBill() {
    const n = name.trim();
    if (!n) return setError("Escribe tu nombre para que la mesa sepa quién eres.");
    setBusy(true); setError(null);
    storedName.set(n);
    const { data, error } = await supabase.rpc("create_bill", { host_name: n });
    setBusy(false);
    if (error) return setError(error.message);
    go(`/b/${(data as Bill).id}/boleta`);
  }

  return (
    <main className="app">
      <div className="topbar"><Wordmark /></div>

      <section className="panel stack" style={{ gap: 18, paddingTop: 32, paddingBottom: 28 }}>
        <span className="eyebrow">Divider</span>
        <h1>La cuenta es<br />de la mesa.</h1>
        <p className="muted" style={{ margin: 0 }}>
          Fotografía la boleta, comparte el link y cada uno toca lo que consumió. Las cuentas cuadran solas.
        </p>
        <label className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Tu nombre</span>
          <input className="field" value={name} maxLength={40} placeholder="Ej: Cata" autoComplete="given-name"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && newBill()} />
        </label>
        <button className="btn btn-primary btn-block" onClick={newBill} disabled={busy}>
          {busy ? <span className="spinner" /> : null} Nueva cuenta
        </button>
      </section>

      {error && <div className="error">{error}</div>}

      <section className="stack" style={{ gap: 8 }}>
        <div className="row"><span className="chip chip-brasa">Lo que falta</span><span className="chip chip-menta">Lo cubierto</span><span className="chip chip-indigo">La ronda</span></div>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>¿Te invitaron? Escanea el QR del anfitrión o abre su link.</p>
      </section>
    </main>
  );
}
