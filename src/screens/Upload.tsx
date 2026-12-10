import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { compressImage } from "../lib/format";
import { go } from "../App";

type Phase = "pick" | "uploading" | "reading";

const X = <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
const GALLERY = <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>;

/** Paso 1 de 3: foto de la boleta. El disparador abre la cámara; al elegir la foto se lee sola. */
export default function Upload({ billId, uid }: { billId: string; uid: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function read(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreview(URL.createObjectURL(file));
    try {
      setPhase("uploading");
      const blob = await compressImage(file);
      const path = `${uid}/${billId}-${Date.now()}.jpg`;
      const up = await supabase.storage.from("receipts").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw up.error;
      const upd = await supabase.from("bills").update({ receipt_path: path }).eq("id", billId);
      if (upd.error) throw upd.error;

      setPhase("reading");
      const { error } = await supabase.functions.invoke("parse-receipt", { body: { bill_id: billId } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? (await ctx.json().catch(() => null))?.error : null;
        throw new Error(msg ?? error.message);
      }
      go(`/b/${billId}/revision`);
    } catch (e) {
      setPhase("pick");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const busy = phase !== "pick";
  const status = phase === "uploading" ? "Subiendo la foto…" : phase === "reading" ? "Leyendo la boleta…" : error ? null : preview ? null : "Encuadra la boleta completa, con el total";

  return (
    <main className="cam">
      <header className="cam-top">
        <a href="#/" className="cam-round" aria-label="Cerrar">{X}</a>
        <h1>Foto de la boleta</h1>
        <span style={{ width: 44 }} aria-hidden="true" />
      </header>

      <div className="cam-view">
        {preview ? <img src={preview} alt="Foto de la boleta" /> : null}
        <svg className="cam-frame" aria-hidden="true" viewBox="0 0 270 470" preserveAspectRatio="none" fill="none" stroke="var(--menta)" strokeWidth="4" strokeLinecap="round">
          <path d="M2 34V2h32M236 2h32v32M268 436v32h-32M34 468H2v-32" vectorEffect="non-scaling-stroke" />
        </svg>
        {phase === "reading" && <span className="scan" aria-hidden="true" />}
        {(status || error) && (
          <p className="cam-status" role="status">
            <span className="dot" style={{ width: 8, height: 8, background: error ? "var(--brasa)" : "var(--menta)" }} />
            {error ? "No pudimos leerla. Prueba otra foto o anótala a mano." : status}
          </p>
        )}
      </div>

      {error && <p className="cam-error">{error}</p>}

      <div className="cam-modes">
        <span className="on">Foto</span>
        <a href={`#/b/${billId}/revision`}>Anotar a mano</a>
      </div>

      <div className="cam-controls">
        <label className={`cam-gallery${busy ? " off" : ""}`} aria-label="Elegir de la galería">
          {GALLERY}
          <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
        </label>
        <label className={`cam-shutter${busy ? " off" : ""}`} aria-label="Tomar foto">
          {busy ? <span className="spinner" style={{ width: 28, height: 28, color: "var(--ink)" }} /> : null}
          <input type="file" accept="image/*" capture="environment" disabled={busy} className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
        </label>
        <span style={{ width: 52 }} aria-hidden="true" />
      </div>
      <p className="cam-step">Paso 1 de 3</p>
    </main>
  );
}
