# Mis salidas (pagos) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada persona vea en `Home` sus salidas anteriores, en orden, con lo que pagó, fijado al cerrar la mesa.

**Architecture:** El anfitrión cierra la mesa desde `Mesa`; su teléfono calcula el monto final de cada miembro con una función pura (`closingAmounts`) y llama al RPC `close_bill`, que valida y guarda `bill_members.amount_due` + `bills.status='closed'`. `Home` consulta `bill_members` del usuario con su `bills` embebida y pinta la lista. Una mesa cerrada se muestra en `Mesa` como resumen de solo lectura.

**Tech Stack:** Vite + React 19 + TS, supabase-js 2, Postgres/RLS en Supabase (proyecto `fdngbvumgavjmxusxfvy`), Vitest (nuevo, solo para lógica pura).

**Spec:** `docs/superpowers/specs/2026-12-10-mis-salidas-design.md`

## Global Constraints

- Sin login: la sesión es la anónima de `ensureSession()` en `src/lib/supabase.ts` (ya existe).
- Montos en enteros (CLP), mismo redondeo que la UI: propina por persona = `Math.round(owed * tip_pct / 100)` (igual que `src/screens/Mesa.tsx:39`).
- RPCs: `security definer`, `set search_path = ''`, `revoke ... from anon, public`, `grant ... to authenticated` (patrón de `20261210220000_core.sql`).
- Las salidas en `draft` no aparecen en la lista.
- Copy en español de Chile, igual tono que la app ("Tu parte", "Pagaste", "En curso", "Cerrar mesa").
- Juegos/puntajes fuera de alcance.

**Desvío del spec (decisión 2):** el recargo de castigo vive solo en Presence (`src/lib/useRound.ts`), no en la base, así que no se puede leer de forma confiable al cerrar. `amount_due` = `owed + propina`, **sin recargo**. Persistir el recargo queda para el plan de juegos.

## Review Focus

1. Anfitrión toca "Cerrar mesa" dos veces o dos anfitriones a la vez → el segundo llamado falla limpio (`status` ya no es `open`), sin duplicar ni pisar montos.
2. Un miembro que se unió pero no reclamó nada → recibe `amount_due = 0`, la mesa igual cierra y su fila dice "Pagaste $0".
3. Alguien no anfitrión llama `close_bill` desde la consola → rechazado.
4. `amounts` con un `user_id` que no es miembro o sin un miembro → rechazado.
5. Usuario sin ninguna salida (primera vez) → `Home` se ve igual que hoy, sin sección vacía ni spinner eterno.

---

### Task 1: `closingAmounts` (lógica pura) + Vitest

**Files:**
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)
- Modify: `src/lib/split.ts` (agregar función)
- Test: `src/lib/split.test.ts`

**Interfaces:**
- Consumes: `Split` de `computeSplit` (`src/lib/split.ts`), `Member`.
- Produces: `closingAmounts(split: Split, members: Member[], tipPct: number): Record<string, number>` — una entrada por cada `member.user_id`, valor `owed + Math.round(owed * tipPct / 100)`; miembros sin `owed` → `0`.

- [ ] **Step 1: Instalar** `npm i -D vitest` y agregar script `test`.
- [ ] **Step 2: Test que falla** en `src/lib/split.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { computeSplit, closingAmounts, type Member } from "./split";
import type { Item } from "./supabase";

const m = (u: string): Member => ({ bill_id: "b", user_id: u, name: u, is_host: u === "a" });
const it_ = (id: string, total: number, kind: Item["kind"] = "item"): Item =>
  ({ id, bill_id: "b", kind, name: id, qty: 1, unit_price: null, line_total: total, position: 0 });

describe("closingAmounts", () => {
  it("suma propina redondeada por persona", () => {
    const members = [m("a"), m("b")];
    const items = [it_("x", 10000), it_("y", 5005)];
    const claims = [{ item_id: "x", user_id: "a", bill_id: "b", shares: 1 }, { item_id: "y", user_id: "b", bill_id: "b", shares: 1 }];
    const s = computeSplit(items, claims, members, 15005);
    expect(closingAmounts(s, members, 10)).toEqual({ a: 11000, b: 5506 });
  });
  it("miembro sin reclamos queda en 0", () => {
    const members = [m("a"), m("c")];
    const s = computeSplit([it_("x", 8000)], [{ item_id: "x", user_id: "a", bill_id: "b", shares: 1 }], members, 8000);
    expect(closingAmounts(s, members, 0)).toEqual({ a: 8000, c: 0 });
  });
  it("la suma nunca es menor al total de la mesa", () => {
    const members = [m("a"), m("b")];
    const items = [it_("x", 9999), it_("d", -999, "discount")];
    const claims = [{ item_id: "x", user_id: "a", bill_id: "b", shares: 1 }, { item_id: "x", user_id: "b", bill_id: "b", shares: 1 }];
    const s = computeSplit(items, claims, members, 9000);
    const out = closingAmounts(s, members, 10);
    expect(out.a + out.b).toBeGreaterThanOrEqual(9000);
  });
});
```

- [ ] **Step 3:** `npm test` → FAIL (`closingAmounts` no exportada).
- [ ] **Step 4:** Implementar `closingAmounts` en `src/lib/split.ts`.
- [ ] **Step 5:** `npm test` → PASS (3 tests). `npx tsc -b` sin errores.
- [ ] **Step 6: Commit** `feat: closingAmounts para fijar lo que paga cada uno`.

### Task 2: Migración `close_bill`

**Files:**
- Create: `supabase/migrations/20261210233000_close_bill.sql`

**Interfaces:**
- Produces (SQL): `bill_members.amount_due integer null`, `bills.closed_at timestamptz null`, `public.close_bill(b uuid, amounts jsonb) returns void`.
- Contrato de `close_bill`: `auth.uid()` debe ser `bills.host_id`; `bills.status` debe ser `'open'` (si no, `raise exception 'bill not open'`); las claves de `amounts` deben ser exactamente los `user_id` de `bill_members` de esa cuenta (si no, `'members mismatch'`); cada valor entero ≥ 0 (`'invalid amount'`); suma ≥ `bills.total` cuando `total` no es null (`'sum below total'`). Luego `update bill_members set amount_due`, `update bills set status='closed', closed_at=now()`. Todo en la misma transacción; tomar `select ... for update` sobre la fila de `bills` al inicio (Review Focus 1).

- [ ] **Step 1:** Escribir la migración con el contrato de arriba y los grants del Global Constraints.
- [ ] **Step 2:** Aplicar al proyecto (`supabase db push` o MCP `apply_migration`).
- [ ] **Step 3: Verificar** con SQL en una transacción que se revierte (MCP `execute_sql`), simulando al anfitrión con `set local role authenticated; set local request.jwt.claims = '{"sub":"<host_uid>"}'` sobre una cuenta de prueba `open` con 2 miembros:
  - `amounts` correcto → `status='closed'`, `amount_due` escritos.
  - Segunda llamada → error `bill not open`.
  - Con `sub` de un no anfitrión → error.
  - `amounts` sin un miembro → `members mismatch`.
  - Suma menor al total → `sum below total`.
  Terminar con `rollback`.
- [ ] **Step 4:** `get_advisors` (security) sin avisos nuevos para `close_bill`.
- [ ] **Step 5: Commit** `feat(db): close_bill y amount_due`.

### Task 3: Cerrar mesa y resumen de solo lectura en `Mesa`

**Files:**
- Modify: `src/lib/split.ts` (`Member` gana `amount_due?: number | null`)
- Modify: `src/lib/supabase.ts` (`Bill` gana `closed_at?: string | null`)
- Modify: `src/screens/Mesa.tsx`

**Interfaces:**
- Consumes: `closingAmounts` (Task 1), RPC `close_bill(b, amounts)` (Task 2), `useTable` (Realtime sobre `bills` ya recarga a todos).

- [ ] **Step 1:** En `Mesa`, si `uid === bill.host_id && bill.status === "open" && done` (variable existente, línea ~38), mostrar botón "Cerrar mesa" con confirmación `confirm("¿Cerrar la mesa? Lo que debe cada uno queda guardado y ya no se puede cambiar.")`. Al confirmar: `supabase.rpc("close_bill", { b: billId, amounts: closingAmounts(split, members, bill.tip_pct) })`; error → `setActionError(error.message)`; botón deshabilitado mientras corre.
- [ ] **Step 2:** Si `bill.status === "closed"`: no permitir `toggle` (ítems sin acción), ocultar el botón de cerrar, y mostrar en el panel principal "Pagaste {money(me.amount_due)}" y en la lista de miembros el `amount_due` de cada uno en vez de `owed`.
- [ ] **Step 3: Verificar a mano** con `npm run dev` y dos navegadores (uno en incógnito): crear mesa, unirse, reclamar todo, cerrar desde el anfitrión → ambos pasan al resumen sin recargar; el invitado no ve "Cerrar mesa"; los montos coinciden con "con propina" que se veía antes.
- [ ] **Step 4:** `npx tsc -b && npm run lint` limpio.
- [ ] **Step 5: Commit** `feat: cerrar mesa y resumen de salida cerrada`.

### Task 4: Lista "Mis salidas" en `Home`

**Files:**
- Create: `src/lib/useSalidas.ts`
- Modify: `src/App.tsx` (pasar `uid` a `Home`)
- Modify: `src/screens/Home.tsx`

**Interfaces:**
- Consumes: `amount_due`, `closed_at` (Task 2/3).
- Produces: `useSalidas(uid: string | null): { salidas: Salida[]; loading: boolean }` con
  `type Salida = { billId: string; merchant: string | null; status: Bill["status"]; total: number | null; currency: string; date: string; amountDue: number | null; isHost: boolean }`.
  Consulta: `supabase.from("bill_members").select("is_host, amount_due, joined_at, bills(id, merchant, status, total, currency, created_at, closed_at)").eq("user_id", uid).order("joined_at", { ascending: false })`. Filtra `status === "draft"`. Ordena: las no `closed` primero, luego el resto en el orden de la consulta. `date` = `closed_at ?? created_at`. Con `uid === null` devuelve `{ salidas: [], loading: false }` sin consultar.

- [ ] **Step 1:** `App.tsx`: `<Home uid={uid} />` en ambos lugares; `Home({ uid }: { uid: string | null })`.
- [ ] **Step 2:** Implementar `useSalidas`.
- [ ] **Step 3:** En `Home`, si `salidas.length > 0`, una sección "Mis salidas" antes del hero. Fila: `merchant ?? "Salida sin nombre"` · fecha corta (`toLocaleDateString("es-CL", { day: "numeric", month: "short" })`) · `closed` → "Pagaste {money(amountDue, currency)}"; si no → pill "En curso". Toda la fila es enlace a `#/b/{billId}` (la mesa abierta, o el resumen de Task 3 si está cerrada). Sin salidas o cargando → no se pinta nada (Review Focus 5).
- [ ] **Step 4: Verificar a mano**: con la mesa cerrada de Task 3, recargar `#/` en ambos navegadores → cada uno ve su salida con su propio monto; un navegador nuevo sin salidas ve la portada igual que antes; crear una mesa nueva sin terminar la boleta (`draft`) no aparece.
- [ ] **Step 5:** `npx tsc -b && npm run lint && npm run build` limpio.
- [ ] **Step 6: Commit** `feat: Mis salidas en el inicio`.
