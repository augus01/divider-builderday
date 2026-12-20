import { useState } from "react";
import { useTable } from "../lib/useTable";
import { useRound, useFollowHost, markRoundSeen, GAMES, type GameKind } from "../lib/useRound";
import { computeLeaderboard, computeRoundSurcharge, computeTableLeaderboard, latestCompletedRound, wasMemberAtRound, type GameRound, type RoundSurcharge } from "../lib/games";
import { computeSplit, type Member } from "../lib/split";
import { money } from "../lib/format";
import { go } from "../App";
import { Brand } from "../components/Logo";

type Tab = "round" | "table";

export default function Ranking({ billId, uid, resultsOnly = false }: { billId: string; uid: string; resultsOnly?: boolean }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  const split = computeSplit(data.items, data.claims, data.members, data.bill.total);
  return (
    <View
      billId={billId}
      uid={uid}
      isHost={data.bill.host_id === uid}
      resultsOnly={resultsOnly}
      name={me.name}
      joinedAt={me.joined_at}
      code={data.bill.code}
      members={data.members}
      parts={split.owed}
      closedAt={data.bill.closed_at}
      currency={data.bill.currency}
    />
  );
}

function View({ billId, uid, isHost, resultsOnly, name, joinedAt, code, members, parts, closedAt, currency }: {
  billId: string; uid: string; isHost: boolean; resultsOnly: boolean; name: string; joinedAt?: string; code: string;
  members: Member[]; parts: Record<string, number>; closedAt?: string | null; currency: string;
}) {
  const r = useRound(billId, uid, name);
  const [tab, setTab] = useState<Tab>("round");
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);

  useFollowHost(r, billId, go, { enabled: !resultsOnly, joinedAt });

  const canLaunch = isHost && !resultsOnly;
  const label = (u: string, n: string) => (u === uid ? "Tú" : n);
  const discountSummary = ({ others, each }: RoundSurcharge) => {
    const discounts = others.every((o) => o.discount === each)
      ? `${others.map((o) => label(o.uid, o.name)).join(", ")} ${others.length > 1 ? "ahorran" : "ahorra"} ${money(each, currency)} cada uno.`
      : `Descuentos: ${others.map((o) => `${label(o.uid, o.name)} ${money(o.discount, currency)}`).join(", ")}.`;
    return `${discounts} El total de la mesa no cambia.`;
  };

  if (r.loading) {
    return (
      <main className="app">
        <header className="topbar"><Brand /><span className="pill pill-outline">Mesa {code}</span></header>
        <div className="row muted"><span className="spinner" /> Cargando ranking…</div>
      </main>
    );
  }

  if (!r.rounds.length) {
    return (
      <main className="app">
        <header className="topbar"><Brand /><span className="pill pill-outline">Mesa {code}</span></header>
        <div style={{ marginTop: 4 }}>
          <h1 className="h-screen">Ranking</h1>
          <p className="lede" style={{ marginTop: 10 }}>Todavía no han jugado ninguna ronda en esta mesa.</p>
        </div>
        <div className="stack" style={{ marginTop: "auto", gap: 12 }}>
          {canLaunch && <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}/ronda`)}>Ir a minijuegos</button>}
          <button className="btn btn-ghost btn-block" onClick={() => go(`/b/${billId}`)}>Volver a la cuenta</button>
        </div>
      </main>
    );
  }

  const activeRound = r.rounds.find((x) => x.id === selectedRoundId) ?? r.rounds[0];
  const roundNumber = r.rounds.length - r.rounds.findIndex((x) => x.id === activeRound.id);
  const isLatest = activeRound.id === r.rounds[0].id;
  const game = activeRound.game;
  const ranked = GAMES[game].ranked;
  const board = computeLeaderboard(activeRound, r.scores, members);
  const playerCount = board.done.length + board.pending.length;
  const atClose = ({ created_at }: { created_at: string }) => !closedAt || Date.parse(created_at) <= Date.parse(closedAt);
  const billRounds = r.rounds.filter(atClose);
  const billScores = r.scores.filter(atClose);
  const settlementRoundId = latestCompletedRound(billRounds, billScores, members)?.round.id;
  const payoutFor = (round: GameRound) => atClose(round)
    ? computeRoundSurcharge(computeLeaderboard(round, billScores, members), round, parts)
    : null;
  const surchargeInfo = payoutFor(activeRound);
  const myRoundScore = r.myScore(activeRound.id);
  const standings = computeTableLeaderboard(r.rounds, r.scores, members);

  let guestPayout = resultsOnly && tab === "round" && surchargeInfo
    ? { round: activeRound, number: roundNumber, info: surchargeInfo }
    : null;
  if (resultsOnly && !guestPayout) {
    for (const [index, round] of r.rounds.entries()) {
      if (round.castigo_kind !== "recargo") continue;
      const info = payoutFor(round);
      if (!info) continue;
      guestPayout = { round, number: r.rounds.length - index, info };
      break;
    }
  }

  async function playAgain() {
    if (restarting) return;
    setRestarting(true);
    setRestartError(null);
    const { round, error } = await r.start({ game, kind: "none" });
    setRestarting(false);
    if (error || !round) {
      setRestartError(error ?? "No se pudo iniciar otra ronda.");
      return;
    }
    setSelectedRoundId(null);
    go(`/b/${billId}/reflejos`);
  }

  return (
    <main className="app">
      <header className="topbar">
        <Brand />
        <span className="pill pill-outline">Mesa {code}</span>
      </header>

      <div style={{ marginTop: 4 }}>
        <h1 className="h-screen">Ranking</h1>
        <p className="eyebrow" style={{ marginTop: 8 }}>
          {tab === "round"
            ? `Ronda ${roundNumber} · ${GAMES[game].t} · ${playerCount} ${playerCount === 1 ? "jugador" : "jugadores"}`
            : `Tabla general · ${r.rounds.length} ${r.rounds.length === 1 ? "ronda" : "rondas"}`}
        </p>
      </div>

      <div className="tabs" role="tablist" aria-label="Vista del ranking">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "round"}
          className={`tab${tab === "round" ? " on" : ""}`}
          onClick={() => setTab("round")}
        >
          Ronda {roundNumber}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "table"}
          className={`tab${tab === "table" ? " on" : ""}`}
          onClick={() => setTab("table")}
        >
          Tabla general ({r.rounds.length})
        </button>
      </div>

      {guestPayout && (
        <section className="panel" aria-label="Resultado del recargo">
          <p className="eyebrow" style={{ fontWeight: 500 }}>
            Castigo · Recargo {guestPayout.round.castigo_pct}% · Ronda {guestPayout.number} · {GAMES[guestPayout.round.game].t}
          </p>
          <p style={{ marginTop: 10, fontWeight: 600 }}>Quién paga el recargo</p>
          <dl style={{ margin: "6px 0 0" }}>
            {guestPayout.info.losers.map((payer) => (
              <div className="topbar" key={payer.uid}>
                <dt>{payer.name}{payer.uid === uid && " (tú)"}</dt>
                <dd className="num" style={{ margin: 0, fontSize: 24, color: "var(--brasa-on-panel)" }}>+{money(payer.extra, currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="muted" style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45 }}>
            {discountSummary(guestPayout.info)}
            {guestPayout.round.id !== settlementRoundId && " Este recargo no se incluye en el cierre."}
          </p>
        </section>
      )}

      {tab === "round" ? (
        <>
          {!resultsOnly && !myRoundScore && isLatest && wasMemberAtRound(joinedAt, activeRound) && (
            <button
              className="btn btn-primary btn-block"
              onClick={() => { markRoundSeen(billId, activeRound.id); go(`/b/${billId}/reflejos`); }}
            >
              Jugar {GAMES[game].t}
            </button>
          )}

          <ol className="list" style={{ margin: 0, padding: 0, listStyle: "none" }} aria-live="polite">
            {board.done.map((p) => {
              const isLast = board.tiedLast.some((t) => t.uid === p.uid);
              const first = p.rank === 1;
              return (
                <li
                  key={p.uid}
                  className="list-row"
                  style={{ justifyContent: "flex-start", gap: 14, background: first ? "var(--menta-soft)" : undefined }}
                >
                  <span
                    className="mono"
                    style={{ width: 28, fontSize: 14, fontWeight: 500, color: first ? "var(--menta-ink)" : isLast ? "var(--brasa-ink)" : "var(--muted)" }}
                  >
                    {String(p.rank).padStart(2, "0")}
                  </span>
                  <span className="row" style={{ flex: 1, gap: 8, minWidth: 0 }}>
                    <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-.01em" }}>{label(p.uid, p.name)}</span>
                    {isLast && <span className="pill pill-brasa">Último</span>}
                  </span>
                  <span className="num" style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-.02em" }}>
                    {p.ms}
                    <span style={{ marginLeft: 4, fontSize: 13, fontWeight: 400, color: "var(--ink-2)" }}>{GAMES[game].unit}</span>
                  </span>
                </li>
              );
            })}
            {board.pending.map((p) => (
              <li key={p.uid} className="list-row">
                <span style={{ fontSize: 17, fontWeight: 600, paddingLeft: 42 }}>{label(p.uid, p.name)}</span>
                <span className="row muted" style={{ fontSize: 14 }}>
                  <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Jugando
                </span>
              </li>
            ))}
          </ol>

          {!ranked && board.done.length > 0 && (
            <section className="panel">
              <p className="eyebrow" style={{ fontWeight: 500 }}>Latido de mesa{!board.allDone && " · parcial"}</p>
              <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--menta-on-panel)" }}>
                {board.syncPct}%
              </p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                Sincronía de la mesa · desfase promedio {board.avgMs} ms. Es cooperativo: nadie pierde.
              </p>
            </section>
          )}

          {!resultsOnly && surchargeInfo && (
            <section className="panel">
              <p className="eyebrow" style={{ fontWeight: 500 }}>Castigo · Recargo {activeRound.castigo_pct}% sobre su parte</p>
              <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--brasa-on-panel)" }}>
                +{money(surchargeInfo.extra, currency)}
              </p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                {surchargeInfo.losers.length === 1 && surchargeInfo.losers[0].uid === uid
                  ? "Los pagas tú"
                  : `Los paga${surchargeInfo.losers.length > 1 ? "n" : ""} ${surchargeInfo.losers.map((l) => (l.uid === uid ? "tú" : l.name)).join(" y ")}`}{" "}
                por quedar último{surchargeInfo.losers.length > 1 ? " (empate: cada uno sobre lo suyo)" : ""}.{" "}
                {discountSummary(surchargeInfo)}
                {activeRound.id !== settlementRoundId && " Este recargo no se incluye en el cierre."}
              </p>
            </section>
          )}

          {board.pending.length > 0 && (
            <p className="lede" style={{ fontSize: 15 }}>
              Esperando a que termine toda la mesa… ({board.done.length} de {playerCount})
            </p>
          )}
          {board.allDone && playerCount === 1 && (
            <p className="lede" style={{ fontSize: 15 }}>
              Jugaste solo. Invita a la mesa con el QR para competir en el ranking.
            </p>
          )}
        </>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          <ol className="list" style={{ margin: 0, padding: 0, listStyle: "none" }} aria-label="Tabla general de la mesa">
            {standings.map((s, idx) => {
              const first = idx === 0 && s.roundsPlayed > 0;
              const bests = (["reflejos", "pulso", "latido"] as GameKind[])
                .filter((g) => s.bestByGame[g] != null)
                .map((g) => `${GAMES[g].t}: ${s.bestByGame[g]} ms`);
              return (
                <li
                  key={s.uid}
                  className="list-row"
                  style={{ justifyContent: "flex-start", gap: 14, background: first ? "var(--menta-soft)" : undefined }}
                >
                  <span className="mono" style={{ width: 28, fontSize: 14, fontWeight: 500, color: first ? "var(--menta-ink)" : "var(--muted)" }}>
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p className="name">{label(s.uid, s.name)}</p>
                    <p className="sub num">
                      {s.roundsPlayed > 0
                        ? bests.join(" · ")
                        : "Sin puntajes aún"}
                    </p>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <p className="num" style={{ fontSize: 18, fontWeight: 600 }}>
                      {s.wins} {s.wins === 1 ? "victoria" : "victorias"}
                    </p>
                    <p className="sub num">{s.roundsPlayed} {s.roundsPlayed === 1 ? "ronda" : "rondas"}</p>
                  </div>
                </li>
              );
            })}
          </ol>

          <div>
            <p className="eyebrow" style={{ marginBottom: 10 }}>Historial de rondas</p>
            <div className="list">
              {r.rounds.map((rd, idx) => {
                const num = r.rounds.length - idx;
                const rb = computeLeaderboard(rd, r.scores, members);
                const top = rb.winners[0];
                const playerCount = rb.done.length + rb.pending.length;
                return (
                  <button
                    key={rd.id}
                    type="button"
                    className="list-row row-btn"
                    style={{ width: "100%" }}
                    onClick={() => { setSelectedRoundId(rd.id); setTab("round"); }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <p className="name">Ronda {num} · {GAMES[rd.game].t}</p>
                      <p className="sub num">
                        {top
                          ? `${GAMES[rd.game].ranked ? "1.º" : "Mejor"} ${label(top.uid, top.name)} (${top.ms} ms) · ${rb.done.length}/${playerCount}`
                          : `En curso · 0/${playerCount}`}
                      </p>
                    </div>
                    <span className="pill pill-gray">Ver</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {(restartError || r.error) && <div className="error" role="alert">{restartError ?? r.error}</div>}

      <div className="stack" style={{ marginTop: "auto", gap: 12 }}>
        {(resultsOnly ? guestPayout : surchargeInfo) && <p className="eyebrow">El castigo se aplica una sola vez</p>}
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}`)}>Ver la cuenta final</button>
        {canLaunch && (
          <div className="row" style={{ gap: 10 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => go(`/b/${billId}/ronda`)}>
              Elegir juego
            </button>
            <button
              className="btn btn-ghost"
              style={{ flex: 1 }}
              disabled={restarting}
              onClick={() => { void playAgain(); }}
            >
              {restarting ? "Iniciando…" : "Otra ronda"}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
