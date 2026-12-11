import { useTable } from "../lib/useTable";
import { useState } from "react";
import { useRound, GAMES, DEFAULT_RULETA, type CastigoKind, type GameKind } from "../lib/useRound";
import { computeSplit, surcharge } from "../lib/split";
import { money } from "../lib/format";
import { go } from "../App";
import { Brand } from "../components/Logo";

const OPTIONS: { kind: CastigoKind; t: string; d: string }[] = [
  { kind: "none", t: "Sin castigo", d: "Solo el ranking, para reírse" },
  { kind: "recargo", t: "Recargo", d: "El último paga extra; los demás ahorran" },
  { kind: "ronda", t: "Invita una ronda", d: "Un trago para cada jugador, cada uno elige el suyo" },
  { kind: "reto", t: "Reto", d: "Una carta del destino, sin plata de por medio" },
  { kind: "ruleta", t: "Ruleta", d: "Gira entre los castigos que fija el anfitrión" },
];

export default function Ronda({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  return <RondaView billId={billId} uid={uid} name={me.name} code={data.bill.code} total={computeSplit(data.items, data.claims, data.members, data.bill.total).tableTotal} memberNames={data.members.map((m) => [m.user_id, m.name] as const)} currency={data.bill.currency} isHost={data.bill.host_id === uid} />;
}

function RondaView({ billId, uid, name, code, total, memberNames, currency, isHost }: {
  billId: string; uid: string; name: string; code: string; total: number; memberNames: (readonly [string, string])[]; currency: string; isHost: boolean;
}) {
  const r = useRound(billId, uid, name);
  const ruleta = r.castigo.ruleta?.length ? r.castigo.ruleta : DEFAULT_RULETA;
  const [nuevo, setNuevo] = useState("");
  const ranked = GAMES[r.game].ranked;
  const inPlayers = r.players.filter((p) => p.in || p.uid === uid);
  const count = Math.max(2, inPlayers.length);
  const { extra, each } = surcharge(total, r.castigo.pct, count);
  const missing = memberNames.filter(([u]) => !r.players.some((p) => p.uid === u && p.in) && u !== uid).map(([, n]) => n);

  return (
    <main className="app">
      <header className="topbar">
        <Brand />
        <span className="pill pill-outline">Mesa {code}</span>
      </header>

      <div style={{ marginTop: 4 }}>
        <p className="eyebrow row" style={{ gap: 8, color: "var(--menta-ink)", marginBottom: 8 }}>
          <span className="dot" style={{ width: 8, height: 8, background: "var(--menta)" }} />Cuenta cuadrada
        </p>
        <h1 className="h-screen">¿Una ronda?</h1>
        <p className="lede" style={{ marginTop: 10, fontSize: 15 }}>Es opcional: un juego de reflejos y, si la mesa quiere, un castigo para el último.</p>
      </div>

      <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
        <legend className="eyebrow" style={{ marginBottom: 12, padding: 0 }}>Juego</legend>
        {(Object.keys(GAMES) as GameKind[]).map((g) => {
          const on = r.game === g;
          return (
            <div key={g} className={`option${on ? " on" : ""}`}>
              <label className="head" style={{ cursor: "pointer" }}>
                <input type="radio" name="juego" className="sr-only" checked={on} onChange={() => r.setCastigo({ game: g })} />
                <span className="radio" aria-hidden="true" />
                <span><span className="t" style={{ display: "block" }}>{GAMES[g].t}</span><span className="d" style={{ display: "block" }}>{GAMES[g].d}</span></span>
              </label>
            </div>
          );
        })}
      </fieldset>

      {ranked ? <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
        <legend className="eyebrow" style={{ marginBottom: 12, padding: 0 }}>Castigo para el último</legend>
        {OPTIONS.map((o) => {
          const on = r.castigo.kind === o.kind;
          return (
            <div key={o.kind} className={`option${on ? " on" : ""}`}>
              <label className="head" style={{ cursor: "pointer" }}>
                <input type="radio" name="castigo" className="sr-only" checked={on}
                  onChange={() => r.setCastigo({ kind: o.kind })} />
                <span className="radio" aria-hidden="true" />
                <span><span className="t" style={{ display: "block" }}>{o.t}</span><span className="d" style={{ display: "block" }}>{o.d}</span></span>
              </label>
              {on && o.kind === "recargo" && (
                <div className="row" style={{ gap: 8 }} role="group" aria-label="Porcentaje del recargo">
                  {[5, 10, 15, 20].map((p) => (
                    <button key={p} type="button" className={`pct num${r.castigo.pct === p ? " on" : ""}`} aria-pressed={r.castigo.pct === p}
                      onClick={() => { r.setCastigo({ kind: "recargo", pct: p }); }}>{p}%</button>
                  ))}
                </div>
              )}
              {on && o.kind === "ruleta" && (
                <div className="stack" style={{ gap: 6 }}>
                  {ruleta.map((c, i) => (
                    <div key={i} className="row" style={{ justifyContent: "space-between", fontSize: 14 }}>
                      <span>{c}</span>
                      {isHost && <button type="button" className="btn btn-ghost btn-sm" aria-label={`Quitar ${c}`}
                        onClick={() => r.setCastigo({ ruleta: ruleta.filter((_, j) => j !== i) })}>Quitar</button>}
                    </div>
                  ))}
                  {isHost ? (
                    <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); const t = nuevo.trim(); if (t) { r.setCastigo({ ruleta: [...ruleta, t].slice(0, 8) }); setNuevo(""); } }}>
                      <input className="field" style={{ flex: 1 }} value={nuevo} maxLength={60} placeholder="Nuevo castigo" onChange={(e) => setNuevo(e.target.value)} />
                      <button className="btn btn-ghost btn-sm" type="submit">Agregar</button>
                    </form>
                  ) : <p className="d">Los castigos los fija el anfitrión.</p>}
                </div>
              )}
            </div>
          );
        })}
      </fieldset> : <p className="lede" style={{ fontSize: 15 }}>Latido es cooperativo: no hay último ni castigo, solo qué tan sincronizada está la mesa.</p>}

      {ranked && r.castigo.kind === "recargo" && (
        <div className="panel topbar" style={{ padding: "16px 18px", alignItems: "center" }}>
          <div>
            <p className="eyebrow" style={{ fontWeight: 500 }}>El último paga</p>
            <p className="num" style={{ marginTop: 4, fontSize: 32, fontWeight: 500, lineHeight: 1.05, letterSpacing: "-.03em", color: "var(--brasa-on-panel)" }}>+{money(extra, currency)}</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <p className="eyebrow" style={{ fontWeight: 500 }}>Cada uno de los otros {count - 1}</p>
            <p className="num" style={{ marginTop: 4, fontSize: 32, fontWeight: 500, lineHeight: 1.05, letterSpacing: "-.03em", color: "var(--menta-on-panel)" }}>-{money(each, currency)}</p>
          </div>
        </div>
      )}

      <p className="eyebrow" style={{ marginTop: "auto" }}>
        Entran {inPlayers.length} de {memberNames.length}
        {missing.length > 0 && ` · Falta ${missing.join(", ")}`} · El total de la mesa no cambia
      </p>
      <div className="row" style={{ gap: 12 }}>
        <button className="btn btn-ghost" style={{ width: 112 }} onClick={() => { r.setIn(false); go(`/b/${billId}`); }}>Paso</button>
        <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => { r.setIn(true); r.setMs(null); go(`/b/${billId}/reflejos`); }}>Entro</button>
      </div>
    </main>
  );
}
