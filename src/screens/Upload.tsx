import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { compressImage } from "../lib/format";
import { go } from "../App";
import { loadDemoReceipt } from "../lib/demo";
import { prefetchTable } from "../lib/useTable";

type Phase = "pick" | "uploading" | "reading";

const X = <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>;
const GALLERY = <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>;
const UPLOAD = <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>;

/** Mobile = pantalla táctil sin puntero fino. En desktop no se muestra la vista de cámara. */
const MOBILE_Q = "(pointer: coarse) and (hover: none)";
function useIsMobile() {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(MOBILE_Q).matches);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_Q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

/** Paso 1 de 3: foto de la boleta. Mobile abre la cámara en vivo; desktop pide subir la imagen. */
export default function Upload({ billId, uid, receiptId }: { billId: string; uid: string; receiptId?: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pick");
  const [error, setError] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const suffix = receiptId ? `/${receiptId}` : "";
  const reviewPath = `/b/${billId}/revision${suffix}`;

  useEffect(() => { void prefetchTable(billId); }, [billId]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  async function read(file: Blob | undefined) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) { setError("Ese archivo no es una imagen."); return; }
    setError(null);
    setPreview(URL.createObjectURL(file));
    try {
      setPhase("uploading");
      const blob = await compressImage(file as File);
      const path = `${uid}/${billId}-${Date.now()}.jpg`;
      const up = await supabase.storage.from("receipts").upload(path, blob, { contentType: "image/jpeg", upsert: true });
      if (up.error) throw up.error;
      if (!receiptId) {
        const upd = await supabase.from("bills").update({ receipt_path: path }).eq("id", billId);
        if (upd.error) throw upd.error;
      }

      setPhase("reading");
      const { error } = await supabase.functions.invoke("parse-receipt", {
        body: receiptId ? { receipt: { id: receiptId, bill_id: billId, path } } : { bill_id: billId },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? (await ctx.json().catch(() => null))?.error : null;
        throw new Error(msg ?? error.message);
      }
      await prefetchTable(billId);
      go(`/b/${billId}/division${suffix}`);
    } catch (e) {
      setPhase("pick");
      setPreview(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function demo() {
    setError(null);
    setPhase("reading");
    try {
      await loadDemoReceipt(billId, receiptId);
      await prefetchTable(billId);
      go(`/b/${billId}/division${suffix}`);
    } catch (e) {
      setPhase("pick");
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const props = {
    reviewPath, equalPath: `/b/${billId}/pareja${suffix}`, closePath: receiptId ? `/b/${billId}` : "/salidas",
    step: receiptId ? "Otra boleta" : "Paso 1 de 3", phase, preview, error, read, demo,
  };
  return isMobile ? <CameraView {...props} /> : <DesktopView {...props} />;
}

type ViewProps = {
  reviewPath: string;
  equalPath: string;
  closePath: string;
  step: string;
  phase: Phase;
  preview: string | null;
  error: string | null;
  read: (f: Blob | undefined) => void;
  demo: () => void;
};

/* ---------------- Mobile: cámara en vivo ---------------- */

function CameraView({ reviewPath, equalPath, closePath, step, phase, preview, error, read, demo }: ViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [live, setLive] = useState(false);
  const [camError, setCamError] = useState(false);
  const busy = phase !== "pick";

  function stop() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLive(false);
  }

  // Abre la cámara trasera mientras no haya foto en curso.
  useEffect(() => {
    if (preview || busy) return;
    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) { setCamError(true); return; }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) { v.srcObject = stream; v.play().catch(() => {}); }
        setLive(true);
        setCamError(false);
      })
      .catch(() => { if (!cancelled) setCamError(true); });
    return () => { cancelled = true; stop(); };
  }, [preview, busy]);

  function shoot() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) { stop(); read(new File([b], "boleta.jpg", { type: "image/jpeg" })); } }, "image/jpeg", 0.92);
  }

  const status = phase === "uploading" ? "Subiendo la foto…"
    : phase === "reading" ? "Leyendo la boleta…"
    : error || preview ? null
    : camError ? "Toca el botón para abrir la cámara"
    : "Encuadra la boleta completa, con el total";

  return (
    <main className="cam">
      <header className="cam-top">
        <a href={`#${closePath}`} className="cam-round" aria-label="Cerrar">{X}</a>
        <h1>Foto de la boleta</h1>
        <span style={{ width: 44 }} aria-hidden="true" />
      </header>

      <div className="cam-view">
        {!preview && <video ref={videoRef} className="cam-video" playsInline muted autoPlay aria-hidden="true" />}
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
        <a href={`#${reviewPath}`}>Anotar a mano</a>
        <a href={`#${equalPath}`}>Partes iguales</a>
        <button type="button" disabled={busy} onClick={() => { stop(); demo(); }}>Probar sin boleta</button>
      </div>

      <div className="cam-controls">
        <label className={`cam-gallery${busy ? " off" : ""}`} aria-label="Elegir de la galería">
          {GALLERY}
          <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={(e) => { stop(); read(e.target.files?.[0]); }} />
        </label>
        {live && !busy ? (
          <button type="button" className="cam-shutter" aria-label="Tomar foto" onClick={shoot} />
        ) : (
          // Sin acceso a la cámara en vivo (o mientras sube): cae a la cámara nativa del sistema.
          <label className={`cam-shutter${busy ? " off" : ""}`} aria-label="Tomar foto">
            {busy ? <span className="spinner" style={{ width: 28, height: 28, color: "var(--ink)" }} /> : null}
            <input type="file" accept="image/*" capture="environment" disabled={busy} className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
          </label>
        )}
        <span style={{ width: 52 }} aria-hidden="true" />
      </div>
      <p className="cam-step">{step}</p>
    </main>
  );
}

/* ---------------- Desktop: subir imagen ---------------- */

function DesktopView({ reviewPath, equalPath, closePath, step, phase, preview, error, read, demo }: ViewProps) {
  const [over, setOver] = useState(false);
  const busy = phase !== "pick";

  // Pegar una captura con Ctrl+V también sirve.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if (busy) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith("image/"));
      const f = item?.getAsFile();
      if (f) read(f);
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [busy, read]);

  return (
    <main className="app up-desk">
      <header className="step-top">
        <a href={`#${closePath}`} className="icon-44" aria-label="Cerrar">{X}</a>
        <p className="eyebrow">{step}</p>
      </header>

      <div>
        <h1 style={{ fontSize: 28, lineHeight: 1.1, letterSpacing: "-.03em" }}>Sube la foto de la boleta</h1>
        <p className="lede" style={{ marginTop: 8 }}>Con la boleta completa y el total a la vista. La leemos sola.</p>
      </div>

      <label
        className={`drop${over ? " over" : ""}${busy ? " off" : ""}`}
        onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) read(e.dataTransfer.files?.[0]); }}
      >
        {preview ? (
          <>
            <img src={preview} alt="Foto de la boleta" />
            {phase === "reading" && <span className="scan" aria-hidden="true" />}
          </>
        ) : (
          <span className="drop-empty">
            <span className="drop-icon">{UPLOAD}</span>
            <strong>Arrastra la imagen aquí</strong>
            <span className="muted">o haz clic para elegirla · también puedes pegarla con Ctrl+V</span>
          </span>
        )}
        <input type="file" accept="image/*" disabled={busy} className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
      </label>

      {busy && (
        <p className="row" role="status" style={{ gap: 8, justifyContent: "center" }}>
          <span className="spinner" style={{ width: 16, height: 16 }} />
          {phase === "uploading" ? "Subiendo la foto…" : "Leyendo la boleta…"}
        </p>
      )}
      {error && <p className="drop-error" role="alert">No pudimos leerla: {error}. Prueba otra foto o anótala a mano.</p>}

      <a href={`#${reviewPath}`} className="btn btn-ghost btn-block">Anotar a mano</a>
      <a href={`#${equalPath}`} className="btn btn-ghost btn-block">Partes iguales, solo con el total</a>
      <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={demo}>Probar sin boleta (datos de ejemplo)</button>
    </main>
  );
}
