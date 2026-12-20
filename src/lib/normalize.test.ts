import { describe, expect, it } from "vitest";
import { normalize } from "../../supabase/functions/parse-receipt/normalize.ts";

describe("normalize currency", () => {
  it.each([
    [" usd ", "USD"],
    ["eur", "EUR"],
    ["US$", "CLP"],
    ["ZZZ", "CLP"],
    ["USD extra", "CLP"],
    ["$", "CLP"],
    [undefined, "CLP"],
  ])("normaliza %j como %s", (currency, expected) => {
    const receipt = normalize({ currency, items: [{ name: "Pizza", line_total: "12990" }], total: "12990" });
    expect(receipt.currency).toBe(expected);
  });
});
