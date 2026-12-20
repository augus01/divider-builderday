import { useEffect, useMemo, useState } from "react";
import { supabase, type Bill, type Item } from "../lib/supabase";
import { money } from "../lib/format";
import { canSaveReview, isMissingReviewAmount } from "../lib/review";
import { parseAmount } from "../../supabase/functions/parse-receipt/normalize.ts";
import { go } from "../App";
import { Brand } from "../components/Logo";
import { ModalSheet } from "../components/ModalSheet";

type Row = { key: string; id?: string; kind: "item" | "discount"; name: string; qty: number; amount: string };

const toRow = (it: Item): Row => ({
  key: it.id, id: it.id, kind: it.kind, name: it.name, qty: it.qty, amount: String(Math.abs(it.line_total)),
});
/** "EL MUELLE" → "El Muelle"; lo demás queda igual. */
const niceName = (m: string | null) =>
  !m ? "" : m === m.toUpperCase() ? m.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : m;
const newKey = () => Math.random().toString(36).slice(2);

const BACK = <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>;
const PEN = (c: string) => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg>;
const PLUS = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>;
const CHECK = <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>;

const AMOUNT_WARNING = <><span className="dot" style={{ width: 8, height: 8, background: "var(--brasa)" }} />Falta el monto</>;

/** Paso 2 de 3: revisar lo que leímos (o anotar a mano) y crear la salida. */
export default function Review({ billId }: { billId: string }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [totalText, setTotalText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<{ trigger: HTMLButtonElement; itemIds: string[] } | null>(null);

  useEffect(() => {
    (async () => {
      const [b, it] = await Promise.all([
        supabase.from("bills").select("*").eq("id", billId).single(),
        supabase.from("items").select("*").eq("bill_id", billId).order("position"),
      ]);
      const err = b.error ?? it.error;
      if (err) { setError(err.message); setLoading(false); return; }
      setBill(b.data as Bill);
      setTitle(niceName(b.data.merchant));
      setTotalText(b.data.total != null ? String(b.data.total) : "");
      const list = it.data as Item[];
      if (list.length) setRows(list.map(toRow));
      else { const k = newKey(); setRows([{ key: k, kind: "item", name: "", qty: 1, amount: "" }]); setEditing(k); }
      setLoading(false);
    })();
  }, [billId]);

  const currency = bill?.currency ?? "CLP";
  const { itemsSum, discountSum, computed } = useMemo(() => {
    let itemsSum = 0, discountSum = 0;
    for (const r of rows) {
      const v = Math.abs(parseAmount(r.amount) ?? 0);
      if (r.kind === "item") itemsSum += v; else discountSum += v;
    }
    return { itemsSum, discountSum, computed: itemsSum - discountSum };
  }, [rows]);
  const total = parseAmount(totalText);
  const diff = total == null ? null : total - computed;
  const totalError = computed < 0 ? "El descuento no puede superar la suma de los ítems."
    : total != null && total < 0 ? "El total impreso no puede ser negativo." : null;
  const matches = !totalError && diff === 0 && itemsSum > 0;
  const ok = !totalError && canSaveReview(rows, diff);
  const itemCount = rows.filter((r) => r.kind === "item").length;

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) => { setRows((rs) => rs.filter((r) => r.key !== key)); setEditing(null); };
  const add = (kind: Row["kind"]) => {
    const k = newKey();
    setRows((rs) => [...rs, { key: k, kind, name: kind === "discount" ? "Descuento" : "", qty: 1, amount: "" }]);
    setEditing(k);
  };

  async function save(trigger: HTMLButtonElement, confirmedIds: string[] = []) {
    if (!bill || !ok || total == null || saving) return;
    setSaving(true); setError(null);
    try {
      const clean = rows.filter((r) => parseAmount(r.amount));
      const { error } = await supabase.rpc("replace_receipt", {
        p_bill_id: billId,
        p_items: clean.map((r, i) => {
          const v = Math.abs(parseAmount(r.amount)!);
          return {
            id: r.id,
            kind: r.kind, position: r.kind === "item" ? i : 1000 + i,
            name: r.name.trim() || (r.kind === "item" ? "Ítem" : "Descuento"),
            qty: Math.max(1, r.qty || 1),
            unit_price: r.kind === "item" ? Math.round(v / Math.max(1, r.qty || 1)) : null,
            line_total: r.kind === "item" ? v : -v,
          };
        }),
        p_receipt: { total, discount_total: -discountSum, subtotal: itemsSum, status: "open", merchant: title.trim() || bill.merchant },
        p_confirmed_item_ids: confirmedIds,
      });
      if (error?.code === "PT409" && error.message === "receipt claims require confirmation") {
        const ids: string[] = JSON.parse(error.details);
        setWarning({ trigger, itemIds: [...confirmedIds, ...ids] });
        setSaving(false);
        return;
      }
      if (error) throw new Error(error.message);
      go(`/b/${billId}/qr`);
    } catch (e) {
      setWarning(null);
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  if (loading) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando boleta…</div></main>;

  const read = bill?.parse_ok != null;
  return (
    <main className="app" style={{ paddingTop: 16 }}>
      <header className="step-top">
        <a href={`#/b/${billId}/boleta`} className="icon-44" aria-label="Volver a la foto">{BACK}</a>
        <p className="eyebrow">Paso 2 de 3</p>
      </header>

      <div>
        <h1 style={{ fontSize: 30, lineHeight: 1.05, letterSpacing: "-.035em" }}>{read ? "Revisa la boleta" : "Anota los gastos"}</h1>
        <div className="row" style={{ marginTop: 14, gap: 12 }}>
          <div className="mini-receipt" aria-hidden="true"><span /><span style={{ width: "70%" }} /><span /><span style={{ width: "80%" }} /><span /></div>
          <p className="ink-2" style={{ fontSize: 14, lineHeight: 1.4 }}>
            {read
              ? `Leímos ${itemCount} ${itemCount === 1 ? "ítem" : "ítems"}. Toca uno para corregir el nombre, la cantidad o el precio.`
              : "Agrega cada gasto con su monto y el total que pagaron."}
          </p>
        </div>
      </div>

      <label className="field-label">
        <span className="eyebrow">Nombre de la salida</span>
        <input className="field" style={{ height: 48, borderRadius: 12 }} value={title} maxLength={60}
          placeholder="Ej: Comida en El Muelle" onChange={(e) => setTitle(e.target.value)} />
      </label>

      <div>
        <div className="topbar" style={{ minHeight: 0, marginBottom: 8 }}>
          <p className="eyebrow">{read ? "Lo que leímos" : "Gastos"}</p>
          <p className="eyebrow">{itemCount} {itemCount === 1 ? "ítem" : "ítems"}</p>
        </div>
        <div className="list">
          {rows.map((r) => {
            const v = parseAmount(r.amount);
            const missing = isMissingReviewAmount(r);
            const warningId = `review-amount-${r.key}`;
            if (editing === r.key) {
              return (
                <div key={r.key} className="edit-row">
                  <div className="edit-grid">
                    {r.kind === "item"
                      ? <label><span className="eyebrow">Cant.</span><input className="field mono" inputMode="numeric" value={r.qty || ""}
                          onChange={(e) => update(r.key, { qty: parseInt(e.target.value.replace(/\D/g, ""), 10) || 0 })} /></label>
                      : null}
                    <label style={{ gridColumn: r.kind === "item" ? undefined : "1 / 3" }}><span className="eyebrow">{r.kind === "item" ? "Detalle" : "Descuento"}</span>
                      <input className="field" autoFocus value={r.name} placeholder={r.kind === "item" ? "Ej: Lomo vetado" : "Descuento"}
                        onChange={(e) => update(r.key, { name: e.target.value })} /></label>
                    <label><span className="eyebrow">Monto</span><input className="field mono" inputMode="numeric" value={r.amount} placeholder="0"
                      aria-invalid={missing || undefined} aria-describedby={missing ? warningId : undefined}
                      onChange={(e) => update(r.key, { amount: e.target.value })} /></label>
                  </div>
                  {missing && <p id={warningId} className="row" style={{ gap: 6, fontSize: 13, color: "var(--brasa-ink)" }}>{AMOUNT_WARNING}</p>}
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => remove(r.key)}>Quitar</button>
                    <button className="btn btn-primary btn-sm" onClick={() => setEditing(null)}>Listo</button>
                  </div>
                </div>
              );
            }
            return (
              <button key={r.key} type="button" className={`read-row${missing ? " warn" : ""}`} onClick={() => setEditing(r.key)}
                aria-label={`Editar ${r.name || "ítem sin nombre"}`} aria-describedby={missing ? warningId : undefined}>
                <span className="read-line">
                  <span style={{ fontSize: 15, fontWeight: 500, color: r.kind === "discount" ? "var(--menta-ink)" : undefined }}>
                    {r.name || "Sin nombre"}{r.qty > 1 && <span className="muted" style={{ fontWeight: 400 }}> ×{r.qty}</span>}
                  </span>
                  <span className="row num" style={{ gap: 10, fontSize: 15, color: r.kind === "discount" ? "var(--menta-ink)" : undefined }}>
                    {!v ? "—" : `${r.kind === "discount" ? "−" : ""}${money(v, currency)}`}{PEN(missing ? "#c2370a" : "#9a9aa2")}
                  </span>
                </span>
                {missing && <span id={warningId} className="row" style={{ gap: 6, fontSize: 13, color: "var(--brasa-ink)" }}>{AMOUNT_WARNING}</span>}
              </button>
            );
          })}
        </div>
        <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: "wrap" }}>
          <button type="button" className="link-btn" onClick={() => add("item")}>{PLUS}Agregar un ítem que falta</button>
          <button type="button" className="link-btn" onClick={() => add("discount")}>{PLUS}Descuento</button>
        </div>
      </div>

      <div className="check-box">
        <div className="row num" style={{ gap: 6, fontSize: 13, color: "var(--ink-2)", flexWrap: "wrap" }}>
          <span>Suma de ítems {money(computed, currency)} ·</span>
          <label className="row" style={{ gap: 6 }}>Total impreso
            <input className="total-input mono" inputMode="numeric" value={totalText} placeholder="0" aria-label="Total impreso en la boleta"
              onChange={(e) => setTotalText(e.target.value)} />
          </label>
        </div>
        <p className="row" role="status" style={{ marginTop: 4, gap: 6, fontSize: 14, fontWeight: 500, color: matches ? "var(--menta-ink)" : "var(--brasa-ink)" }}>
          {totalError ?? (matches ? <>{CHECK}Cuadra con la boleta</>
            : diff == null ? "Falta el total impreso"
            : diff > 0 ? `Faltan ${money(diff, currency)} para cuadrar` : `Sobran ${money(-diff, currency)}`)}
        </p>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="sticky-cta">
        <button className="btn btn-primary btn-block" onClick={(e) => void save(e.currentTarget)} disabled={!bill || !ok || saving}>
          {saving && <span className="spinner" />} Todo bien, crear la salida
        </button>
      </div>

      {warning && (
        <ModalSheet labelledBy="receipt-warning-title" trigger={warning.trigger} onDismiss={() => setWarning(null)} dismissible={!saving}>
          <div className="sheet">
            <h2 id="receipt-warning-title">¿Quitar ítems con reclamos?</h2>
            <p className="ink-2">
              Al guardar, se quitarán los reclamos de los ítems eliminados. Los reclamos de los ítems que quedan se conservarán.
            </p>
            <button data-sheet-focus type="button" className="btn btn-ghost btn-block" disabled={saving}
              onClick={() => setWarning(null)}>Cancelar</button>
            <button type="button" className="btn btn-primary btn-block" disabled={saving}
              onClick={() => void save(warning.trigger, warning.itemIds)}>Quitar ítems y guardar</button>
          </div>
        </ModalSheet>
      )}
    </main>
  );
}
