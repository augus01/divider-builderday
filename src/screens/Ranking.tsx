import { useTable } from "../lib/useTable";
import { useRound, useFollowHost, GAMES, plausible } from "../lib/useRound";
import { computeSplit, surcharge } from "../lib/split";
import { money } from "../lib/format";
import { go } from "../App";
import { Brand } from "../components/Logo";

export default function Ranking({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  // Lo que suma cada uno: lo guardado al cerrar, o lo reclamado si la mesa sigue abierta.
  const split = computeSplit(data.items, data.claims, data.members, data.bill.total);
  const closed = data.bill.status === "closed";
  const parts = Object.fromEntries(data.members.map((m) => [m.user_id, closed ? m.amount_due ?? 0 : split.owed[m.user_id] ?? 0]));
  return <View billId={billId} uid={uid} isHost={data.bill.host_id === uid} name={me.name} code={data.bill.code} parts={parts} currency={data.bill.currency} />;
}

function View({ billId, uid, isHost, name, code, parts, currency }: { billId: string; uid: string; isHost: boolean; name: string; code: string; parts: Record<string, number>; currency: string }) {
  const r = useRound(billId, uid, name);
  const players = r.players.filter((p) => p.in || p.uid === uid);
  useFollowHost(r, billId, go);
  const game = r.game;
  const ranked = GAMES[game].ranked;
  const done = players.filter((p) => plausible(game, p.ms)).sort((a, b) => a.ms! - b.ms!);
  const pending = players.filter((p) => !plausible(game, p.ms));
  const allDone = pending.length === 0 && done.length >= 2;
  const kind = ranked ? r.castigo.kind : "none";
  // Empate en el último lugar: el castigo se reparte entre los empatados.
  const tied = allDone && ranked ? done.filter((p) => p.ms === done[done.length - 1].ms) : [];
  const last = tied.length ? { uid: tied.length === 1 ? tied[0].uid : "", name: tied.map((p) => (p.uid === uid ? "tú" : p.name)).join(" y ") } : null;
  const avg = done.length ? Math.round(done.reduce((a, p) => a + p.ms!, 0) / done.length) : 0;
  const label = (u: string, n: string) => (u === uid ? "Tú" : n);
  const others = last ? done.filter((p) => !tied.some((t) => t.uid === p.uid)).map((p) => label(p.uid, p.name)) : [];
  // Recargo sobre lo que suma cada perdedor (si hay empate, cada uno sobre lo suyo).
  const extra = tied.reduce((a, p) => a + surcharge(parts[p.uid] ?? 0, r.castigo.pct, 1).extra, 0);
  const each = others.length ? Math.floor(extra / others.length) : 0;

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


      {last && kind === "recargo" && (
        <section className="panel">
          <p className="eyebrow" style={{ fontWeight: 500 }}>Castigo · Recargo {r.castigo.pct}% sobre su parte</p>
          <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--brasa-on-panel)" }}>+{money(extra, currency)}</p>
          <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
            {last.uid === uid ? "Los pagas tú" : `Los paga${tied.length > 1 ? "n" : ""} ${last.name}`} por quedar último{tied.length > 1 ? " (empate: cada uno sobre lo suyo)" : ""}. {others.join(", ")} {others.length > 1 ? "ahorran" : "ahorra"} {money(each, currency)} cada uno. El total de la mesa no cambia.
          </p>
        </section>
      )}
      {!allDone && <p className="lede" style={{ fontSize: 15 }}>Esperando a que termine toda la mesa…</p>}

      <div className="stack" style={{ marginTop: "auto", gap: 12 }}>
        {last && kind !== "none" && <p className="eyebrow">El castigo se aplica una sola vez</p>}
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}`)}>Ver la cuenta final</button>
        {isHost && (
          <button className="btn btn-ghost btn-block" onClick={() => { r.start({ kind: "none" }); go(`/b/${billId}/reflejos`); }}>
            Otra ronda, sin castigo
          </button>
        )}
      </div>
    </main>
  );
}
