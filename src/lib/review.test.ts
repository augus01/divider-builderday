import { describe, expect, it } from "vitest";
import { canSaveReview } from "./review";

describe("canSaveReview", () => {
  const pizza = { kind: "item", name: "Pizza", amount: "8000" } as const;

  it.each(["", "0", "sin monto"])("blocks a named item with amount %j even when the total matches", (amount) => {
    expect(canSaveReview([pizza, { kind: "item", name: "Jugo", amount }], 0)).toBe(false);
  });

  it("allows a blank starter row alongside a completed item", () => {
    expect(canSaveReview([pizza, { kind: "item", name: "", amount: "" }], 0)).toBe(true);
    expect(canSaveReview([pizza, { kind: "item", name: "  ", amount: "" }], 0)).toBe(true);
  });

  it("blocks a named discount with no amount", () => {
    expect(canSaveReview([pizza, { kind: "discount", name: "Descuento", amount: "" }], 0)).toBe(false);
  });

  it("allows saving after completing or removing the named row", () => {
    expect(canSaveReview([pizza, { kind: "item", name: "Jugo", amount: "2000" }], 0)).toBe(true);
    expect(canSaveReview([pizza], 0)).toBe(true);
  });
});
