import { supabase } from "./supabase";

/** Boleta de ejemplo para probar la app sin foto. Cuadra: ítems − descuento = total. */
const ITEMS: [name: string, qty: number, unit: number][] = [
  ["Pisco sour", 4, 5_990],
  ["Chorrillana grande", 1, 16_900],
  ["Empanadas de queso", 6, 1_800],
  ["Lomo a lo pobre", 2, 12_490],
  ["Ceviche mixto", 1, 11_990],
  ["Schop Kunstmann", 3, 4_500],
  ["Bebida", 2, 2_500],
  ["Papas fritas", 1, 5_900],
];
const DISCOUNT: [name: string, amount: number] = ["Happy hour 2x1 pisco", 11_980];

/** Carga la boleta de ejemplo en la cuenta, como si la hubiera leído la IA. */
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
    status: "review", merchant: "BAR LA DEMO", currency: "CLP",
    subtotal, discount_total: -DISCOUNT[1], total, parse_ok: true,
  }).eq("id", billId);
  if (upd.error) throw upd.error;
}
