import { useTable } from "../lib/useTable";
import { useEffect, useState } from "react";
import { useRound, RETOS, GAMES, DEFAULT_RULETA, plausible, spinIndex } from "../lib/useRound";
import { computeSplit, surcharge } from "../lib/split";
import { money } from "../lib/format";
import { go } from "../App";
import { Brand } from "../components/Logo";

export default function Ranking({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  const total = computeSplit(data.items, data.claims, data.members, data.bill.total).tableTotal;
  return <View billId={billId} uid={uid} name={me.name} code={data.bill.code} total={total} currency={data.bill.currency} />;
}

function View({ billId, uid, name, code, total, currency }: { billId: string; uid: string; name: string; code: string; total: number; currency: string }) {
  const r = useRound(billId, uid, name);
  const players = r.players.filter((p) => p.in || p.uid === uid);
  const game = r.game;
  const ranked = GAMES[game].ranked;
  const done = players.filter((p) => plausible(game, p.ms)).sort((a, b) => a.ms! - b.ms!);
  const pending = players.filter((p) => !plausible(game, p.ms));
  const allDone = pending.length === 0 && done.length >= 2;
  const kind = ranked ? r.castigo.kind : "none";
  // Empate en el último lugar: el castigo se reparte entre los empatados.
  const tied = allDone && ranked ? done.filter((p) => p.ms === done[done.length - 1].ms) : [];
  const last = tied.length ? { uid: tied.length === 1 ? tied[0].uid : "", name: tied.map((p) => (p.uid === uid ? "tú" : p.name)).join(" y ") } : null;
  const ruleta = r.castigo.ruleta?.length ? r.castigo.ruleta : DEFAULT_RULETA;
  const pick = spinIndex(billId, r.castigo.ts, ruleta.length);
  const [spun, setSpun] = useState(false);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!last || kind !== "ruleta" || spun) return;
    let i = 0; const steps = ruleta.length * 3 + pick;
    const id = window.setInterval(() => { i++; setShown(i % ruleta.length); if (i >= steps) { window.clearInterval(id); setSpun(true); } }, 90);
    return () => window.clearInterval(id);
  }, [!!last, kind, spun, pick, ruleta.length]);
  const avg = done.length ? Math.round(done.reduce((a, p) => a + p.ms!, 0) / done.length) : 0;
  const label = (u: string, n: string) => (u === uid ? "Tú" : n);
  const others = last ? done.filter((p) => !tied.some((t) => t.uid === p.uid)).map((p) => label(p.uid, p.name)) : [];
  const base = surcharge(total, r.castigo.pct, Math.max(2, done.length));
  const extra = base.extra;
  const each = others.length ? Math.round((extra) / others.length) : base.each;
  const reto = RETOS[[...billId].reduce((a, c) => a + c.charCodeAt(0), 0) % RETOS.length];
  const castigoName = { none: "Sin castigo", recargo: `Recargo ${r.castigo.pct}%`, ronda: "Invita una ronda", reto: `Reto · ${reto[0]}`, ruleta: "Ruleta" }[kind];

  return (
    <main className="app">
      <header className="topbar">
        <Brand />
        <span className="pill pill-outline">Mesa {code}</span>
      </header>

      <div style={{ marginTop: 4 }}>
        <h1 className="h-screen">Ranking</h1>
        <p className="eyebrow" style={{ marginTop: 8 }}>{GAMES[game].t} · {players.length} jugadores</p>
      </div>

      <ol className="list" style={{ margin: 0, padding: 0, listStyle: "none" }} aria-live="polite">
        {done.map((p, i) => {
          const isLast = tied.some((t) => t.uid === p.uid);
          const first = i === 0;
          return (
            <li key={p.uid} className="list-row" style={{ justifyContent: "flex-start", gap: 14, background: first ? "var(--menta-soft)" : undefined }}>
              <span className="mono" style={{ width: 28, fontSize: 14, fontWeight: 500, color: first ? "var(--menta-ink)" : isLast ? "var(--brasa-ink)" : "var(--muted)" }}>{String(i + 1).padStart(2, "0")}</span>
              <span className="row" style={{ flex: 1, gap: 10 }}>
                <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-.01em" }}>{label(p.uid, p.name)}</span>
                {isLast && <span className="pill pill-brasa">Último</span>}
              </span>
              <span className="num" style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-.02em" }}>{p.ms}<span style={{ marginLeft: 4, fontSize: 13, fontWeight: 400, color: "var(--ink-2)" }}>{GAMES[game].unit}</span></span>
            </li>
          );
        })}
        {pending.map((p) => (
          <li key={p.uid} className="list-row">
            <span style={{ fontSize: 17, fontWeight: 600, paddingLeft: 42 }}>{label(p.uid, p.name)}</span>
            <span className="row muted" style={{ fontSize: 14 }}><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Jugando</span>
          </li>
        ))}
      </ol>

      {!ranked && allDone && (
        <section className="panel">
          <p className="eyebrow" style={{ fontWeight: 500 }}>Latido de mesa</p>
          <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--menta-on-panel)" }}>{Math.max(0, Math.round(100 - avg / 3))}%</p>
          <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>Sincronía de la mesa · desfase promedio {avg} ms. Es cooperativo: nadie pierde.</p>
        </section>
      )}

      {last && kind === "ruleta" && (
        <section className="panel">
          <p className="eyebrow" style={{ fontWeight: 500 }}>Castigo · Ruleta</p>
          <p style={{ marginTop: 10, fontFamily: "var(--font-display)", fontSize: 36, fontWeight: 600, lineHeight: 1.05, letterSpacing: "-.035em", color: spun ? "var(--brasa-on-panel)" : "#b3b3ba" }} aria-live="polite">
            {ruleta[spun ? pick : shown]}
          </p>
          <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
            {spun ? (last.uid === uid ? "Te toca a ti." : `Le toca a ${last.name}.`) : "Girando…"} Castigos fijados por el anfitrión.
          </p>
        </section>
      )}

      {last && kind !== "none" && kind !== "ruleta" && (
        <section className="panel">
          <p className="eyebrow" style={{ fontWeight: 500 }}>Castigo · {castigoName}</p>
          {kind === "recargo" ? (
            <>
              <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--brasa-on-panel)" }}>+{money(extra, currency)}</p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                {last.uid === uid ? "Los pagas tú" : `Los paga${tied.length > 1 ? "n" : ""} ${last.name}`} por quedar último{tied.length > 1 ? " (empate: se reparte)" : ""}. {others.join(", ")} {others.length > 1 ? "ahorran" : "ahorra"} {money(each, currency)} cada uno. El total de la mesa no cambia.
              </p>
            </>
          ) : (
            <>
              <p style={{ marginTop: 10, fontFamily: "var(--font-display)", fontSize: 36, fontWeight: 600, lineHeight: 1.05, letterSpacing: "-.035em", color: "var(--brasa-on-panel)" }}>
                {kind === "ronda" ? "Invita una ronda" : reto[0]}
              </p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                {last.uid === uid ? "Te toca a ti" : `Le toca a ${last.name}`}. {kind === "ronda" ? "Un trago para cada jugador, cada uno elige el suyo. Se paga fuera de la app." : reto[1]}
              </p>
            </>
          )}
        </section>
      )}
      {!allDone && <p className="lede" style={{ fontSize: 15 }}>Esperando a que termine toda la mesa…</p>}

      <div className="stack" style={{ marginTop: "auto", gap: 12 }}>
        {last && kind !== "none" && <p className="eyebrow">El castigo se aplica una sola vez</p>}
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}`)}>Ver la cuenta final</button>
        <button className="btn btn-ghost btn-block" onClick={() => { r.setCastigo({ kind: "none" }); r.setMs(null); go(`/b/${billId}/reflejos`); }}>
          Otra ronda, sin castigo
        </button>
      </div>
    </main>
  );
}
