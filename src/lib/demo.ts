import { supabase } from "./supabase";

type DemoReceipt = {
  merchant: string;
  items: [name: string, qty: number, unit: number][];
  discount?: [name: string, amount: number];
};

/** Boletas de ejemplo para probar la app sin foto: pocos ítems, montos redondos y total de hasta $20.000. */
export const DEMO_RECEIPTS: DemoReceipt[] = [
  { merchant: "Café La Esquina", items: [["Cappuccino", 2, 2_500], ["Jugo natural", 1, 3_000], ["Medialuna", 2, 1_000]] },
  { merchant: "Picada Don Lucho", items: [["Cazuela", 1, 6_000], ["Pastel de choclo", 1, 7_000], ["Bebida", 2, 1_500]] },
  {
    merchant: "Pizzería El Horno",
    items: [["Pizza napolitana", 1, 10_000], ["Papas fritas", 1, 4_000], ["Limonada", 2, 2_000]],
    discount: ["Promo almuerzo", 2_000],
  },
  { merchant: "Fuente La Chilena", items: [["Completo italiano", 3, 3_000], ["Churrasco", 1, 5_000], ["Cerveza", 2, 3_000]] },
];

const nextIndex = {
  get: () => { try { return Number(localStorage.getItem("divider:demo")) || 0; } catch { return 0; } },
  set: (i: number) => { try { localStorage.setItem("divider:demo", String(i)); } catch { /* sin storage */ } },
};

/** Carga una boleta de ejemplo en la cuenta, como si la hubiera leído la IA. Cada llamada usa la siguiente de la lista. */
export async function loadDemoReceipt(billId: string, receiptId?: string) {
  const index = nextIndex.get() % DEMO_RECEIPTS.length;
  const { merchant, items, discount } = DEMO_RECEIPTS[index];
  const subtotal = items.reduce((s, [, q, u]) => s + q * u, 0);
  const discountTotal = discount ? -discount[1] : 0;
  const rows = [
    ...items.map(([name, qty, unit], i) => ({
      kind: "item", position: i, name, qty, unit_price: unit, line_total: qty * unit,
    })),
    ...(discount ? [{ kind: "discount", position: 1000, name: discount[0], qty: 1, unit_price: null, line_total: discountTotal }] : []),
  ];
  const { error } = await supabase.rpc("replace_receipt", {
    p_bill_id: billId,
    p_receipt_id: receiptId ?? null,
    p_items: rows,
    p_receipt: {
      status: "review", merchant, currency: "CLP",
      subtotal, discount_total: discountTotal, total: subtotal + discountTotal, parse_ok: true,
    },
  });
  if (error) throw new Error(error.message);
  nextIndex.set((index + 1) % DEMO_RECEIPTS.length);
}
