import { describe, it, expect } from "vitest";
import { computeSplit, closingAmounts, settleUp, type Member } from "./split";
import type { Item, Receipt } from "./supabase";

const m = (u: string): Member => ({ bill_id: "b", user_id: u, name: u, is_host: u === "a" });
const it_ = (id: string, total: number, kind: Item["kind"] = "item"): Item =>
  ({ id, bill_id: "b", receipt_id: "r", kind, name: id, qty: 1, unit_price: null, line_total: total, position: 0 });
const receipt = (total: number | null, extra: Partial<Receipt> = {}): Receipt =>
  ({ id: "r", bill_id: "b", status: "open", split_mode: "items", merchant: null, total, parse_ok: null, ...extra });
const claim = (item_id: string, user_id: string) => ({ item_id, user_id, bill_id: "b", shares: 1 });

describe("computeSplit", () => {
  it("reparte el total de la línea y asigna el resto igual aunque cambie el orden de los reclamos", () => {
    const items = [{ ...it_("pizza", 8000), qty: 2 }];
    const claims = ["c", "a", "b"].map((u) => claim("pizza", u));
    const members = ["a", "b", "c"].map(m);
    const s = computeSplit(items, claims, members, [receipt(8000)]);
    expect(s.byItem.pizza).toEqual([
      { userId: "a", amount: 2667, fraction: 1 / 3 },
      { userId: "b", amount: 2667, fraction: 1 / 3 },
      { userId: "c", amount: 2666, fraction: 1 / 3 },
    ]);
    expect(s.owed).toEqual({ a: 2667, b: 2667, c: 2666 });
    expect(s.assigned).toBe(8000);
    expect(computeSplit(items, [...claims].reverse(), members, [receipt(8000)])).toEqual(s);
  });

  it("ignora reclamos ajenos y mantiene el orden de los ítems y los reclamos del mismo usuario", () => {
    const items = [it_("z", 5), it_("x", 1), it_("d", -1, "discount"), it_("y", 3)];
    const claims = [
      claim("x", "b"), claim("z", "b"), claim("y", "outsider"), claim("d", "a"),
      claim("x", "a"), { ...claim("z", "b"), shares: 2 }, claim("z", "a"), claim("other", "b"),
    ];
    const s = computeSplit(items, claims, [m("b"), m("a")], [receipt(null)]);

    expect(Object.keys(s.byItem)).toEqual(["z", "x"]);
    expect(s).toEqual({
      owed: { b: 3, a: 2 },
      lines: {
        b: [{ name: "z", fraction: 1 / 4 }, { name: "z", fraction: 1 / 2 }, { name: "x", fraction: 1 / 2 }],
        a: [{ name: "z", fraction: 1 / 4 }, { name: "x", fraction: 1 / 2 }],
      },
      byItem: {
        z: [
          { userId: "a", amount: 1, fraction: 1 / 4 },
          { userId: "b", amount: 1, fraction: 1 / 4 },
          { userId: "b", amount: 3, fraction: 1 / 2 },
        ],
        x: [{ userId: "a", amount: 1, fraction: 1 / 2 }, { userId: "b", amount: 0, fraction: 1 / 2 }],
      },
      tableTotal: 8,
      assigned: 5,
      missing: 3,
      itemCount: 3,
      done: false,
      ownedCount: 2,
    });
  });

  it("desempata el descuento en el orden de los miembros", () => {
    const items = [it_("x", 1), it_("y", 1), it_("d", -1, "discount")];
    const s = computeSplit(items, [claim("x", "a"), claim("y", "b")], [m("b"), m("a")], [receipt(null)]);
    expect(Object.entries(s.owed)).toEqual([["b", 0], ["a", 1]]);
  });
});

describe("closingAmounts", () => {
  it("suma propina redondeada por persona", () => {
    const members = [m("a"), m("b")];
    const s = computeSplit([it_("x", 10000), it_("y", 5005)], [claim("x", "a"), claim("y", "b")], members, [receipt(15005)]);
    expect(closingAmounts(s, members, 10)).toEqual({ a: 11000, b: 5506 });
  });

  it("miembro sin reclamos queda en 0", () => {
    const members = [m("a"), m("c")];
    const s = computeSplit([it_("x", 8000)], [claim("x", "a")], members, [receipt(8000)]);
    expect(closingAmounts(s, members, 0)).toEqual({ a: 8000, c: 0 });
  });

  it("la suma nunca es menor al total de la mesa", () => {
    const members = [m("a"), m("b")];
    const items = [it_("x", 9999), it_("d", -999, "discount")];
    const s = computeSplit(items, [claim("x", "a"), claim("x", "b")], members, [receipt(9000)]);
    const out = closingAmounts(s, members, 10);
    expect(out.a + out.b).toBeGreaterThanOrEqual(9000);
  });
});

describe("varias boletas y partes iguales", () => {
  const members = ["a", "b", "c"].map(m);

  it("divide el total parejo, sin ítems ni reclamos, y cuadra al peso", () => {
    const s = computeSplit([], [], members, [receipt(10000, { split_mode: "equal", merchant: "Asado" })]);
    expect(s.owed).toEqual({ a: 3334, b: 3333, c: 3333 });
    expect(s.lines.a).toEqual([{ name: "Asado", fraction: 1 / 3, equal: true }]);
    expect(s).toMatchObject({ tableTotal: 10000, assigned: 10000, missing: 0, itemCount: 0, done: true });
  });

  it("suma las boletas en un monto por persona y deja cada descuento en su boleta", () => {
    const items = [
      it_("pizza", 10000), it_("promo", -1000, "discount"),
      { ...it_("bebida", 6000), receipt_id: "r2" },
    ];
    const s = computeSplit(items, [claim("pizza", "a"), claim("bebida", "b")], members, [
      receipt(9000), receipt(6000, { id: "r2" }), receipt(3000, { id: "r3", split_mode: "equal" }),
    ]);
    expect(s.owed).toEqual({ a: 10000, b: 7000, c: 1000 });
    expect(s).toMatchObject({ tableTotal: 18000, assigned: 18000, missing: 0, done: true });
    expect(closingAmounts(s, members, 10)).toEqual({ a: 11000, b: 7700, c: 1100 });
  });

  it("no cuenta una boleta en revisión si ya hay otra lista, ni los reclamos de una boleta pareja", () => {
    const items = [it_("x", 6000), { ...it_("y", 5000), receipt_id: "r2" }];
    const s = computeSplit(items, [claim("x", "a")], members, [
      receipt(6000, { split_mode: "equal" }), receipt(5000, { id: "r2", status: "review" }),
    ]);
    expect(s.owed).toEqual({ a: 2000, b: 2000, c: 2000 });
    expect(s.byItem).toEqual({});
    expect(s).toMatchObject({ tableTotal: 6000, done: true });
  });

  it("no da por lista una mesa sin nada que cobrar o con ítems sin dueño", () => {
    expect(computeSplit([], [], members, []).done).toBe(false);
    expect(computeSplit([it_("x", 1000)], [], members, [receipt(1000)]).done).toBe(false);
  });
});

describe("settleUp", () => {
  const paid = (id: string, total: number, paid_by?: string | null) => receipt(total, { id, paid_by });
  const after = (amounts: Record<string, number>, receipts: Receipt[]) => settleUp(amounts, receipts, "a");

  it("sin pagador registrado, todos le transfieren al anfitrión", () => {
    expect(after({ a: 100, b: 300, c: 200 }, [paid("1", 600), paid("2", 0, null)])).toEqual([
      { from: "b", to: "a", amount: 300 },
      { from: "c", to: "a", amount: 200 },
    ]);
  });

  it("descuenta lo que cada pagador ya puso, con su propina", () => {
    expect(after({ a: 3300, b: 14300 }, [paid("1", 10000), paid("2", 6000, "b")])).toEqual([
      { from: "b", to: "a", amount: 7700 },
    ]);
  });

  it("cuadra con varios pagadores y montos que no dividen exacto", () => {
    const amounts = { a: 34, b: 33, c: 33, d: 1 };
    const transfers = after(amounts, [paid("1", 1, "a"), paid("2", 1, "b"), paid("3", 1, "c")]);
    const spent: Record<string, number> = { a: 34, b: 34, c: 33, d: 0 };
    for (const { from, to, amount } of transfers) { spent[from] += amount; spent[to] -= amount; }
    expect(spent).toEqual(amounts);
  });

  it("no pide transferencias si nadie debe", () => {
    expect(after({ a: 50, b: 50 }, [paid("1", 5, "a"), paid("2", 5, "b")])).toEqual([]);
    expect(after({ a: 0 }, [paid("1", 0)])).toEqual([]);
  });
});
