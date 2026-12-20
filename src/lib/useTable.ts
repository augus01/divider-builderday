import { useCallback, useEffect, useState } from "react";
import { supabase, type Bill, type Item } from "./supabase";
import type { Claim, Member } from "./split";

export type TableData = { bill: Bill; members: Member[]; items: Item[]; claims: Claim[] };

/** Carga la mesa y la mantiene al día con Realtime (ítems, reclamos, miembros y cuenta). */
export function useTable(billId: string) {
  const [data, setData] = useState<TableData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [b, m, it, c] = await Promise.all([
      supabase.from("bills").select("*").eq("id", billId).single(),
      supabase.from("bill_members").select("*").eq("bill_id", billId).order("joined_at"),
      supabase.from("items").select("*").eq("bill_id", billId).order("position"),
      supabase.from("claims").select("*").eq("bill_id", billId),
    ]);
    const err = b.error ?? m.error ?? it.error ?? c.error;
    if (err) { setError(err.message); return; }
    setError(null);
    setData({ bill: b.data as Bill, members: m.data as Member[], items: it.data as Item[], claims: c.data as Claim[] });
  }, [billId]);

  useEffect(() => {
    void load();
    const filter = `bill_id=eq.${billId}`;
    const ch = supabase
      .channel(`mesa:${billId}`, { config: { postgres_changes_options: { wait: true } } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "claims", filter }, () => void load())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "claims", filter }, () => void load())
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "claims" }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "items", filter }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "bill_members", filter }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "bills", filter: `id=eq.${billId}` }, () => void load())
      .subscribe((status) => { if (status === "SUBSCRIBED") void load(); });
    return () => { void supabase.removeChannel(ch); };
  }, [billId, load]);

  return { data, error, reload: load, setData };
}
