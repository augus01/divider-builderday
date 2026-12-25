import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEMO_RECEIPTS, loadDemoReceipt } from "./demo";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { rpc } }));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
  rpc.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllGlobals());

const sent = () => rpc.mock.calls.map(([, args]) => args);

it("carga cada boleta en orden, cuadrada y de hasta $20.000, y vuelve a la primera", async () => {
  for (let i = 0; i <= DEMO_RECEIPTS.length; i++) await loadDemoReceipt("mesa");

  expect(sent().map((a) => [a.p_receipt.merchant, a.p_receipt.total])).toEqual([
    ["Café La Esquina", 10_000],
    ["Picada Don Lucho", 16_000],
    ["Pizzería El Horno", 16_000],
    ["Fuente La Chilena", 20_000],
    ["Café La Esquina", 10_000],
  ]);
  for (const { p_items, p_receipt } of sent()) {
    expect(p_items.reduce((s: number, r: { line_total: number }) => s + r.line_total, 0)).toBe(p_receipt.total);
    expect(p_receipt.total).toBeLessThanOrEqual(20_000);
  }
});

it("si falla la carga, el reintento usa la misma boleta", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "sin red" } });
  await expect(loadDemoReceipt("mesa")).rejects.toThrow("sin red");
  await loadDemoReceipt("mesa");
  expect(sent().map((a) => a.p_receipt.merchant)).toEqual(["Café La Esquina", "Café La Esquina"]);
});
