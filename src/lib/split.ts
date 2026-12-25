import type { Item, Receipt } from "./supabase";

export type Claim = { item_id: string; user_id: string; bill_id: string; shares: number };
export type Member = { bill_id: string; user_id: string; name: string; is_host: boolean; joined_at?: string; amount_due?: number | null };

/** Reparte `total` (entero) según `weights` con el método del mayor resto. */
export function largestRemainder(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) out[order[k][1]]++;
  return out;
}

export function itemShares(total: number, claims: Pick<Claim, "user_id" | "shares">[]) {
  const sorted = [...claims].sort((a, b) => a.user_id.localeCompare(b.user_id));
  const parts = largestRemainder(total, sorted.map((c) => c.shares));
  const totalShares = sorted.reduce((sum, c) => sum + c.shares, 0);
  return sorted.map((c, i) => ({ userId: c.user_id, amount: parts[i], fraction: c.shares / totalShares }));
}

export type Split = {
  /** Lo que debe cada persona (ítems − descuento proporcional), sin propina. */
  owed: Record<string, number>;
  /** Lo que lleva cada persona: ítems reclamados con su fracción y su parte de las boletas parejas. */
  lines: Record<string, { name: string; fraction: number; equal?: true }[]>;
  byItem: Record<string, ReturnType<typeof itemShares>>;
  tableTotal: number;
  assigned: number;
  missing: number;
  itemCount: number;
  ownedCount: number;
  /** Hay algo que cobrar y nada queda sin dueño. */
  done: boolean;
};

/** Boletas que cuentan para la mesa: las listas o, si ninguna lo está, las que se están revisando. */
export function activeReceipts(receipts: Receipt[]) {
  const open = receipts.filter((r) => r.status === "open");
  return open.length ? open : receipts;
}

/** Parte de cada miembro en una boleta que se divide pareja. */
export function equalShares(total: number, members: Pick<Member, "user_id">[]) {
  return itemShares(total, members.map(({ user_id }) => ({ user_id, shares: 1 })));
}

export function computeSplit(items: Item[], claims: Claim[], members: Member[], receipts: Receipt[]): Split {
  const uids = members.map((m) => m.user_id);
  const memberIds = new Set(uids);
  const claimsByItem = new Map<string, Claim[]>();
  for (const claim of claims) {
    if (!memberIds.has(claim.user_id)) continue;
    const itemClaims = claimsByItem.get(claim.item_id);
    if (itemClaims) itemClaims.push(claim);
    else claimsByItem.set(claim.item_id, [claim]);
  }
  const owed: Record<string, number> = Object.fromEntries(uids.map((u) => [u, 0]));
  const lines: Split["lines"] = Object.fromEntries(uids.map((u) => [u, []]));
  const byItem: Split["byItem"] = {};
  let tableTotal = 0;
  let itemCount = 0;
  let ownedCount = 0;
  let equalCount = 0;

  for (const receipt of activeReceipts(receipts)) {
    if (receipt.split_mode === "equal") {
      equalCount++;
      const total = receipt.total ?? 0;
      tableTotal += total;
      for (const { userId, amount, fraction } of equalShares(total, members)) {
        owed[userId] += amount;
        lines[userId].push({ name: receipt.merchant?.trim() || "la cuenta", fraction, equal: true });
      }
      continue;
    }

    const sub: Record<string, number> = Object.fromEntries(uids.map((u) => [u, 0]));
    let unassigned = 0;
    let discount = 0;
    let itemsSum = 0;
    for (const it of items) {
      if (it.receipt_id !== receipt.id) continue;
      if (it.kind === "discount") { discount += Math.abs(it.line_total); continue; }
      itemCount++;
      itemsSum += it.line_total;
      const cs = claimsByItem.get(it.id);
      if (!cs) { unassigned += it.line_total; continue; }
      ownedCount++;
      const parts = itemShares(it.line_total, cs);
      byItem[it.id] = parts;
      for (const { userId, amount, fraction } of parts) {
        sub[userId] += amount;
        lines[userId].push({ name: it.name, fraction });
      }
    }
    tableTotal += receipt.total ?? itemsSum - discount;

    // El descuento de una boleta se reparte en proporción a lo consumido en ella (lo sin dueño también carga su parte).
    const discParts = largestRemainder(discount, [...uids.map((u) => sub[u]), unassigned]);
    uids.forEach((u, i) => { owed[u] += sub[u] - discParts[i]; });
  }

  const assigned = uids.reduce((a, u) => a + owed[u], 0);
  return {
    owed, lines, byItem, tableTotal, assigned, missing: Math.max(0, tableTotal - assigned), itemCount, ownedCount,
    done: itemCount + equalCount > 0 && ownedCount === itemCount,
  };
}

/** Recargo: el último paga `pct`% del total de la mesa y el resto lo recibe de descuento. */
/** Recargo sobre lo que suma el perdedor; se reparte parejo como descuento entre los demás. */
export function surcharge(loserTotal: number, pct: number, others: number) {
  const extra = Math.round((loserTotal * pct) / 100);
  return { extra, each: Math.floor(extra / Math.max(1, others)) };
}

/** Monto final que paga cada miembro al cerrar la mesa: lo que debe + su propina redondeada. */
export function closingAmounts(split: Split, members: Member[], tipPct: number): Record<string, number> {
  return Object.fromEntries(members.map((m) => {
    const owed = split.owed[m.user_id] ?? 0;
    return [m.user_id, owed + Math.round((owed * tipPct) / 100)];
  }));
}

export type Transfer = { from: string; to: string; amount: number };

/**
 * Quién le transfiere a quién para que cada uno termine pagando su monto final.
 * Cada pagador puso su parte del total (propina incluida) en proporción a sus boletas.
 */
export function settleUp(amounts: Record<string, number>, receipts: Receipt[], hostId: string): Transfer[] {
  const total = Object.values(amounts).reduce((a, b) => a + b, 0);
  const paid = largestRemainder(total, receipts.map((r) => r.total ?? 0));
  const net: Record<string, number> = Object.fromEntries(Object.entries(amounts).map(([u, amount]) => [u, -amount]));
  receipts.forEach((r, i) => {
    const payer = r.paid_by ?? hostId;
    net[payer] = (net[payer] ?? 0) + paid[i];
  });

  const byAmount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const creditors = Object.entries(net).filter(([, n]) => n > 0).sort(byAmount);
  const debtors = Object.entries(net).filter(([, n]) => n < 0).map(([u, n]): [string, number] => [u, -n]).sort(byAmount);
  const transfers: Transfer[] = [];
  for (let c = 0, d = 0; c < creditors.length && d < debtors.length;) {
    const amount = Math.min(creditors[c][1], debtors[d][1]);
    transfers.push({ from: debtors[d][0], to: creditors[c][0], amount });
    if ((creditors[c][1] -= amount) === 0) c++;
    if ((debtors[d][1] -= amount) === 0) d++;
  }
  return transfers;
}
