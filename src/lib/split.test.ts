import { describe, it, expect } from "vitest";
import { computeSplit, closingAmounts, type Member } from "./split";
import type { Item } from "./supabase";

const m = (u: string): Member => ({ bill_id: "b", user_id: u, name: u, is_host: u === "a" });
const it_ = (id: string, total: number, kind: Item["kind"] = "item"): Item =>
  ({ id, bill_id: "b", kind, name: id, qty: 1, unit_price: null, line_total: total, position: 0 });
const claim = (item_id: string, user_id: string) => ({ item_id, user_id, bill_id: "b", shares: 1 });

describe("computeSplit", () => {
  it("reparte el total de la línea y asigna el resto igual aunque cambie el orden de los reclamos", () => {
    const items = [{ ...it_("pizza", 8000), qty: 2 }];
    const claims = ["c", "a", "b"].map((u) => claim("pizza", u));
    const members = ["a", "b", "c"].map(m);
    const s = computeSplit(items, claims, members, 8000);
    expect(s.byItem.pizza).toEqual([
      { userId: "a", amount: 2667, fraction: 1 / 3 },
      { userId: "b", amount: 2667, fraction: 1 / 3 },
      { userId: "c", amount: 2666, fraction: 1 / 3 },
    ]);
    expect(s.owed).toEqual({ a: 2667, b: 2667, c: 2666 });
    expect(s.assigned).toBe(8000);
    expect(computeSplit(items, [...claims].reverse(), members, 8000)).toEqual(s);
  });

  it("ignora reclamos ajenos y mantiene el orden de los ítems y los reclamos del mismo usuario", () => {
    const items = [it_("z", 5), it_("x", 1), it_("d", -1, "discount"), it_("y", 3)];
    const claims = [
      claim("x", "b"), claim("z", "b"), claim("y", "outsider"), claim("d", "a"),
      claim("x", "a"), { ...claim("z", "b"), shares: 2 }, claim("z", "a"), claim("other", "b"),
    ];
    const s = computeSplit(items, claims, [m("b"), m("a")], null);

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
      ownedCount: 2,
    });
  });

  it("desempata el descuento en el orden de los miembros", () => {
    const items = [it_("x", 1), it_("y", 1), it_("d", -1, "discount")];
    const s = computeSplit(items, [claim("x", "a"), claim("y", "b")], [m("b"), m("a")], null);
    expect(Object.entries(s.owed)).toEqual([["b", 0], ["a", 1]]);
  });
});

describe("closingAmounts", () => {
  it("suma propina redondeada por persona", () => {
    const members = [m("a"), m("b")];
    const s = computeSplit([it_("x", 10000), it_("y", 5005)], [claim("x", "a"), claim("y", "b")], members, 15005);
    expect(closingAmounts(s, members, 10)).toEqual({ a: 11000, b: 5506 });
  });

  it("miembro sin reclamos queda en 0", () => {
    const members = [m("a"), m("c")];
    const s = computeSplit([it_("x", 8000)], [claim("x", "a")], members, 8000);
    expect(closingAmounts(s, members, 0)).toEqual({ a: 8000, c: 0 });
  });

  it("la suma nunca es menor al total de la mesa", () => {
    const members = [m("a"), m("b")];
    const items = [it_("x", 9999), it_("d", -999, "discount")];
    const s = computeSplit(items, [claim("x", "a"), claim("x", "b")], members, 9000);
    const out = closingAmounts(s, members, 10);
    expect(out.a + out.b).toBeGreaterThanOrEqual(9000);
  });
});
