import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SetStateAction } from "react";
import { supabase, type Bill, type Item, type Receipt } from "./supabase";
import type { Claim, Member } from "./split";

export type TableData = { bill: Bill; members: Member[]; receipts: Receipt[]; items: Item[]; claims: Claim[] };

type Part = keyof TableData;
const parts = ["bill", "members", "receipts", "items", "claims"] as const;
const batchWindowMs = 50;

type Scope = { billId: string };
type Snapshot = {
  scope: Scope;
  data: Partial<TableData>;
  errors: Partial<Record<Part, string>>;
};

function complete(data: Partial<TableData>): TableData | null {
  return data.bill && data.members && data.receipts && data.items && data.claims ? data as TableData : null;
}

/** Carga la mesa y la mantiene al día con Realtime (boletas, ítems, reclamos, miembros y cuenta). */
export function useTable(billId: string) {
  const scope = useMemo(() => ({ billId }), [billId]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const activeReload = useRef<{ scope: Scope; load: () => Promise<void> } | null>(null);

  const reload = useCallback(async () => {
    if (activeReload.current?.scope === scope) await activeReload.current.load();
  }, [scope]);

  const setData = useCallback((update: SetStateAction<TableData | null>) => {
    setSnapshot((current) => {
      if (current?.scope !== scope) return current;
      const previous = complete(current.data);
      const next = typeof update === "function" ? update(previous) : update;
      return next === previous ? current : { ...current, data: next ?? {} };
    });
  }, [scope]);

  useEffect(() => {
    const { billId } = scope;
    const queries = {
      bill: () => supabase.from("bills").select("*").eq("id", billId).single(),
      members: () => supabase.from("bill_members").select("*").eq("bill_id", billId).order("joined_at"),
      receipts: () => supabase.from("receipts").select("id, bill_id, status, split_mode, merchant, total, parse_ok, paid_by").eq("bill_id", billId).order("created_at"),
      items: () => supabase.from("items").select("*").eq("bill_id", billId).order("position"),
      claims: () => supabase.from("claims").select("*").eq("bill_id", billId),
    };
    const versions = { bill: 0, members: 0, receipts: 0, items: 0, claims: 0 };
    const pending = new Set<Part>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    async function fetchPart<K extends Part>(part: K) {
      const version = ++versions[part];
      const { data, error } = await queries[part]();
      return { part, version, data: data as TableData[K], error };
    }

    async function refresh(requested: Iterable<Part>) {
      const results = await Promise.all(Array.from(requested, fetchPart));
      if (disposed) return;
      const latest = results.filter(({ part, version }) => version === versions[part]);
      if (!latest.length) return;

      setSnapshot((current) => {
        if (current?.scope !== scope) return current;
        const errors = { ...current.errors };
        const patch: Partial<TableData> = {};
        for (const { part, data, error } of latest) {
          if (error) errors[part] = error.message;
          else {
            delete errors[part];
            Object.assign(patch, { [part]: data });
          }
        }
        return { scope, data: { ...current.data, ...patch }, errors };
      });
    }

    function enqueue(...changed: Part[]) {
      if (disposed) return;
      changed.forEach((part) => pending.add(part));
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void refresh(pending);
        pending.clear();
      }, batchWindowMs);
    }

    function load() {
      clearTimeout(timer);
      timer = undefined;
      pending.clear();
      return refresh(parts);
    }

    setSnapshot({ scope, data: {}, errors: {} });
    activeReload.current = { scope, load };
    void load();

    const channel = supabase.channel(`mesa:${billId}`, { config: { postgres_changes_options: { wait: true } } });
    const tables = { bill: "bills", members: "bill_members", receipts: "receipts", items: "items", claims: "claims" };
    for (const part of parts) {
      const table = tables[part];
      const column = part === "bill" ? "id" : "bill_id";
      const filter = `${column}=eq.${billId}`;
      channel
        .on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, () => enqueue(part))
        .on("postgres_changes", { event: "UPDATE", schema: "public", table, filter }, () => enqueue(part))
        // Supabase cannot filter DELETEs and may only send their primary key.
        .on("postgres_changes", { event: "DELETE", schema: "public", table }, ({ old }) => {
          if (old[column] == null || old[column] === billId) enqueue(part);
        });
    }
    channel.subscribe((status) => { if (status === "SUBSCRIBED") enqueue(...parts); });

    return () => {
      disposed = true;
      clearTimeout(timer);
      activeReload.current = null;
      void supabase.removeChannel(channel);
    };
  }, [scope]);

  const current = snapshot?.scope === scope ? snapshot : null;
  return {
    data: current ? complete(current.data) : null,
    error: current ? parts.map((part) => current.errors[part]).find((error) => error !== undefined) ?? null : null,
    reload,
    setData,
  };
}
