import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DependencyList, EffectCallback, SetStateAction } from "react";
import { clearTableCache, prefetchTable, useTable } from "./useTable";

// Run effects and state updates without a DOM; all network I/O is mocked.
function renderHook(hook: typeof useTable, billId = "a") {
  const slots: unknown[] = [];
  const cleanups = new Map<number, () => void>();
  let effects: (() => void)[];
  let index: number;

  function useMemo<T>(factory: () => T, deps: DependencyList) {
    const i = index++;
    const prev = slots[i] as { value: T; deps: DependencyList } | undefined;
    if (prev && deps.every((dep, j) => Object.is(dep, prev.deps[j]))) return prev.value;
    const value = factory();
    slots[i] = { value, deps };
    return value;
  }

  hooks = {
    useMemo,
    useCallback: (fn, deps) => useMemo(() => fn, deps),
    useRef: (current) => useMemo(() => ({ current }), []),
    useState: <T>(initial: T) => {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i] as T, (value: SetStateAction<T>) => {
        slots[i] = typeof value === "function" ? (value as (prev: T) => T)(slots[i] as T) : value;
      }];
    },
    useEffect: (fn, deps) => {
      const i = index;
      useMemo(() => effects.push(() => {
        cleanups.get(i)?.();
        const cleanup = fn();
        if (cleanup) cleanups.set(i, cleanup);
      }), deps);
    },
  };

  function render(id = billId) {
    billId = id;
    index = 0;
    effects = [];
    const result = hook(id);
    effects.forEach((commit) => commit());
    return result;
  }

  const initial = render();
  return { initial, render, unmount: () => cleanups.forEach((cleanup) => cleanup()) };
}

let hooks: {
  useMemo: <T>(factory: () => T, deps: DependencyList) => T;
  useCallback: <T>(fn: T, deps: DependencyList) => T;
  useRef: <T>(current: T) => { current: T };
  useState: <T>(initial: T) => [T, (value: SetStateAction<T>) => void];
  useEffect: (fn: EffectCallback, deps: DependencyList) => void;
};

vi.mock("react", () => ({
  useMemo: (...args: Parameters<typeof hooks.useMemo>) => hooks.useMemo(...args),
  useCallback: (...args: Parameters<typeof hooks.useCallback>) => hooks.useCallback(...args),
  useRef: (...args: Parameters<typeof hooks.useRef>) => hooks.useRef(...args),
  useState: (...args: Parameters<typeof hooks.useState>) => hooks.useState(...args),
  useEffect: (...args: Parameters<typeof hooks.useEffect>) => hooks.useEffect(...args),
}));

type Relation = "bills" | "bill_members" | "receipts" | "items" | "claims";
type Event = "INSERT" | "UPDATE" | "DELETE";
type Row = Record<string, unknown>;
type Response = { data: unknown; error?: { message: string } };
type Binding = { event: Event | "*"; table: Relation; filter?: string };

const queries: { table: Relation; column: string; id: string }[] = [];
const queued: Partial<Record<Relation, Promise<Response>>> = {};
const channels: ReturnType<typeof makeChannel>[] = [];
const removeChannel = vi.fn();

function makeChannel() {
  const bindings: { binding: Binding; handler: (payload: { old: Row }) => void }[] = [];
  let onStatus: (status: string) => void;
  return {
    on(_type: string, binding: Binding, handler: (payload: { old: Row }) => void) {
      bindings.push({ binding, handler });
      return this;
    },
    subscribe(callback: typeof onStatus) { onStatus = callback; },
    subscribed() { onStatus("SUBSCRIBED"); },
    emit(table: Relation, event: Event, row: Row = {}) {
      for (const { binding, handler } of bindings) {
        if (binding.table !== table || (binding.event !== event && binding.event !== "*")) continue;
        if (binding.filter) {
          if (event === "DELETE") continue;
          const [column, value] = binding.filter.split("=eq.");
          if (row[column] !== value) continue;
        }
        handler({ old: event === "DELETE" ? row : {} });
      }
    },
  };
}

vi.mock("./supabase", () => ({
  supabase: {
    channel() {
      const channel = makeChannel();
      channels.push(channel);
      return channel;
    },
    removeChannel: (channel: unknown) => removeChannel(channel),
    from: (table: Relation) => ({
      select: () => ({
        eq(column: string, id: string) {
          queries.push({ table, column, id });
          const response = queued[table] ?? Promise.resolve({ data: table === "bills" ? { id } : [] });
          delete queued[table];
          return Object.assign(response, { single: () => response, order: () => response });
        },
      }),
    }),
  },
}));

function defer(table: Relation) {
  let resolve!: (response: Response) => void;
  queued[table] = new Promise((done) => { resolve = done; });
  return resolve;
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const tablesQueried = () => queries.map(({ table }) => table);
const allTables = ["bills", "bill_members", "receipts", "items", "claims"];

beforeEach(() => {
  vi.useFakeTimers();
  clearTableCache();
  queries.length = 0;
  channels.length = 0;
  removeChannel.mockClear();
  for (const table of Object.keys(queued)) delete queued[table as Relation];
});
afterEach(() => vi.useRealTimers());

describe("useTable", () => {
  it("shows the known table on the first render of the next screen and refreshes it behind", async () => {
    const first = renderHook(useTable);
    await tick();
    first.render().setData((current) => current && { ...current, claims: [{ item_id: "i", user_id: "u", bill_id: "a", shares: 1 }] });
    first.render();
    first.unmount();

    queries.length = 0;
    const next = renderHook(useTable);
    expect(next.initial.data?.claims).toHaveLength(1);
    expect(tablesQueried()).toEqual(allTables);
    await tick();
    expect(next.render().data?.claims).toEqual([]);
    expect(renderHook(useTable, "b").initial.data).toBeNull();
  });

  it("opens a prefetched table without loading and keeps nothing from a failed prefetch", async () => {
    defer("items")({ data: null, error: { message: "offline" } });
    expect(await prefetchTable("a")).toBe("offline");
    expect(renderHook(useTable).initial.data).toBeNull();
    expect(await prefetchTable("b")).toBeNull();
    expect(renderHook(useTable, "b").initial.data?.bill.id).toBe("b");
  });

  it("groups filtered changes into one query per affected relation and stays idle without changes", async () => {
    const view = renderHook(useTable);
    const [channel] = channels;
    expect(view.initial.data).toBeNull();
    await tick();
    expect(tablesQueried()).toEqual(allTables);
    expect(view.render().data).toEqual({ bill: { id: "a" }, members: [], receipts: [], items: [], claims: [] });

    queries.length = 0;
    channel.emit("claims", "INSERT", { bill_id: "b" });
    channel.emit("bills", "UPDATE", { id: "b" });
    await tick(50);
    expect(queries).toEqual([]);

    channel.emit("claims", "INSERT", { bill_id: "a" });
    channel.emit("items", "UPDATE", { bill_id: "a" });
    channel.emit("claims", "UPDATE", { bill_id: "a" });
    expect(queries).toEqual([]);
    await tick(50);
    expect(queries).toEqual([
      { table: "claims", column: "bill_id", id: "a" },
      { table: "items", column: "bill_id", id: "a" },
    ]);
  });

  it("accepts primary-key-only DELETEs but skips rows known to belong to another bill", async () => {
    renderHook(useTable);
    await tick();
    queries.length = 0;
    const [channel] = channels;
    channel.emit("bill_members", "DELETE", { bill_id: "b", user_id: "person" });
    channel.emit("bills", "DELETE", { id: "b" });
    channel.emit("claims", "DELETE", { item_id: "item", user_id: "person" });
    channel.emit("items", "DELETE", { id: "item" });
    channel.emit("claims", "DELETE", { bill_id: "b" });
    await tick(50);
    expect(tablesQueried()).toEqual(["claims", "items"]);

    queries.length = 0;
    channel.emit("bills", "DELETE", { id: "a" });
    channel.emit("bill_members", "DELETE", { bill_id: "a", user_id: "person" });
    await tick(50);
    expect(tablesQueried()).toEqual(["bills", "bill_members"]);
  });

  it.each([
    { data: [{ shares: 1 }] },
    { data: null, error: { message: "stale failure" } },
  ])("ignores a stale claims response while keeping the initial values from other relations (%j)", async (stale) => {
    const oldClaims = defer("claims");
    const view = renderHook(useTable);
    const [channel] = channels;
    await tick();

    const newClaims = defer("claims");
    channel.emit("claims", "INSERT", { bill_id: "a" });
    await tick(50);
    newClaims({ data: [{ shares: 2 }] });
    await tick();
    oldClaims(stale);
    await tick();

    expect(view.render().data).toEqual({ bill: { id: "a" }, members: [], receipts: [], items: [], claims: [{ shares: 2 }] });
    expect(view.render().error).toBeNull();
  });

  it("keeps optimistic claim edits and reports failures until that relation recovers", async () => {
    const view = renderHook(useTable);
    await tick();
    const [channel] = channels;
    const oldItems = defer("items");
    const before = view.render().data!.claims;
    const optimistic = [...before, { item_id: "item", user_id: "person", bill_id: "a", shares: 1 }];
    view.render().setData((current) => current && { ...current, claims: optimistic });
    channel.emit("items", "UPDATE", { bill_id: "a" });
    await tick(50);
    oldItems({ data: null, error: { message: "items unavailable" } });
    await tick();
    expect(view.render().error).toBe("items unavailable");
    expect(view.render().data?.items).toEqual([]);

    channel.emit("bills", "UPDATE", { id: "a" });
    await tick(50);
    expect(view.render().error).toBe("items unavailable");
    expect(view.render().data?.claims).toBe(optimistic);

    channel.emit("items", "UPDATE", { bill_id: "a" });
    await tick(50);
    expect(view.render().error).toBeNull();
    expect(view.render().data?.claims).toBe(optimistic);
  });

  it("reconciles on subscribe and lets an immediate reload consume pending work", async () => {
    const view = renderHook(useTable);
    await tick();
    const [channel] = channels;
    queries.length = 0;
    channel.subscribed();
    channel.emit("claims", "INSERT", { bill_id: "a" });
    await tick(50);
    expect(tablesQueried()).toEqual(allTables);

    queries.length = 0;
    channel.emit("items", "UPDATE", { bill_id: "a" });
    await view.render().reload();
    expect(tablesQueried()).toEqual(allTables);
    await tick(50);
    expect(tablesQueried()).toEqual(allTables);
  });

  it("cancels queued and in-flight updates on bill changes and unmount", async () => {
    const slowA = defer("bills");
    const view = renderHook(useTable);
    const [a] = channels;
    a.emit("claims", "INSERT", { bill_id: "a" });
    await tick();

    expect(view.render("b").data).toBeNull();
    const [, b] = channels;
    expect(removeChannel).toHaveBeenCalledWith(a);
    queries.length = 0;
    slowA({ data: null, error: { message: "old bill error" } });
    await view.initial.reload();
    a.emit("items", "UPDATE", { bill_id: "a" });
    await tick(50);
    expect(queries).toEqual([]);
    expect(view.render().data?.bill.id).toBe("b");
    expect(view.render().error).toBeNull();

    const slowB = defer("bills");
    const reload = view.render().reload();
    b.emit("bills", "UPDATE", { id: "b" });
    view.unmount();
    expect(removeChannel).toHaveBeenCalledWith(b);
    queries.length = 0;
    slowB({ data: { id: "stale" } });
    await reload;
    b.subscribed();
    await tick(50);
    expect(queries).toEqual([]);
    expect(view.render().data?.bill.id).toBe("b");
  });
});

it("query-count benchmark: 100-event burst after subscription", async () => {
  async function count(hook: typeof useTable) {
    const view = renderHook(hook);
    const channel = channels[channels.length - 1];
    channel.subscribed();
    await tick(50);
    queries.length = 0;
    for (let i = 0; i < 100; i++) {
      const table = i % 5 === 0 ? "items" : "claims";
      channel.emit(table, "UPDATE", { bill_id: "a" });
    }
    await tick(50);
    view.unmount();
    return queries.length;
  }

  const baseline = import.meta.glob<{ useTable: typeof useTable }>("./useTable.baseline.ts")["./useTable.baseline.ts"];
  const before = baseline ? await count((await baseline()).useTable) : null;
  const after = await count(useTable);
  if (before !== null) {
    console.log(`100 events (80 claims, 20 items): before=${before} queries; after=${after} queries`);
    expect(before).toBe(400);
  }
  expect(after).toBe(2);
});
