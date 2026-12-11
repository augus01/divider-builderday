import { useEffect, useRef, useState } from "react";
import { useTable } from "../lib/useTable";
import { useRound, GAMES, plausible, type GameKind } from "../lib/useRound";
import { go } from "../App";
import { Mark } from "../components/Logo";

type Phase = "ready" | "wait" | "go" | "early" | "done";
const PULSO_MS = 5000;
const BEAT_MS = 600;
const BEATS = 8;

export default function Reflejos({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  return <Game billId={billId} uid={uid} name={me.name} />;
}

function Game({ billId, uid, name }: { billId: string; uid: string; name: string }) {
  const r = useRound(billId, uid, name);
  const game: GameKind = r.game;
  const [phase, setPhase] = useState<Phase>(r.mine.ms != null ? "done" : "ready");
  const [ms, setMs] = useState<number | null>(r.mine.ms);
  const [elapsed, setElapsed] = useState(0);
  const [beat, setBeat] = useState(0);
  const startAt = useRef(0);
  const taps = useRef<number[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const raf = useRef<number | undefined>(undefined);

  useEffect(() => () => { window.clearTimeout(timer.current); window.clearInterval(timer.current); cancelAnimationFrame(raf.current!); }, []);

  function finish(t: number) {
    window.clearInterval(timer.current); cancelAnimationFrame(raf.current!);
    const v = Math.round(t);
    if (!plausible(game, v)) { setPhase("early"); return; }
    setMs(v); r.setMs(v); setPhase("done");
  }

  function arm() {
    setPhase("wait");
    if (game === "reflejos") {
      timer.current = window.setTimeout(() => { startAt.current = performance.now(); setPhase("go"); }, 1500 + Math.random() * 2500);
    } else if (game === "pulso") {
      // Cuenta regresiva corta y arranca el reloj; se oculta al pasar 1,5 s.
      timer.current = window.setTimeout(() => {
        startAt.current = performance.now(); setPhase("go");
        const tick = () => { setElapsed(performance.now() - startAt.current); raf.current = requestAnimationFrame(tick); };
        tick();
      }, 1200);
    } else {
      taps.current = [];
      startAt.current = performance.now() + 1200;
      setBeat(0);
      timer.current = window.setTimeout(() => {
        setPhase("go");
        let n = 0;
        timer.current = window.setInterval(() => {
          n++; setBeat(n);
          if (n >= BEATS + 2) {
            const offs = taps.current.map((t) => { const rel = t - startAt.current; const k = Math.round(rel / BEAT_MS); return Math.abs(rel - k * BEAT_MS); });
            finish(offs.length >= 4 ? offs.reduce((a, b) => a + b, 0) / offs.length : 9999);
          }
        }, BEAT_MS) as unknown as number;
      }, 1200);
    }
  }

  function tap() {
    if (phase === "ready" || phase === "early") return arm();
    if (game === "reflejos") {
      if (phase === "wait") { window.clearTimeout(timer.current); setPhase("early"); return; }
      if (phase === "go") finish(performance.now() - startAt.current);
    } else if (game === "pulso") {
      if (phase === "go") finish(Math.abs(performance.now() - startAt.current - PULSO_MS));
    } else if (phase === "go" && taps.current.length < BEATS) {
      taps.current.push(performance.now());
    }
  }

  const players = r.players.filter((p) => p.in || p.uid === uid);
  const finished = players.filter((p) => p.ms != null).length;
  const cls = phase === "go" ? "go" : phase === "done" ? "done" : "wait";
  const unit = GAMES[game].unit;
  const pulsoClock = elapsed < 1500 ? (elapsed / 1000).toFixed(2) : "?.??";
  const title = {
    reflejos: { ready: "Listos.", wait: "Espera…", go: "Toca.", early: "¡Muy pronto!", done: `${ms} ms` },
    pulso: { ready: "Listos.", wait: "3, 2, 1…", go: pulsoClock, early: "Fuera de rango", done: `${ms} ms` },
    latido: { ready: "Listos.", wait: "Escucha…", go: beat % 2 ? "Pum." : "Pum!", early: "Sin ritmo", done: `${ms} ms` },
  }[game][phase];
  const sub = {
    reflejos: {
      ready: "Toca para empezar. Cuando la pantalla se ponga verde, toca lo más rápido que puedas.",
      wait: "No toques todavía.", go: "Lo más rápido que puedas.",
      early: "Tocaste antes de tiempo. Toca para intentarlo otra vez.",
    },
    pulso: {
      ready: "Toca para arrancar el reloj. Se esconde al segundo y medio: toca de nuevo justo a los 5,00 s.",
      wait: "Prepárate.", go: "Toca en el segundo 5 exacto.",
      early: "Más de 5 s de error. Toca para intentarlo otra vez.",
    },
    latido: {
      ready: `Toca para empezar. Sigue el pulso de la pantalla con ${BEATS} toques.`,
      wait: "Ya viene el ritmo.", go: `Toque ${Math.min(taps.current.length + 1, BEATS)} de ${BEATS}.`,
      early: "Toca al menos 4 veces al ritmo. Toca para intentarlo otra vez.",
    },
  }[game][phase as "ready"] ?? `${unit} · Terminaron ${finished} de ${players.length}.`;
  const pulse = game === "latido" && phase === "go" ? { transform: `scale(${beat % 2 ? 1 : 1.08})`, transition: "transform 80ms" } : undefined;

  return (
    <div className={`game ${cls}`} onPointerDown={phase === "done" ? undefined : tap}
      role={phase === "done" ? undefined : "button"} tabIndex={phase === "done" ? -1 : 0} aria-label={phase === "done" ? undefined : "Tocar la pantalla"}
      onKeyDown={(e) => { if (phase !== "done" && (e.key === " " || e.key === "Enter")) { e.preventDefault(); tap(); } }}>
      <div className="topbar">
        <span className="brand" style={{ color: "inherit" }}><Mark /><span>Divider</span></span>
        <span className="mono" style={{ fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>{GAMES[game].ranked ? "Cuenta para el ranking" : "Cooperativo"}</span>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 20 }}><span className="seg" /></div>
      <p className="mono" style={{ marginTop: 28, fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>{GAMES[game].t}</p>

      <div style={{ marginTop: "auto", marginBottom: "auto" }} aria-live="polite">
        <h1 className="big num" style={{ fontSize: phase === "go" || phase === "ready" ? 120 : 72, ...pulse }}>{title}</h1>
        <p style={{ marginTop: 20, fontSize: 22, fontWeight: 500, lineHeight: 1.3, letterSpacing: "-.01em" }}>{phase === "done" ? `${unit} · Terminaron ${finished} de ${players.length}.` : sub}</p>
      </div>

      {phase === "done" ? (
        <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}/ranking`)}>{GAMES[game].ranked ? "Ver ranking" : "Ver la mesa"}</button>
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
