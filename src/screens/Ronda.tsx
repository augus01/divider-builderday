import { useEffect, useState } from "react";
import { useTable } from "../lib/useTable";
import { useRound, useFollowHost, markRoundSeen, GAMES, type CastigoKind, type GameKind } from "../lib/useRound";
import { wasMemberAtRound } from "../lib/games";
import { go } from "../App";
import { Brand } from "../components/Logo";

const OPTIONS: { kind: CastigoKind; t: string; d: string }[] = [
  { kind: "none", t: "Sin castigo", d: "Solo el ranking, para reírse" },
  { kind: "recargo", t: "Recargo", d: "El último paga un % extra sobre lo suyo; los demás se reparten ese descuento" },
];

export default function Ronda({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  return <RondaView billId={billId} uid={uid} name={me.name} joinedAt={me.joined_at} code={data.bill.code} memberNames={data.members.map((m) => [m.user_id, m.name] as const)} isHost={data.bill.host_id === uid} />;
}

function RondaView({ billId, uid, name, joinedAt, code, memberNames, isHost }: {
  billId: string; uid: string; name: string; joinedAt?: string; code: string; memberNames: (readonly [string, string])[]; isHost: boolean;
}) {
  const r = useRound(billId, uid, name);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    r.setIn(true);
  }, [r.setIn]);

  const ranked = GAMES[r.game].ranked;
  useFollowHost(r, billId, go, { joinedAt });

  const inPlayers = r.players.filter((p) => p.in || p.uid === uid);
  const missing = memberNames.filter(([u]) => !r.players.some((p) => p.uid === u && p.in) && u !== uid).map(([, n]) => n);
  const hasPendingLatest = Boolean(r.latestRound && wasMemberAtRound(joinedAt, r.latestRound) && !r.myScore(r.latestRound.id));

  async function handleStart() {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    const { round, error } = await r.start();
    setStarting(false);
    if (error || !round) {
      setStartError(error ?? "No se pudo iniciar el juego.");
      return;
    }
    go(`/b/${billId}/reflejos`);
  }

  return (
    <main className="app">
      <header className="topbar">
        <Brand />
        <div className="row" style={{ gap: 8 }}>
          {r.rounds.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => go(`/b/${billId}/ranking`)}>
              Ranking ({r.rounds.length})
            </button>
          )}
          <span className="pill pill-outline">Mesa {code}</span>
        </div>
      </header>

      <div style={{ marginTop: 4 }}>
        <p className="eyebrow row" style={{ gap: 8, color: "var(--menta-ink)", marginBottom: 8 }}>
          <span className="dot" style={{ width: 8, height: 8, background: "var(--menta)" }} />Minijuegos de la mesa
        </p>
        <h1 className="h-screen">¿Una ronda?</h1>
        <p className="lede" style={{ marginTop: 10, fontSize: 15 }}>Es opcional: un minijuego con ranking en vivo y, si la mesa quiere, un recargo para el último.</p>
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
        <legend className="eyebrow" style={{ marginBottom: 12, padding: 0 }}>Juego{!isHost && " · lo elige el anfitrión"}</legend>
        {(Object.keys(GAMES) as GameKind[]).map((g) => {
          const on = r.game === g;
          return (
            <div key={g} className={`option${on ? " on" : ""}`}>
              <label className="head" style={{ cursor: isHost ? "pointer" : "default" }}>
                <input type="radio" name="juego" className="sr-only" checked={on} disabled={!isHost} onChange={() => r.setCastigo({ game: g })} />
                <span className="radio" aria-hidden="true" />
                <span><span className="t" style={{ display: "block" }}>{GAMES[g].t}</span><span className="d" style={{ display: "block" }}>{GAMES[g].d}</span></span>
              </label>
            </div>
          );
        })}
      </fieldset>

      {ranked ? (
        <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
          <legend className="eyebrow" style={{ marginBottom: 12, padding: 0 }}>Castigo para el último</legend>
          {OPTIONS.map((o) => {
            const on = r.castigo.kind === o.kind;
            return (
              <div key={o.kind} className={`option${on ? " on" : ""}`}>
                <label className="head" style={{ cursor: isHost ? "pointer" : "default" }}>
                  <input type="radio" name="castigo" className="sr-only" checked={on} disabled={!isHost}
                    onChange={() => r.setCastigo({ kind: o.kind })} />
                  <span className="radio" aria-hidden="true" />
                  <span><span className="t" style={{ display: "block" }}>{o.t}</span><span className="d" style={{ display: "block" }}>{o.d}</span></span>
                </label>
                {on && o.kind === "recargo" && (
                  <div className="row" style={{ gap: 8 }} role="group" aria-label="Porcentaje del recargo">
                    {[5, 10, 15, 20].map((p) => (
                      <button key={p} type="button" disabled={!isHost} className={`pct num${r.castigo.pct === p ? " on" : ""}`} aria-pressed={r.castigo.pct === p}
                        onClick={() => { r.setCastigo({ kind: "recargo", pct: p }); }}>{p}%</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
      ) : (
        <p className="lede" style={{ fontSize: 15 }}>Latido es cooperativo: no hay último ni castigo, solo qué tan sincronizada está la mesa.</p>
      )}

      {ranked && r.castigo.kind === "recargo" && (
        <p className="lede" style={{ fontSize: 15 }}>
          El último paga <b>{r.castigo.pct}% extra sobre lo que suma su parte</b>. Ese monto se reparte parejo como descuento entre los demás: el total de la mesa no cambia.
        </p>
      )}

      {(startError || r.error) && <div className="error" role="alert">{startError ?? r.error}</div>}

      <p className="eyebrow" style={{ marginTop: "auto" }}>
        En lobby {inPlayers.length} de {memberNames.length}
        {missing.length > 0 && ` · Falta ${missing.join(", ")}`} · El total de la mesa no cambia
      </p>
      <div className="row" style={{ gap: 12 }}>
        <button className="btn btn-ghost" style={{ width: 112 }} onClick={() => { r.setIn(false); go(`/b/${billId}`); }}>Paso</button>
        {isHost ? (
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={starting} onClick={() => { void handleStart(); }}>
            {starting ? <><span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> Iniciando…</> : "Iniciar juego"}
          </button>
        ) : hasPendingLatest && r.latestRound ? (
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { markRoundSeen(billId, r.latestRound!.id); go(`/b/${billId}/reflejos`); }}>
            Entrar a {GAMES[r.latestRound.game].t}
          </button>
        ) : (
          <button className="btn btn-primary" style={{ flex: 1 }} disabled>
            <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> Esperando al anfitrión
          </button>
        )}
      </div>
    </main>
  );
}
