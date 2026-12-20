import { useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { money } from "../lib/format";
import { closingAmounts, computeSplit, itemShares, type Claim } from "../lib/split";
import { useTable } from "../lib/useTable";
import { go } from "../App";
import { Brand } from "../components/Logo";
import { ModalSheet } from "../components/ModalSheet";
import { Qr, ShareLink, joinUrl } from "../components/Qr";
import { loadRoundResults, useRound, useFollowHost } from "../lib/useRound";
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
function describe(lines: { name: string; fraction: number }[]) {
  if (!lines.length) return "Toca lo que comiste para sumarlo a tu parte";
  return names(lines.map((l) => (l.fraction === 1 ? l.name : l.fraction === .5 ? `la mitad del ${l.name}` : `parte del ${l.name}`)));
}

export default function Mesa({ billId, uid }: { billId: string; uid: string }) {
  const { data, error, setData, reload } = useTable(billId);
  const [qrTrigger, setQrTrigger] = useState<HTMLButtonElement | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [claimPending, setClaimPending] = useState(false);
  const [draft, setDraft] = useState<{ itemId: string; users: string[] } | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [expandedShares, setExpandedShares] = useState<Set<string>>(new Set());

  const split = useMemo(
    () => (data ? computeSplit(data.items, data.claims, data.members, data.bill.total) : null),
    [data],
  );

  if (error) return <main className="app"><header className="topbar"><Brand /></header><div className="error">{error}</div></main>;
  if (!data || !split) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Abriendo la mesa…</div></main>;

  const { bill, members, items, claims } = data;
  const me = members.find((m) => m.user_id === uid);
  const cur = bill.currency;
  const nameOf = (u: string) => (u === uid ? "Tú" : members.find((m) => m.user_id === u)?.name ?? "Alguien");
  const myPart = split.owed[uid] ?? 0;
  const pct = split.tableTotal ? Math.min(100, (split.assigned / split.tableTotal) * 100) : 0;
  const missingItems = split.itemCount - split.ownedCount;
  const done = split.itemCount > 0 && missingItems === 0;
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

  const itemRows = items.filter((i) => i.kind === "item");
  const list = (
    <div className="list">
      {itemRows.map((it) => {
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
        <h1>{closed ? "La cuenta quedó cerrada." : "Todos reclaman, la cuenta se arma."}</h1>
        <p className="lede" style={{ marginTop: 12 }}>
          {closed
            ? "Esto es lo que pagó cada uno, con propina. Queda guardado en Mis salidas."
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
              <span style={{ fontSize: 13 }}>{split.ownedCount} de {split.itemCount} ítems con dueño</span>
              <span className="mono" style={{ fontSize: 12, color: "var(--on-panel-muted)" }}>{money(split.assigned, cur)} de {money(split.tableTotal, cur)}</span>
            </div>
          </section>

          <div className="falta-mobile">{falta}</div>
          {!closed && done && (
            <button type="button" className="btn btn-ghost btn-md btn-block mesa-qr-btn" aria-haspopup="dialog" onClick={(e) => setQrTrigger(e.currentTarget)}>
              Mostrar QR para invitar
            </button>
          )}

          <div>
            <p className="eyebrow" style={{ marginBottom: 12 }}>Lo que pidió la mesa</p>
            {!closed && members.length > 1 && (
              <p className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
                {isHost ? "Reclama lo tuyo o usa Dividir para elegir con quién lo compartes." : "Reclama lo tuyo. Solo el anfitrión puede usar Dividir."}
              </p>
            )}
            {itemRows.length ? list : <p className="lede">Todavía no hay ítems. El anfitrión está revisando la boleta.</p>}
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
            <button className="btn btn-primary btn-block mesa-qr-btn" aria-haspopup="dialog" onClick={(e) => setQrTrigger(e.currentTarget)}>Mostrar QR para invitar</button>
            <button className="btn btn-ghost btn-block" onClick={() => go(minigamesPath)}>Minijuegos</button>
          </>
        )}
      </div>

      {!closed && qrTrigger && (
        <ModalSheet labelledBy="qr-title" trigger={qrTrigger} onDismiss={() => setQrTrigger(null)}>
          <div className="sheet">
            <p id="qr-title" className="eyebrow">Entra con tu teléfono</p>
            <Qr value={qrUrl} label={`Código QR para entrar a la mesa ${bill.code}`} />
            <p className="code">{bill.code}</p>
            <p className="ink-2" style={{ fontSize: 14, lineHeight: 1.45 }}>Escanea el QR o escribe el código. Solo pide tu nombre.</p>
            {shareLink}
            <button className="btn btn-ghost btn-block" data-sheet-focus onClick={() => setQrTrigger(null)}>Listo</button>
          </div>
        </ModalSheet>
      )}
    </main>
  );
}
