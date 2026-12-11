import { supabase } from "./supabase";

/** Suscripciones de IA de una startup (mensual, de ejemplo) para probar la app sin foto. Cuadra: ítems − descuento = total. */
const ITEMS: [name: string, qty: number, unit: number][] = [
  ["Claude Max", 1, 95_000],
  ["ChatGPT Plus", 2, 19_000],
  ["Cursor Pro", 3, 19_000],
  ["GitHub Copilot Business", 3, 18_000],
  ["Midjourney Standard", 1, 29_000],
  ["ElevenLabs Creator", 1, 21_000],
  ["Perplexity Pro", 2, 19_000],
  ["Notion AI", 4, 9_500],
  ["Gemini Advanced", 1, 19_000],
  ["v0 Premium", 1, 19_000],
];
const DISCOUNT: [name: string, amount: number] = ["Créditos de startup", 30_000];

/** Carga la lista de ejemplo en la cuenta, como si la hubiera leído la IA. Cualquiera que entre a la mesa la puede marcar. */
export async function loadDemoReceipt(billId: string) {
  const subtotal = ITEMS.reduce((s, [, q, u]) => s + q * u, 0);
  const total = subtotal - DISCOUNT[1];
  const rows = [
    ...ITEMS.map(([name, qty, unit], i) => ({
      bill_id: billId, kind: "item", position: i, name, qty, unit_price: unit, line_total: qty * unit,
    })),
    { bill_id: billId, kind: "discount", position: 1000, name: DISCOUNT[0], qty: 1, unit_price: null, line_total: -DISCOUNT[1] },
  ];
  const del = await supabase.from("items").delete().eq("bill_id", billId);
  if (del.error) throw del.error;
  const ins = await supabase.from("items").insert(rows);
  if (ins.error) throw ins.error;
  const upd = await supabase.from("bills").update({
    status: "review", merchant: "Suscripciones de IA", currency: "CLP",
    subtotal, discount_total: -DISCOUNT[1], total, parse_ok: true,
  }).eq("id", billId);
  if (upd.error) throw upd.error;
}
