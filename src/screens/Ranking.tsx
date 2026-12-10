import { useTable } from "../lib/useTable";
import { useRound, RETOS } from "../lib/useRound";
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
  const done = players.filter((p) => p.ms != null).sort((a, b) => a.ms! - b.ms!);
  const pending = players.filter((p) => p.ms == null);
  const allDone = pending.length === 0 && done.length >= 2;
  const last = allDone ? done[done.length - 1] : null;
  const label = (u: string, n: string) => (u === uid ? "Tú" : n);
  const others = last ? done.filter((p) => p.uid !== last.uid).map((p) => label(p.uid, p.name)) : [];
  const { extra, each } = surcharge(total, r.castigo.pct, Math.max(2, done.length));
  const reto = RETOS[[...billId].reduce((a, c) => a + c.charCodeAt(0), 0) % RETOS.length];
  const castigoName = { none: "Sin castigo", recargo: `Recargo ${r.castigo.pct}%`, ronda: "Invita una ronda", reto: `Reto · ${reto[0]}` }[r.castigo.kind];

  return (
    <main className="app">
      <header className="topbar">
        <Brand />
        <span className="pill pill-outline">Mesa {code}</span>
      </header>

      <div style={{ marginTop: 4 }}>
        <h1 className="h-screen">Ranking</h1>
        <p className="eyebrow" style={{ marginTop: 8 }}>Reflejos · {players.length} jugadores</p>
      </div>

      <ol className="list" style={{ margin: 0, padding: 0, listStyle: "none" }} aria-live="polite">
        {done.map((p, i) => {
          const isLast = last?.uid === p.uid;
          const first = i === 0;
          return (
            <li key={p.uid} className="list-row" style={{ justifyContent: "flex-start", gap: 14, background: first ? "var(--menta-soft)" : undefined }}>
              <span className="mono" style={{ width: 28, fontSize: 14, fontWeight: 500, color: first ? "var(--menta-ink)" : isLast ? "var(--brasa-ink)" : "var(--muted)" }}>{String(i + 1).padStart(2, "0")}</span>
              <span className="row" style={{ flex: 1, gap: 10 }}>
                <span style={{ fontSize: 17, fontWeight: 600, letterSpacing: "-.01em" }}>{label(p.uid, p.name)}</span>
                {isLast && <span className="pill pill-brasa">Último</span>}
              </span>
              <span className="num" style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-.02em" }}>{p.ms}<span style={{ marginLeft: 4, fontSize: 13, fontWeight: 400, color: "var(--ink-2)" }}>ms</span></span>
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

      {last && r.castigo.kind !== "none" && (
        <section className="panel">
          <p className="eyebrow" style={{ fontWeight: 500 }}>Castigo · {castigoName}</p>
          {r.castigo.kind === "recargo" ? (
            <>
              <p className="num" style={{ marginTop: 10, fontSize: 48, fontWeight: 500, lineHeight: 1, letterSpacing: "-.04em", color: "var(--brasa-on-panel)" }}>+{money(extra, currency)}</p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                {last.uid === uid ? "Los pagas tú" : `Los paga ${last.name}`} por quedar último. {others.join(", ")} {others.length > 1 ? "ahorran" : "ahorra"} {money(each, currency)} cada uno. El total de la mesa no cambia.
              </p>
            </>
          ) : (
            <>
              <p style={{ marginTop: 10, fontFamily: "var(--font-display)", fontSize: 36, fontWeight: 600, lineHeight: 1.05, letterSpacing: "-.035em", color: "var(--brasa-on-panel)" }}>
                {r.castigo.kind === "ronda" ? "Invita una ronda" : reto[0]}
              </p>
              <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.45, color: "#b3b3ba" }}>
                {last.uid === uid ? "Te toca a ti" : `Le toca a ${last.name}`}. {r.castigo.kind === "ronda" ? "Un trago para cada jugador, cada uno elige el suyo. Se paga fuera de la app." : reto[1]}
              </p>
            </>
          )}
        </section>
      )}
      {!allDone && <p className="lede" style={{ fontSize: 15 }}>Esperando a que termine toda la mesa…</p>}

      <div className="stack" style={{ marginTop: "auto", gap: 12 }}>
        {last && r.castigo.kind !== "none" && <p className="eyebrow">El castigo se aplica una sola vez</p>}
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}`)}>Ver la cuenta final</button>
        <button className="btn btn-ghost btn-block" onClick={() => { r.setCastigo({ kind: "none", pct: r.castigo.pct }); r.setMs(null); go(`/b/${billId}/reflejos`); }}>
          Otra ronda, sin castigo
        </button>
      </div>
    </main>
  );
}
