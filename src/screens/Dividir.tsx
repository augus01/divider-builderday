import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { prefetchTable, useTable } from "../lib/useTable";
import { money } from "../lib/format";
import { niceName } from "../lib/review";
import { go } from "../App";
import { Brand } from "../components/Logo";
import { LogoLoader } from "../components/LogoLoader";

const BACK = <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>;
const NEXT = <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>;

/** Paso 2 de 3, recién leída la boleta: partes iguales (se guarda de inmediato) o por ítem (sigue a la revisión). */
export default function Dividir({ billId, receiptId }: { billId: string; receiptId?: string }) {
  const { data, error: loadError } = useTable(billId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suffix = receiptId ? `/${receiptId}` : "";
  const photoPath = `/b/${billId}/boleta${suffix}`;
  const totalPath = `/b/${billId}/pareja${suffix}`;

  const receipt = data && (receiptId ? data.receipts.find((r) => r.id === receiptId) : data.receipts[0]);
  const missing = data !== null && !receipt;
  useEffect(() => { if (missing) location.replace(`#${photoPath}`); }, [missing, photoPath]);

  if (loadError) return <main className="app"><header className="topbar"><Brand /></header><div className="error">{loadError}</div></main>;
  if (!data || !receipt) return <LogoLoader label="Cargando boleta…" />;

  const { bill, receipts } = data;
  const { total } = receipt;
  const items = data.items.filter((i) => i.receipt_id === receipt.id);
  const itemCount = items.filter((i) => i.kind === "item").length;
  const merchant = niceName(receipt.merchant);
  const hasTotal = total != null && total > 0;

  async function splitEqually() {
    if (!receipt || saving) return;
    if (!hasTotal) return go(totalPath);
    setSaving(true); setError(null);
    // Los ítems leídos se conservan por si después prefieren dividir por ítem.
    const { error } = await supabase.rpc("replace_receipt", {
      p_bill_id: billId,
      p_receipt_id: receipt.id,
      p_items: items.map(({ id, kind, position, name, qty, unit_price, line_total }) => ({ id, kind, position, name, qty, unit_price, line_total })),
      p_receipt: { status: "open", split_mode: "equal", merchant: merchant || null, total, subtotal: total, discount_total: 0 },
    });
    const failed = error?.message ?? await prefetchTable(billId);
    if (failed) { setError(failed); setSaving(false); return; }
    go(receiptId ? `/b/${billId}` : `/b/${billId}/qr`);
  }

  return (
    <main className="app" style={{ paddingTop: 16 }}>
      <header className="step-top">
        <a href={`#${photoPath}`} className="icon-44" aria-label="Volver a la foto">{BACK}</a>
        <p className="eyebrow">{receipt !== receipts[0] ? "Otra boleta" : "Paso 2 de 3"}</p>
      </header>

      <div className="choice-total">
        <p className="eyebrow">{merchant ? `Total · ${merchant}` : "Total de la boleta"}</p>
        <p className="amount num">{hasTotal ? money(total, bill.currency) : "—"}</p>
        {!hasTotal && <p className="warn" role="status">No pudimos leer el total.</p>}
        {hasTotal && receipt.parse_ok === false && <p className="warn" role="status">Los ítems no suman este total. Compáralo con la boleta.</p>}
        <a href={`#${totalPath}`} className="link-btn">{hasTotal ? "Corregir el total" : "Anotar el total"}</a>
      </div>

      <h1 style={{ fontSize: 28, lineHeight: 1.1, letterSpacing: "-.03em" }}>¿Cómo la dividen?</h1>

      <div className="stack" style={{ gap: 12 }}>
        <button type="button" className="choice choice-equal" disabled={saving} onClick={splitEqually}>
          <span>
            <strong>Partes iguales</strong>
            <span className="tag">Directo a jugar</span>
            <span className="desc">Se divide parejo entre todos los que entren. Nadie marca nada.</span>
          </span>
          {saving ? <span className="spinner" /> : NEXT}
        </button>
        <button type="button" className="choice" disabled={saving} onClick={() => go(`/b/${billId}/items${suffix}`)}>
          <span>
            <strong>Por ítem</strong>
            <span className="tag">Cada uno marca lo suyo</span>
            <span className="desc">{itemCount > 0 ? `Revisas ${itemCount === 1 ? "el ítem que leímos" : `los ${itemCount} ítems que leímos`} y cada uno reclama lo que pidió.` : "Anotas los ítems y cada uno reclama lo que pidió."}</span>
          </span>
          {NEXT}
        </button>
      </div>

      {error && <div className="error" role="alert">{error}</div>}
    </main>
  );
}
