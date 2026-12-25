import { useEffect, useMemo, useState } from "react";
import { supabase, type Receipt } from "../lib/supabase";
import { money } from "../lib/format";
import { closingAmounts, computeSplit, equalShares, itemShares, settleUp, type Claim, type Split } from "../lib/split";
import { useTable } from "../lib/useTable";
import { go } from "../App";
import { Brand } from "../components/Logo";
import { LogoLoader } from "../components/LogoLoader";
import { Qr, ShareLink, joinUrl } from "../components/Qr";
import { loadRoundResults, prefetchRounds, useRound, useFollowHost } from "../lib/useRound";
import { applyRoundSurcharge, computeRoundSurcharge, latestCompletedRound } from "../lib/games";

/** Los invitados entran solos al juego cuando el anfitrión lo inicia. */
function FollowHost({ billId, uid, name, joinedAt }: { billId: string; uid: string; name: string; joinedAt?: string }) {
  useFollowHost(useRound(billId, uid, name), billId, go, { joinedAt });
  return null;
}

function names(list: string[]) {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}`;
}
function describe(lines: Split["lines"][string]) {
  if (!lines.length) return "Toca lo que comiste para sumarlo a tu parte";
  return names(lines.map((l) => (l.equal ? `partes iguales de ${l.name}` : l.fraction === 1 ? l.name : l.fraction === .5 ? `la mitad del ${l.name}` : `parte del ${l.name}`)));
}

export default function Mesa({ billId, uid, receiptId }: { billId: string; uid: string; receiptId?: string }) {
  const { data, error, setData, reload } = useTable(billId);
  const [actionError, setActionError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [claimPending, setClaimPending] = useState(false);
  const [draft, setDraft] = useState<{ itemId: string; users: string[] } | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [expandedShares, setExpandedShares] = useState<Set<string>>(new Set());

  useEffect(() => { void prefetchRounds(billId); }, [billId]);

  const split = useMemo(
    () => (data ? computeSplit(data.items, data.claims, data.members, data.receipts) : null),
    [data],
  );

  if (error) return <main className="app"><header className="topbar"><Brand /></header><div className="error">{error}</div></main>;
  if (!data || !split) return <LogoLoader label="Abriendo la mesa…" />;

  const { bill, members, receipts, items, claims } = data;
  const me = members.find((m) => m.user_id === uid);
  const cur = bill.currency;
  const nameOf = (u: string) => (u === uid ? "Tú" : members.find((m) => m.user_id === u)?.name ?? "Alguien");
  const myPart = split.owed[uid] ?? 0;
  const pct = split.tableTotal ? Math.min(100, (split.assigned / split.tableTotal) * 100) : 0;
  const missingItems = split.itemCount - split.ownedCount;
  const { done } = split;
  const ready = receipts.filter((r) => r.status === "open");
  const unfinished = ready.length ? receipts.filter((r) => r.status !== "open") : [];
  const hasItems = split.itemCount > 0;
  const receiptName = (r: Receipt) => r.merchant?.trim() || `Boleta ${receipts.indexOf(r) + 1}`;
  const payerOf = (r: Receipt) => r.paid_by ?? bill.host_id;
  const payers = new Set(ready.map(payerOf));
  const detail = ready.length > 1 ? ready.find((r) => r.id === receiptId) : undefined;
  const tip = Math.round((myPart * bill.tip_pct) / 100);
  const closed = bill.status === "closed";
  const isHost = bill.host_id === uid;
  const minigamesPath = `/b/${billId}/${isHost ? "ronda" : "minijuegos"}`;
  const canEditSplit = isHost && !closed && members.length > 1;
  const paidOf = (u: string) => members.find((m) => m.user_id === u)?.amount_due ?? 0;
  const busy = closing || claimPending;

  async function closeBill() {
    if (!split || closed || busy) return;
    if (!confirm("¿Cerrar la mesa? Lo que debe cada uno queda guardado y ya no se puede cambiar.")) return;
    setClosing(true); setActionError(null);
    const claimSnapshot: Record<string, Record<string, number>> = {};
    for (const { item_id, user_id, shares } of claims) {
      if (split.byItem[item_id]?.some((part) => part.userId === user_id)) {
        (claimSnapshot[item_id] ??= {})[user_id] = shares;
      }
    }
    const results = await loadRoundResults(billId);
    if (results.error) {
      setClosing(false);
      setActionError(`No pudimos consultar las rondas: ${results.error.message}`);
      return;
    }
    const latest = latestCompletedRound(results.rounds, results.scores, members);
    const payout = latest && computeRoundSurcharge(latest.board, latest.round, split.owed);
    const amounts = applyRoundSurcharge(closingAmounts(split, members, bill.tip_pct), payout);
    const { error } = await supabase.rpc("close_bill", {
      b: billId, amounts, claim_snapshot: claimSnapshot,
    });
    setClosing(false);
    const msg: Record<string, string> = {
      "not host": "Solo el anfitrión puede cerrar la mesa.",
      "bill not open": "La mesa ya estaba cerrada.",
      "members mismatch": "Alguien entró recién a la mesa. Revisa y vuelve a cerrar.",
      "unclaimed items": "Faltan ítems por reclamar. Revisa la mesa y vuelve a cerrar.",
      "receipt in review": "Hay una boleta sin terminar. Termínala o quítala antes de cerrar.",
      "claims changed": "Los reclamos cambiaron. Revisa la mesa y vuelve a cerrar.",
      "sum below total": "Los montos no alcanzan al total de la boleta.",
    };
    if (error) setActionError(msg[error.message] ?? error.message);
    void reload();
  }

  async function toggle(itemId: string) {
    if (closed || busy) return;
    setActionError(null);
    setClaimPending(true);
    const previous = claims.find((c) => c.item_id === itemId && c.user_id === uid);
    const otherClaims = (list: Claim[]) => list.filter((c) => !(c.item_id === itemId && c.user_id === uid));
    // Optimista: la mesa entera lo verá por Realtime.
    setData((d) => d && {
      ...d,
      claims: previous
        ? otherClaims(d.claims)
        : [...otherClaims(d.claims), { item_id: itemId, user_id: uid, bill_id: billId, shares: 1 }],
    });
    const res = previous
      ? await supabase.from("claims").delete().eq("item_id", itemId).eq("user_id", uid)
      : await supabase.from("claims").insert({ item_id: itemId, bill_id: billId, shares: 1 });
    if (res.error) {
      setData((d) => d && {
        ...d,
        claims: previous ? [...otherClaims(d.claims), previous] : otherClaims(d.claims),
      });
      setActionError(res.error.message.includes("bill closed")
        ? "La mesa ya está cerrada."
        : `No pudimos actualizar el reclamo: ${res.error.message}`);
      await reload();
    }
    setClaimPending(false);
  }

  async function saveSplit() {
    if (!canEditSplit || busy || !draft?.users.length) return;
    setClaimPending(true);
    setActionError(null);
    setSplitError(null);
    const { error } = await supabase.rpc("split_item", { it: draft.itemId, users: draft.users });
    if (error) {
      setSplitError(`No pudimos guardar la división: ${error.message}`);
    } else {
      await reload();
      setDraft(null);
    }
    setClaimPending(false);
  }

  async function removeReceipt(receipt: Receipt) {
    if (closed || busy) return;
    if (!confirm(`¿Quitar "${receiptName(receipt)}"? También se borran sus ítems y reclamos.`)) return;
    setClaimPending(true); setActionError(null);
    const { error } = await supabase.rpc("delete_receipt", { p_receipt_id: receipt.id });
    if (error) setActionError(`No pudimos quitar la boleta: ${error.message}`);
    else if (detail) go(`/b/${billId}`);
    await reload();
    setClaimPending(false);
  }

  async function setPayer(receipt: Receipt, userId: string) {
    if (closed || busy) return;
    setClaimPending(true); setActionError(null);
    const { error } = await supabase.rpc("set_receipt_payer", { p_receipt_id: receipt.id, p_user_id: userId });
    if (error) setActionError(`No pudimos guardar quién pagó: ${error.message}`);
    await reload();
    setClaimPending(false);
  }

  const itemList = (receipt: Receipt) => (
    <div className="list">
      {items.filter((i) => i.kind === "item" && i.receipt_id === receipt.id).map((it) => {
        const parts = split.byItem[it.id] ?? [];
        const owners = parts.map((part) => part.userId);
        const mine = owners.includes(uid);
        const label = names(owners.map(nameOf));
        const keepActionsInline = canEditSplit && (owners.length > 1 || (owners.length > 0 && !mine));
        const editing = canEditSplit && draft?.itemId === it.id;
        const preview = editing ? itemShares(it.line_total, draft.users.map((user_id) => ({ user_id, shares: 1 }))) : [];
        const shared = parts.length > 1;
        const sharesId = `shares-${it.id}`;
        const sharesExpanded = expandedShares.has(it.id);
        return (
          <div key={it.id} className="list-row split-row">
            <div className={`split-row-top${keepActionsInline ? " split-row-inline" : ""}`}>
              <div>
                <p className="name">{it.name}{it.qty > 1 ? ` ×${it.qty}` : ""}</p>
                <p className="sub num">
                  {money(it.line_total, cur)}
                  {!owners.length && <> · <span style={{ color: "var(--brasa-ink)" }}>Sin dueño</span></>}
                </p>
              </div>
              {!closed && (
                <div className="split-actions">
                  <button className="btn btn-ghost btn-sm" onClick={() => toggle(it.id)} disabled={busy || editing}
                    aria-label={mine ? `Soltar ${it.name}` : owners.length ? `Sumarme a ${it.name}, que tiene ${label}` : undefined}>
                    {mine ? "Soltar" : owners.length ? "Sumarme" : "Reclamar"}
                  </button>
                  {canEditSplit && (
                    <button className="btn btn-ghost btn-sm" disabled={busy} aria-expanded={editing}
                      aria-controls={editing ? `split-${it.id}` : undefined}
                      aria-label={`${owners.length > 1 ? "Editar división de" : "Dividir"} ${it.name}`}
                      onClick={() => {
                        setSplitError(null);
                        setDraft(editing ? null : { itemId: it.id, users: owners.length ? owners : [uid] });
                      }}>
                      {owners.length > 1 ? "Editar división" : "Dividir"}
                    </button>
                  )}
                </div>
              )}
            </div>
            {shared && (
              <button type="button" className="btn btn-ghost btn-sm split-shares-toggle"
                aria-expanded={sharesExpanded} aria-controls={sharesId}
                onClick={() => setExpandedShares((current) => {
                  const next = new Set(current);
                  if (next.has(it.id)) next.delete(it.id);
                  else next.add(it.id);
                  return next;
                })}>
                Entre {parts.length} personas
              </button>
            )}
            {parts.length > 0 && (
              <ul className="split-shares" id={sharesId} aria-label={`Partes de ${it.name}`} hidden={shared && !sharesExpanded}>
                {parts.map(({ userId, amount }) => (
                  <li key={userId} className={`pill ${userId === uid ? "pill-menta" : "pill-gray"}`}>
                    {nameOf(userId)} <span className="num">{money(amount, cur)}</span>
                  </li>
                ))}
              </ul>
            )}
            {editing && (
              <fieldset className="split-editor" id={`split-${it.id}`} disabled={busy}>
                <legend>¿Quiénes comparten {it.name}?</legend>
                <p className="sub">
                  El total de {it.qty > 1 ? `las ${it.qty} unidades` : "este ítem"} se reparte en partes iguales.
                  {owners.length > 0 && " Al guardar, se reemplaza la asignación actual."}
                </p>
                <button className="btn btn-ghost btn-sm" type="button" disabled={draft.users.length === members.length}
                  onClick={() => setDraft({ itemId: it.id, users: members.map((m) => m.user_id) })}>
                  Seleccionar a todos
                </button>
                {members.map(({ user_id: userId }) => {
                  const part = preview.find((p) => p.userId === userId);
                  return (
                    <label key={userId} className="split-option">
                      <input type="checkbox" checked={!!part} onChange={(e) => setDraft({
                        itemId: it.id,
                        users: e.target.checked ? [...draft.users, userId] : draft.users.filter((u) => u !== userId),
                      })} />
                      <span>{nameOf(userId)}</span>
                      {part && <span className="num">{money(part.amount, cur)}</span>}
                    </label>
                  );
                })}
                {splitError && <div className="error" role="alert">{splitError}</div>}
                <div className="split-actions">
                  <button className="btn btn-primary btn-sm" disabled={!draft.users.length} onClick={saveSplit}>Guardar división</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>Cancelar</button>
                </div>
              </fieldset>
            )}
          </div>
        );
      })}
    </div>
  );

  const payerLine = (r: Receipt) => {
    const payer = payerOf(r);
    if (!isHost || closed || members.length < 2) return <p className="receipt-payer">Pagó <strong>{nameOf(payer)}</strong></p>;
    return (
      <label className="receipt-payer">Pagó
        <select value={payer} disabled={busy} aria-label={`Quién pagó ${receiptName(r)}`} onChange={(e) => setPayer(r, e.target.value)}>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{nameOf(m.user_id)}</option>)}
        </select>
      </label>
    );
  };
  const receiptSummary = (r: Receipt) => `${r.split_mode === "equal" ? "Partes iguales" : "Por ítem"} · ${money(r.total ?? 0, cur)}`;

  const receiptRow = (r: Receipt) => {
    const unowned = r.split_mode === "equal" ? 0
      : items.filter((i) => i.kind === "item" && i.receipt_id === r.id && !split.byItem[i.id]).length;
    return (
      <section key={r.id} className="receipt-card" aria-label={receiptName(r)}>
        <a href={`#/b/${billId}/detalle/${r.id}`} aria-label={`Ver boleta ${receiptName(r)}`}>
          <span>
            <span className="name">{receiptName(r)}</span>
            <span className="sub num">
              {receiptSummary(r)}
              {unowned > 0 && <> · <span style={{ color: "var(--brasa-ink)" }}>{unowned} sin dueño</span></>}
            </span>
          </span>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
        </a>
        {payerLine(r)}
      </section>
    );
  };

  const receiptSection = (r: Receipt) => {
    const mine = equalShares(r.total ?? 0, members).find((part) => part.userId === uid)?.amount ?? 0;
    return (
      <section key={r.id} className="receipt" aria-label={receiptName(r)}>
        <div className="receipt-head">
          <div>
            <h3>{receiptName(r)}</h3>
            <p className="muted num" style={{ marginTop: 2, fontSize: 13 }}>{receiptSummary(r)}</p>
            {payerLine(r)}
          </div>
          {isHost && !closed && (
            <div className="receipt-actions">
              <a href={`#/b/${billId}/revision/${r.id}`} className="btn btn-ghost btn-sm" aria-label={`Editar boleta ${receiptName(r)}`}>Editar</a>
              {ready.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-label={`Quitar boleta ${receiptName(r)}`}
                  onClick={() => removeReceipt(r)}>Quitar</button>
              )}
            </div>
          )}
        </div>
        {r.split_mode === "equal" ? (
          <div className="list">
            <div className="list-row">
              <div>
                <p className="name">Entre {members.length} {members.length === 1 ? "persona" : "personas"}</p>
                <p className="sub">{closed ? "Se dividió parejo." : "Si entra alguien más, se vuelve a dividir."}</p>
              </div>
              <span className="pill pill-menta num">Tú {money(mine, cur)}</span>
            </div>
          </div>
        ) : itemList(r)}
      </section>
    );
  };

  const falta = (
    <div className={`falta${done ? " ok" : ""}`}>
      <div className="row">
        <span className="dot" style={{ background: done ? "var(--menta)" : "var(--brasa)" }} />
        <div>
          <p style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.3 }}>{closed ? "Mesa cerrada" : done ? "Todo tiene dueño" : "Falta asignar"}</p>
          <p className="ink-2" style={{ marginTop: 2, fontSize: 13 }}>
            {closed ? "Los montos quedaron guardados" : done ? "La cuenta cuadra" : `${missingItems} ${missingItems === 1 ? "ítem" : "ítems"} sin dueño`}
          </p>
        </div>
      </div>
      <p className="amt num">{money(done ? split.tableTotal : split.missing, cur)}</p>
    </div>
  );

  const transfers = payers.size > 1 && (closed || done)
    ? settleUp(closed ? Object.fromEntries(members.map((m) => [m.user_id, paidOf(m.user_id)])) : closingAmounts(split, members, bill.tip_pct), ready, bill.host_id)
    : [];
  const [onlyPayer] = payers;
  const settlement = members.length > 1 && payers.size > 1 ? (
    <div role="group" aria-label="Transferencias" style={{ marginTop: 16 }}>
      <p className="eyebrow">Transferencias{transfers.length > 0 && bill.tip_pct > 0 ? ` · con propina ${bill.tip_pct}%` : ""}</p>
      {transfers.map(({ from, to, amount }) => (
        <div key={`${from}-${to}`} className="debe-row">
          <span style={{ flex: 1, minWidth: 0, fontSize: 15 }}>
            {from === uid ? `Le transfieres a ${nameOf(to)}` : to === uid ? `${nameOf(from)} te transfiere` : `${nameOf(from)} le transfiere a ${nameOf(to)}`}
          </span>
          <span className="num" style={{ fontSize: 16, fontWeight: 500 }}>{money(amount, cur)}</span>
        </div>
      ))}
      {!transfers.length && (
        <p style={{ marginTop: 6, fontSize: 13, color: "var(--on-panel-muted)" }}>
          {closed || done ? "Nadie le debe a nadie." : "Cuando todo tenga dueño verás quién le transfiere a quién."}
        </p>
      )}
    </div>
  ) : (ready.length > 1 || (ready.length === 1 && onlyPayer !== bill.host_id)) && (
    <p style={{ marginTop: 6, fontSize: 13, color: "var(--on-panel-muted)" }}>
      {ready.length > 1 && `Un solo monto por persona, sumando ${ready.length} boletas. `}
      {onlyPayer === uid ? "Todos te transfieren a ti." : `Todos le transfieren a ${nameOf(onlyPayer)}.`}
    </p>
  );

  const cadaUno = (
    <section className="panel" style={{ padding: 24 }} aria-label={closed ? "Cada uno pagó" : "Cada uno debe"}>
      <p className="eyebrow">{closed ? "Cada uno pagó" : "Cada uno debe"}</p>
      <div style={{ marginTop: 12 }}>
        {members.map((m) => {
          const owed = closed ? m.amount_due ?? 0 : split.owed[m.user_id] ?? 0;
          const me = m.user_id === uid;
          return (
            <div key={m.user_id} className="debe-row">
              <span className={`avatar${me ? " me" : ""}`} aria-hidden="true">{(me ? "Tú" : m.name).charAt(0).toUpperCase()}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 16, fontWeight: 500 }}>{me ? "Tú" : m.name}</span>
                {(split.lines[m.user_id] ?? []).length > 0 && (
                  <span style={{ display: "block", marginTop: 2, fontSize: 13, lineHeight: 1.35, color: "var(--on-panel-muted)" }}>
                    {describe(split.lines[m.user_id] ?? [])}
                  </span>
                )}
              </span>
              {closed || owed > 0
                ? <span className="num" style={{ fontSize: 18, fontWeight: 500 }}>{money(owed, cur)}</span>
                : <span style={{ fontSize: 14, color: "var(--on-panel-muted)" }}>Eligiendo</span>}
            </div>
          );
        })}
      </div>
      <div className="bar" style={{ marginTop: 16 }}><div style={{ width: `${pct}%` }} /></div>
      <p className="num" style={{ marginTop: 10, fontSize: 13, color: "var(--on-panel-muted)" }}>{money(split.assigned, cur)} de {money(split.tableTotal, cur)} asignados</p>
      {settlement}
    </section>
  );

  const qrUrl = joinUrl(bill.code);
  const shareLink = <ShareLink url={qrUrl} text={`Súmate a "${bill.merchant || "la mesa"}" en Divider. Código ${bill.code}`} />;

  return (
    <main className="app mesa-page">
      {!isHost && me && <FollowHost billId={billId} uid={uid} name={me.name} joinedAt={me.joined_at} />}
      <header className="topbar">
        <Brand />
        <div className="row" style={{ gap: 12 }}>
          <span className="pill pill-outline">Mesa {bill.code} · {members.length} {members.length === 1 ? "persona" : "personas"}</span>
        </div>
      </header>

      <div className="mesa-title">
        <h1>{closed ? "La cuenta quedó cerrada." : done && !hasItems ? "La cuenta va pareja." : "Todos reclaman, la cuenta se arma."}</h1>
        <p className="lede" style={{ marginTop: 12 }}>
          {closed
            ? "Esto es lo que pagó cada uno, con propina. Queda guardado en Mis salidas."
            : done && !hasItems ? "Cada uno paga lo mismo. Pueden ir directo a los juegos."
            : "La mesa ve los mismos montos en tiempo real. Cuando no quede nada sin dueño, se abre la ronda de juegos."}
        </p>
      </div>

      <div className="mesa-grid">
        {!closed && (
          <aside className="mesa-qr-card">
            <p className="eyebrow" style={{ marginBottom: 16 }}>Entra con tu teléfono</p>
            <Qr value={qrUrl} label={`Código QR para entrar a la mesa ${bill.code}`} />
            <p className="code" style={{ marginTop: 16 }}>{bill.code}</p>
            <p className="ink-2" style={{ marginTop: 8, fontSize: 14, lineHeight: 1.45 }}>Escanea el QR o escribe el código. Solo pide tu nombre.</p>
            <div style={{ marginTop: 16 }}>{shareLink}</div>
          </aside>
        )}

        <div className="mesa-main stack" style={{ gap: 16 }}>
          <section className="panel tu-parte" aria-label="Tu parte">
            <h2 style={{ fontFamily: "var(--font-body)", fontSize: 13, fontWeight: 500, lineHeight: 1.35, color: "var(--on-panel-muted)", letterSpacing: ".005em" }}>{closed ? "Pagaste" : "Tu parte"}</h2>
            <p className="num" style={{ marginTop: 8, fontSize: 64, fontWeight: 500, lineHeight: .95, letterSpacing: "-.045em" }}>{money(closed ? paidOf(uid) : myPart, cur)}</p>
            <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.4, color: "var(--on-panel-muted)" }}>
              {closed ? `${describe(split.lines[uid] ?? [])}${bill.tip_pct > 0 ? ` · incluye propina ${bill.tip_pct}%` : ""}` : describe(split.lines[uid] ?? [])}
              {!closed && myPart > 0 && bill.tip_pct > 0 && <> · con propina {bill.tip_pct}%: <span className="num" style={{ color: "var(--on-panel)" }}>{money(myPart + tip, cur)}</span></>}
            </p>
            <div className="bar" style={{ marginTop: 18 }}><div style={{ width: `${pct}%` }} /></div>
            <div className="topbar" style={{ marginTop: 10, minHeight: 0 }}>
              <span style={{ fontSize: 13 }}>{done && !hasItems ? "En partes iguales" : `${split.ownedCount} de ${split.itemCount} ítems con dueño`}</span>
              <span className="mono" style={{ fontSize: 12, color: "var(--on-panel-muted)" }}>{money(split.assigned, cur)} de {money(split.tableTotal, cur)}</span>
            </div>
          </section>

          <div className="falta-mobile">{falta}</div>
          {!closed && done && (
            <button type="button" className="btn btn-ghost btn-md btn-block mesa-qr-btn" onClick={() => go(`/b/${billId}/qr/mesa`)}>
              Mostrar QR para invitar
            </button>
          )}

          <div>
            <div className="topbar" style={{ minHeight: 36, marginBottom: 12 }}>
              {detail
                ? <a href={`#/b/${billId}`} className="link-btn">← Todas las boletas</a>
                : <p className="eyebrow">{ready.length > 1 ? `Boletas de la mesa (${ready.length})` : "Lo que pidió la mesa"}</p>}
              {isHost && !closed && !detail && ready.length > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(`/b/${billId}/boleta/${crypto.randomUUID()}`)}>
                  Agregar otra boleta
                </button>
              )}
            </div>
            {!closed && hasItems && (detail || ready.length < 2) && members.length > 1 && detail?.split_mode !== "equal" && (
              <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
                {isHost ? "Reclama lo tuyo o usa Dividir para elegir con quién lo compartes." : "Reclama lo tuyo. Solo el anfitrión puede usar Dividir."}
              </p>
            )}
            {!closed && !detail && ready.length > 1 && <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>Toca una boleta para reclamar lo tuyo.</p>}
            {detail ? receiptSection(detail) : ready.length > 1 ? ready.map(receiptRow) : ready.length ? receiptSection(ready[0]) : <p className="lede">Todavía no hay ítems. El anfitrión está revisando la boleta.</p>}
            {isHost && !closed && !detail && unfinished.map((r) => (
              <section key={r.id} className="receipt" aria-label={`${receiptName(r)}, sin terminar`}>
                <div className="receipt-head" style={{ marginBottom: 0 }}>
                  <div>
                    <h3>{receiptName(r)}</h3>
                    <p style={{ marginTop: 2, fontSize: 13, color: "var(--brasa-ink)" }}>Falta revisarla para sumarla a la mesa</p>
                  </div>
                  <div className="receipt-actions">
                    <a href={`#/b/${billId}/division/${r.id}`} className="btn btn-primary btn-sm">Terminar</a>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} aria-label={`Quitar boleta ${receiptName(r)}`}
                      onClick={() => removeReceipt(r)}>Quitar</button>
                  </div>
                </div>
              </section>
            ))}
          </div>
          <div className="cada-uno-mobile">{cadaUno}</div>
          {actionError && <div className="error" role="alert">{actionError}</div>}
        </div>

        <aside className="mesa-side">
          {falta}
          {cadaUno}
        </aside>
      </div>

      <div className="sticky-cta stack" style={{ gap: 10 }}>
        {closed ? (
          <>
            <button className="btn btn-primary btn-block" onClick={() => go(minigamesPath)}>{isHost ? "¿Se la juegan?" : "Minijuegos"}</button>
            <a href="#/salidas" className="btn btn-ghost btn-block">Ver mis salidas</a>
          </>
        ) : done ? (
          <>
            <button className="btn btn-primary btn-block" onClick={() => go(minigamesPath)}>{isHost ? "¿Una ronda?" : "Minijuegos"}</button>
            {isHost && (
              <button className="btn btn-ghost btn-block" onClick={closeBill} disabled={closing || claimPending}>
                {closing ? "Cerrando…" : "Cerrar mesa"}
              </button>
            )}
          </>
        ) : (
          <>
            <button className="btn btn-primary btn-block mesa-qr-btn" onClick={() => go(`/b/${billId}/qr/mesa`)}>Mostrar QR para invitar</button>
            <button className="btn btn-ghost btn-block" onClick={() => go(minigamesPath)}>Minijuegos</button>
          </>
        )}
      </div>
    </main>
  );
}
