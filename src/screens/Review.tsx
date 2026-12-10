import { useEffect, useMemo, useState } from "react";
import { supabase, type Bill, type Item } from "../lib/supabase";
import { money } from "../lib/format";
import { parseAmount } from "../../supabase/functions/parse-receipt/normalize.ts";
import { go, Wordmark } from "../App";

type Row = { key: string; kind: "item" | "discount"; name: string; qty: number; amount: string };

const toRow = (it: Item): Row => ({
  key: it.id, kind: it.kind, name: it.name, qty: it.qty, amount: String(Math.abs(it.line_total)),
});
const newKey = () => Math.random().toString(36).slice(2);

export default function Review({ billId }: { billId: string }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [totalText, setTotalText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [b, it] = await Promise.all([
        supabase.from("bills").select("*").eq("id", billId).single(),
        supabase.from("items").select("*").eq("bill_id", billId).order("position"),
      ]);
      if (b.error) setError(b.error.message);
      else {
        setBill(b.data as Bill);
        setTotalText(b.data.total != null ? String(b.data.total) : "");
      }
      const list = (it.data as Item[] | null) ?? [];
      setRows(list.length ? list.map(toRow) : [{ key: newKey(), kind: "item", name: "", qty: 1, amount: "" }]);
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
  const ok = diff === 0 && rows.some((r) => r.kind === "item" && parseAmount(r.amount));

  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const add = (kind: Row["kind"]) => setRows((rs) => [...rs, { key: newKey(), kind, name: kind === "discount" ? "Descuento" : "", qty: 1, amount: "" }]);

  async function save() {
    if (!ok || total == null) return;
    setSaving(true); setError(null);
    try {
      const clean = rows.filter((r) => parseAmount(r.amount));
      const del = await supabase.from("items").delete().eq("bill_id", billId);
      if (del.error) throw del.error;
      const ins = await supabase.from("items").insert(
        clean.map((r, i) => {
          const v = Math.abs(parseAmount(r.amount)!);
          return {
            bill_id: billId, kind: r.kind, position: r.kind === "item" ? i : 1000 + i,
            name: r.name.trim() || (r.kind === "item" ? "Ítem" : "Descuento"),
            qty: Math.max(1, r.qty || 1),
            unit_price: r.kind === "item" ? Math.round(v / Math.max(1, r.qty || 1)) : null,
            line_total: r.kind === "item" ? v : -v,
          };
        }),
      );
      if (ins.error) throw ins.error;
      const upd = await supabase.from("bills")
        .update({ total, discount_total: -discountSum, subtotal: itemsSum, status: "open" })
        .eq("id", billId);
      if (upd.error) throw upd.error;
      go(`/b/${billId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  if (loading) return <main className="app"><div className="topbar"><Wordmark /></div><div className="row muted"><span className="spinner" /> Cargando boleta…</div></main>;

  return (
    <main className="app">
      <div className="topbar"><Wordmark /><span className="eyebrow">Paso 2 de 3</span></div>

      <section className="panel stack" style={{ gap: 14 }}>
        <span className="eyebrow">{bill?.merchant ?? "Revisión"}</span>
        <h2>{bill?.parse_ok ? "Revisa que esté todo" : bill?.parse_ok === false ? "No cuadró. Ajustemos a mano" : "Ingresa la boleta"}</h2>
        <div className="totals" style={{ color: "var(--ink-on-panel)" }}>
          <span className="muted">Ítems</span><span>{money(itemsSum, currency)}</span>
          <span className="muted">Descuentos</span><span>−{money(discountSum, currency)}</span>
          <span className="muted">Suma</span><span>{money(computed, currency)}</span>
          <span className="muted" style={{ alignSelf: "center" }}>Total boleta</span>
          <input className="field mono" inputMode="numeric" value={totalText} placeholder="0" aria-label="Total impreso en la boleta"
            onChange={(e) => setTotalText(e.target.value)} style={{ width: 130, textAlign: "right", padding: "8px 10px" }} />
        </div>
        <div>
          {ok ? <span className="chip chip-menta">Cuadra</span>
            : diff == null ? <span className="chip chip-brasa">Falta el total</span>
            : <span className="chip chip-brasa">{diff > 0 ? `Faltan ${money(diff, currency)}` : `Sobran ${money(-diff, currency)}`}</span>}
        </div>
      </section>

      <section className="stack" style={{ gap: 4 }}>
        <div className="item eyebrow" style={{ borderBottom: 0, paddingBottom: 2 }}>
          <span>Cant.</span><span>Detalle</span><span style={{ textAlign: "right" }}>Monto</span><span />
        </div>
        <div className="items">
          {rows.map((r) => (
            <div key={r.key} className={`item ${r.kind}`}>
              {r.kind === "item"
                ? <input className="qty" inputMode="numeric" value={r.qty} aria-label="Cantidad"
                    onChange={(e) => update(r.key, { qty: parseInt(e.target.value.replace(/\D/g, ""), 10) || 0 })} />
                : <span className="mono" style={{ paddingLeft: 4 }}>−</span>}
              <input className="name" value={r.name} placeholder={r.kind === "item" ? "Ítem" : "Descuento"} aria-label="Detalle"
                onChange={(e) => update(r.key, { name: e.target.value })} />
              <input className="amt" inputMode="numeric" value={r.amount} placeholder="0" aria-label="Monto"
                onChange={(e) => update(r.key, { amount: e.target.value })} />
              <button className="icon-btn" onClick={() => remove(r.key)} aria-label={`Quitar ${r.name || "fila"}`}>×</button>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn btn-ghost btn-small" onClick={() => add("item")}>+ Ítem</button>
          <button className="btn btn-ghost btn-small" onClick={() => add("discount")}>+ Descuento</button>
          <span className="spacer" />
          <a href={`#/b/${billId}/boleta`} className="muted" style={{ fontSize: 14 }}>Otra foto</a>
        </div>
      </section>

      {error && <div className="error">{error}</div>}

      <div className="sticky-cta">
        <button className="btn btn-primary btn-block" onClick={save} disabled={!ok || saving}>
          {saving && <span className="spinner" />} Abrir la mesa
        </button>
      </div>
    </main>
  );
}
