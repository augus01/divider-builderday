import { useEffect, useState } from "react";
import { supabase, type Bill, type Item, type Receipt } from "./supabase";
import { prefetchTable } from "./useTable";
import { computeSplit, type Claim, type Member } from "./split";

export type Salida = {
  billId: string;
  code: string;
  merchant: string | null;
  status: Bill["status"];
  total: number | null;
  currency: string;
  /** closed_at si está cerrada; si no, created_at. */
  date: string;
  people: number;
  isHost: boolean;
  /** Lo que pagó (mesa cerrada). */
  amountDue: number | null;
  /** Solo mesas abiertas: avance en vivo. */
  live?: { myPart: number; owned: number; items: number; pct: number };
};

type Row = {
  is_host: boolean;
  amount_due: number | null;
  joined_at: string;
  bill: (Pick<Bill, "id" | "code" | "merchant" | "status" | "total" | "currency" | "tip_pct"> & {
    created_at: string;
    closed_at: string | null;
    members: { count: number }[];
  }) | null;
};

/** Salidas del usuario: abiertas primero, luego de la más reciente a la más antigua. Sin borradores. */
export function useSalidas(uid: string) {
  const [salidas, setSalidas] = useState<Salida[]>([]);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    (async () => {
      const { data, error } = await supabase
        .from("bill_members")
        .select("is_host, amount_due, joined_at, bill:bills(id, code, merchant, status, total, currency, tip_pct, created_at, closed_at, members:bill_members(count))")
        .eq("user_id", uid)
        .order("joined_at", { ascending: false });
      if (error || !data) {
        if (alive) {
          setSalidas([]);
          setStatus("error");
        }
        return;
      }

      const rows = (data as unknown as Row[]).filter((r) => r.bill && r.bill.status !== "draft");
      const list: Salida[] = rows.map(({ bill: b, is_host, amount_due }) => ({
        billId: b!.id, code: b!.code, merchant: b!.merchant, status: b!.status, total: b!.total,
        currency: b!.currency, date: b!.closed_at ?? b!.created_at, people: b!.members[0]?.count ?? 1,
        isHost: is_host, amountDue: amount_due,
      }));

      // Mesas abiertas: calcular "Tu parte" y el avance con la misma lógica de la mesa.
      const openIds = list.filter((s) => s.status !== "closed").map((s) => s.billId);
      if (openIds.length) {
        const [m, r, it, c] = await Promise.all([
          supabase.from("bill_members").select("bill_id, user_id, name, is_host").in("bill_id", openIds),
          supabase.from("receipts").select("id, bill_id, status, split_mode, merchant, total, parse_ok").in("bill_id", openIds).order("created_at"),
          supabase.from("items").select("*").in("bill_id", openIds),
          supabase.from("claims").select("*").in("bill_id", openIds),
        ]);
        if (!m.error && !r.error && !it.error && !c.error) {
          for (const s of list) {
            if (s.status === "closed") continue;
            const members = (m.data as Member[]).filter((x) => x.bill_id === s.billId);
            const receipts = (r.data as Receipt[]).filter((x) => x.bill_id === s.billId);
            const items = (it.data as Item[]).filter((x) => x.bill_id === s.billId);
            const claims = (c.data as Claim[]).filter((x) => x.bill_id === s.billId);
            const split = computeSplit(items, claims, members, receipts);
            s.live = {
              myPart: split.owed[uid] ?? 0,
              owned: split.ownedCount,
              items: split.itemCount,
              pct: split.tableTotal ? Math.min(100, (split.assigned / split.tableTotal) * 100) : 0,
            };
          }
        }
      }

      list.sort((a, b) => Number(a.status === "closed") - Number(b.status === "closed"));
      if (!alive) return;
      setSalidas(list);
      setStatus("loaded");
      // Las mesas en curso se abren sin espera.
      for (const s of list.filter((x) => x.status !== "closed").slice(0, 3)) void prefetchTable(s.billId);
    })();
    return () => { alive = false; };
  }, [uid, attempt]);

  return {
    salidas,
    loading: status === "loading",
    error: status === "error",
    retry: () => setAttempt((n) => n + 1),
  };
}
