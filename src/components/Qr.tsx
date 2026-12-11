import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";

export function joinUrl(code: string) {
  return `${location.origin}${location.pathname}#/m/${code}`;
}

/** QR real del link para unirse a la mesa. */
export function Qr({ value, label }: { value: string; label: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { path: d, size: n };
  }, [value]);
  return (
    <div className="qr">
      <svg role="img" aria-label={label} viewBox={`-2 -2 ${size + 4} ${size + 4}`} shapeRendering="crispEdges">
        <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#ffffff" />
        <path d={path} fill="#0a0a0b" />
      </svg>
    </div>
  );
}

const SHARE_ICON = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>;

/** Comparte el link de la mesa con el menú nativo; si no existe, lo copia. */
export function ShareLink({ url, text }: { url: string; text: string }) {
  const [note, setNote] = useState<string | null>(null);
  const flash = (t: string) => { setNote(t); window.setTimeout(() => setNote(null), 2000); };
  async function share() {
    try {
      if (navigator.share) { await navigator.share({ title: "Divider", text, url }); return; }
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
    try { await navigator.clipboard.writeText(url); flash("Link copiado"); } catch { flash(url); }
  }
  return (
    <div className="stack" style={{ gap: 6 }}>
      <button type="button" className="btn btn-ghost btn-block" onClick={share}>{SHARE_ICON}Compartir link</button>
      <p role="status" className="eyebrow" style={{ textAlign: "center", minHeight: 16, color: "var(--menta-ink)", overflowWrap: "anywhere" }}>{note}</p>
    </div>
  );
}
