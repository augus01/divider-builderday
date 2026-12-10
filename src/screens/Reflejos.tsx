import { useEffect, useRef, useState } from "react";
import { useTable } from "../lib/useTable";
import { useRound } from "../lib/useRound";
import { go } from "../App";
import { Mark } from "../components/Logo";

type Phase = "ready" | "wait" | "go" | "early" | "done";

export default function Reflejos({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  return <Game billId={billId} uid={uid} name={me.name} />;
}

function Game({ billId, uid, name }: { billId: string; uid: string; name: string }) {
  const r = useRound(billId, uid, name);
  const [phase, setPhase] = useState<Phase>(r.mine.ms != null ? "done" : "ready");
  const [ms, setMs] = useState<number | null>(r.mine.ms);
  const startAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function arm() {
    setPhase("wait");
    timer.current = window.setTimeout(() => { startAt.current = performance.now(); setPhase("go"); }, 1500 + Math.random() * 2500);
  }

  function tap() {
    if (phase === "ready" || phase === "early") return arm();
    if (phase === "wait") { window.clearTimeout(timer.current); setPhase("early"); return; }
    if (phase === "go") {
      const t = Math.round(performance.now() - startAt.current);
      setMs(t); r.setMs(t); setPhase("done");
    }
  }

  const players = r.players.filter((p) => p.in || p.uid === uid);
  const finished = players.filter((p) => p.ms != null).length;
  const cls = phase === "go" ? "go" : phase === "done" ? "done" : "wait";
  const title = { ready: "Listos.", wait: "Espera…", go: "Toca.", early: "¡Muy pronto!", done: `${ms} ms` }[phase];
  const sub = {
    ready: "Toca para empezar. Cuando la pantalla se ponga verde, toca lo más rápido que puedas.",
    wait: "No toques todavía.",
    go: "Lo más rápido que puedas.",
    early: "Tocaste antes de tiempo. Toca para intentarlo otra vez.",
    done: `Terminaron ${finished} de ${players.length}.`,
  }[phase];

  return (
    <div className={`game ${cls}`} onPointerDown={phase === "done" ? undefined : tap}
      role={phase === "done" ? undefined : "button"} tabIndex={phase === "done" ? -1 : 0} aria-label={phase === "done" ? undefined : "Tocar la pantalla"}
      onKeyDown={(e) => { if (phase !== "done" && (e.key === " " || e.key === "Enter")) { e.preventDefault(); tap(); } }}>
      <div className="topbar">
        <span className="brand" style={{ color: "inherit" }}><Mark /><span>Divider</span></span>
        <span className="mono" style={{ fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>Juego 1 de 1</span>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 20 }}><span className="seg" /></div>
      <p className="mono" style={{ marginTop: 28, fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>Reflejos</p>

      <div style={{ marginTop: "auto", marginBottom: "auto" }} aria-live="polite">
        <h1 className="big" style={{ fontSize: phase === "go" || phase === "ready" ? 136 : 72 }}>{title}</h1>
        <p style={{ marginTop: 20, fontSize: 22, fontWeight: 500, lineHeight: 1.3, letterSpacing: "-.01em" }}>{sub}</p>
      </div>

      {phase === "done" ? (
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}/ranking`)}>Ver ranking</button>
      ) : (
        <div>
          <p className="mono" style={{ marginBottom: 12, fontSize: 12, fontWeight: 500, letterSpacing: ".04em" }}>Jugando {players.length} de {players.length}</p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {players.map((p) => <span key={p.uid} className={`player${p.uid === uid ? " me" : ""}`}>{p.uid === uid ? "Tú" : p.name}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
