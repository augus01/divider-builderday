import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { compressImage } from "../lib/format";
import { go, Wordmark } from "../App";

type Phase = "pick" | "uploading" | "reading";

export default function Upload({ billId, uid }: { billId: string; uid: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  async function read() {
    if (!file) return;
    setError(null);
    try {
      setPhase("uploading");
      const blob = await compressImage(file);
      const path = `${uid}/${billId}-${Date.now()}.jpg`;
      const up = await supabase.storage.from("receipts").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw up.error;
      const upd = await supabase.from("bills").update({ receipt_path: path }).eq("id", billId);
      if (upd.error) throw upd.error;

      setPhase("reading");
      const { data, error } = await supabase.functions.invoke("parse-receipt", { body: { bill_id: billId } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? (await ctx.json().catch(() => null))?.error : null;
        throw new Error(msg ?? error.message);
      }
      void data;
      go(`/b/${billId}/revision`);
    } catch (e) {
      setPhase("pick");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const busy = phase !== "pick";

  return (
    <main className="app">
      <div className="topbar"><Wordmark /><span className="eyebrow">Paso 1 de 3</span></div>

      <section className="panel stack" style={{ gap: 16 }}>
        <span className="eyebrow">Boleta</span>
        <h2>Fotografía la boleta</h2>
        <p className="muted" style={{ margin: 0 }}>Que se vea completa, de arriba a abajo, con el total.</p>

        <label className="drop" aria-label="Elegir foto de la boleta">
          {preview ? (
            <>
              <img src={preview} alt="Vista previa de la boleta" />
              {phase === "reading" && <span className="scan" aria-hidden />}
            </>
          ) : (
            <div className="stack" style={{ alignItems: "center", gap: 8, padding: 24 }}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
                <path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" />
              </svg>
              <strong>Tomar foto o elegir</strong>
              <span className="muted" style={{ fontSize: 14 }}>JPG, PNG o WebP</span>
            </div>
          )}
          {!busy && <input type="file" accept="image/*" capture="environment" onChange={(e) => pick(e.target.files?.[0])} />}
        </label>

        <button className="btn btn-primary btn-block" onClick={read} disabled={!file || busy}>
          {busy && <span className="spinner" />}
          {phase === "uploading" ? "Subiendo…" : phase === "reading" ? "Leyendo la boleta…" : "Leer boleta"}
        </button>
        {preview && !busy && <span className="muted" style={{ fontSize: 14, textAlign: "center" }}>Toca la foto para cambiarla</span>}
      </section>

      {error && (
        <div className="stack">
          <div className="error">{error}</div>
          <button className="btn btn-ghost btn-block" onClick={() => go(`/b/${billId}/revision`)}>Ingresar a mano</button>
        </div>
      )}
    </main>
  );
}
