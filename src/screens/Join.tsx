import { useState } from "react";
import { supabase } from "../lib/supabase";
import { storedName } from "../lib/format";
import { go } from "../App";
import { prefetchTable } from "../lib/useTable";
import { Brand } from "../components/Logo";

/** Entrar a una mesa con el código (o desde el QR, que trae el código en el link). */
export default function Join({ code: inviteCode }: { code?: string }) {
  const [manualCode, setManualCode] = useState("");
  const [name, setName] = useState(storedName.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    const c = (inviteCode ?? manualCode).trim().toUpperCase();
    const n = name.trim();
    if (!c) return setError("Escribe el código de la mesa.");
    if (!n) return setError("Escribe tu nombre para que la mesa sepa quién eres.");
    setBusy(true); setError(null);
    storedName.set(n);
    const { data, error } = await supabase.rpc("join_bill", { bill_code: c, member_name: n });
    if (!error) await prefetchTable(data as string);
    setBusy(false);
    if (error) return setError(error.message.includes("not found") ? "No encontramos una mesa abierta con ese código." : error.message);
    go(`/b/${data as string}`);
  }

  return (
    <main className="app">
      <header className="topbar"><Brand /></header>
      <form className="stack" style={{ gap: 20, marginTop: 24 }} onSubmit={(e) => { e.preventDefault(); void join(); }}>
        <div>
          <p className="eyebrow" style={{ marginBottom: 8 }}>{inviteCode ? `Mesa ${inviteCode.toUpperCase()}` : "Tengo un código"}</p>
          <h1 className="h-screen">Súmate a la mesa</h1>
          <p className="lede" style={{ marginTop: 10, fontSize: 15 }}>Solo pide tu nombre. Sin instalar nada, sin registrarte.</p>
        </div>
        {!inviteCode && (
          <label className="field-label">
            <span className="eyebrow">Código</span>
            <input className="field mono" value={manualCode} maxLength={8} placeholder="4F2K9A" autoCapitalize="characters" autoComplete="off"
              style={{ fontSize: 22, letterSpacing: ".08em" }} onChange={(e) => setManualCode(e.target.value.toUpperCase())} />
          </label>
        )}
        <label className="field-label">
          <span className="eyebrow">Tu nombre</span>
          <input className="field" autoFocus={!!inviteCode} value={name} maxLength={40} placeholder="Ej: Cata" autoComplete="given-name"
            onChange={(e) => setName(e.target.value)} />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
          {busy && <span className="spinner" />} Entrar
        </button>
      </form>
    </main>
  );
}
