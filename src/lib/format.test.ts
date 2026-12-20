import { describe, expect, it } from "vitest";
import { money } from "./format";

describe("money", () => {
  it.each(["US$", "ZZZ", ""])("muestra solo el monto si la moneda %j no es válida", (currency) => {
    expect(money(12990, currency)).toBe("12.990");
  });

  it("mantiene el formato de una moneda válida y el guion para un monto ausente", () => {
    expect(money(12990, "USD")).toBe(
      new Intl.NumberFormat("es-CL", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(12990),
    );
    expect(money(undefined, "US$")).toBe("—");
  });
});
