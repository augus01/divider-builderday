import { supabase } from "./supabase";

/** Lista de compras de ejemplo (una startup) para probar la app sin foto. Cuadra: ítems − descuento = total. */
const ITEMS: [name: string, qty: number, unit: number][] = [
  ["Pizzas para el demo day", 4, 12_990],
  ["Café de grano 1 kg", 2, 14_500],
  ["Energéticas x24", 1, 28_900],
  ["Polerones con el logo", 5, 18_000],
  ["Stickers del logo", 1, 15_000],
  ["Dominio .ai (1 año)", 1, 72_000],
  ["Adaptador USB-C a HDMI", 2, 9_990],
  ["Post-its y plumones", 1, 8_490],
  ["Pizarra blanca", 1, 34_990],
  ["Cervezas para el after", 2, 16_990],
];
const DISCOUNT: [name: string, amount: number] = ["Cupón primera compra", 20_000];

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
    status: "review", merchant: "Compras de la startup", currency: "CLP",
    subtotal, discount_total: -DISCOUNT[1], total, parse_ok: true,
  }).eq("id", billId);
  if (upd.error) throw upd.error;
}
