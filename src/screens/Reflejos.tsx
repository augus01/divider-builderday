import { useEffect, useRef, useState } from "react";
import { useTable } from "../lib/useTable";
import { useRound, markRoundSeen, GAMES, plausible, type GameKind } from "../lib/useRound";
import { computeLeaderboard } from "../lib/games";
import type { Member } from "../lib/split";
import { go } from "../App";
import { Brand, Mark } from "../components/Logo";

type Phase = "ready" | "wait" | "go" | "early" | "done";
const PULSO_MS = 5000;
const BEAT_MS = 600;
const BEATS = 8;

export default function Reflejos({ billId, uid }: { billId: string; uid: string }) {
  const { data } = useTable(billId);
  const me = data?.members.find((m) => m.user_id === uid);
  if (!data || !me) return <main className="app"><header className="topbar"><Brand /></header><div className="row muted"><span className="spinner" /> Cargando…</div></main>;
  return <Game billId={billId} uid={uid} name={me.name} members={data.members} isHost={data.bill.host_id === uid} />;
}

function Game({ billId, uid, name, members, isHost }: {
  billId: string; uid: string; name: string; members: Member[]; isHost: boolean;
}) {
  const r = useRound(billId, uid, name);
  const round = r.latestRound;
  const existing = round ? r.myScore(round.id) : null;

  const [phase, setPhase] = useState<Phase>(existing ? "done" : "ready");
  const [ms, setMs] = useState<number | null>(existing ? existing.score_ms : null);
  const [stoppedSec, setStoppedSec] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [beat, setBeat] = useState(0);
  const [tapCount, setTapCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const startAt = useRef(0);
  const taps = useRef<number[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const raf = useRef<number | undefined>(undefined);
  const activeRoundId = useRef<string | null>(null);

  const clearTimers = () => {
    window.clearTimeout(timer.current);
    window.clearInterval(timer.current);
    if (raf.current != null) cancelAnimationFrame(raf.current);
  };

  useEffect(() => clearTimers, []);

  // Sincroniza estado local si cambia la ronda activa o si llega el puntaje ya guardado.
  useEffect(() => {
    if (!round) return;
    markRoundSeen(billId, round.id);
    if (activeRoundId.current !== round.id) {
      activeRoundId.current = round.id;
      clearTimers();
      taps.current = [];
      setElapsed(0);
      setBeat(0);
      setTapCount(0);
      setStoppedSec(null);
      setSaveError(null);
      setSaving(false);
      if (existing) {
        setMs(existing.score_ms);
        setPhase("done");
      } else {
        setMs(null);
        setPhase("ready");
      }
    } else if (existing && phase !== "done") {
      clearTimers();
      setMs(existing.score_ms);
      setPhase("done");
    }
  }, [billId, round, existing, phase]);

  if (r.loading) {
    return (
      <main className="app">
        <header className="topbar"><Brand /></header>
        <div className="row muted"><span className="spinner" /> Cargando juego…</div>
      </main>
    );
  }

  if (!round) {
    return (
      <main className="app">
        <header className="topbar"><Brand /></header>
        <div style={{ marginTop: 12 }}>
          <h1 className="h-screen">Sin ronda activa</h1>
          <p className="lede" style={{ marginTop: 10 }}>
            {isHost ? "Elige un minijuego y presiona Iniciar juego para que entre toda la mesa." : "Espera a que el anfitrión inicie una ronda."}
          </p>
        </div>
        <div className="stack" style={{ marginTop: "auto" }}>
          <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}/ronda`)}>Ir a minijuegos</button>
          <button className="btn btn-ghost btn-block" onClick={() => go(`/b/${billId}`)}>Volver a la cuenta</button>
        </div>
      </main>
    );
  }

  const game: GameKind = round.game;
  const roundId = round.id;

  async function persistScore(v: number) {
    setSaving(true);
    setSaveError(null);
    const { score, error } = await r.submitScore(roundId, v);
    setSaving(false);
    if (error || !score) {
      setSaveError(error ?? "No se pudo guardar tu puntaje.");
      return;
    }
    setMs(score.score_ms);
  }

  function finish(t: number, extraStoppedMs?: number) {
    clearTimers();
    const v = Math.round(t);
    if (!plausible(game, v)) { setPhase("early"); return; }
    if (extraStoppedMs != null) setStoppedSec((extraStoppedMs / 1000).toFixed(2).replace(".", ","));
    setMs(v);
    setPhase("done");
    void persistScore(v);
  }

  function scoreLatido() {
    const offs = taps.current.map((t) => {
      const rel = t - startAt.current;
      const k = Math.round(rel / BEAT_MS);
      return Math.abs(rel - k * BEAT_MS);
    });
    finish(offs.length >= 4 ? offs.reduce((a, b) => a + b, 0) / offs.length : 9999);
  }

  function arm() {
    clearTimers();
    setPhase("wait");
    setStoppedSec(null);
    setSaveError(null);
    if (game === "reflejos") {
      timer.current = window.setTimeout(() => {
        startAt.current = performance.now();
        setPhase("go");
      }, 1500 + Math.random() * 2500);
    } else if (game === "pulso") {
      setElapsed(0);
      timer.current = window.setTimeout(() => {
        startAt.current = performance.now();
        setPhase("go");
        const tick = () => {
          setElapsed(performance.now() - startAt.current);
          raf.current = requestAnimationFrame(tick);
        };
        tick();
      }, 1200);
    } else {
      taps.current = [];
      setTapCount(0);
      setBeat(0);
      timer.current = window.setTimeout(() => {
        startAt.current = performance.now();
        setPhase("go");
        let n = 0;
        timer.current = window.setInterval(() => {
          n++;
          setBeat(n);
          if (n >= BEATS + 2) scoreLatido();
        }, BEAT_MS) as unknown as number;
      }, 1200);
    }
  }

  function tap() {
    if (phase === "ready" || phase === "early") return arm();
    if (game === "reflejos") {
      if (phase === "wait") { clearTimers(); setPhase("early"); return; }
      if (phase === "go") finish(performance.now() - startAt.current);
    } else if (game === "pulso") {
      if (phase === "go") {
        const stopped = performance.now() - startAt.current;
        finish(Math.abs(stopped - PULSO_MS), stopped);
      }
    } else if (phase === "go" && taps.current.length < BEATS) {
      taps.current.push(performance.now());
      const nextCount = taps.current.length;
      setTapCount(nextCount);
      if (nextCount >= BEATS) scoreLatido();
    }
  }

  const board = computeLeaderboard(round, r.scores, members);
  const finished = board.done.length;
  const playerIds = new Set([...board.done, ...board.pending].map((p) => p.uid));
  const playerCount = playerIds.size;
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
      wait: "No toques todavía.",
      go: "Lo más rápido que puedas.",
      early: "Tocaste antes de tiempo. Toca para intentarlo otra vez.",
    },
    pulso: {
      ready: "Toca para arrancar el reloj. Se esconde al segundo y medio: toca de nuevo justo a los 5,00 s.",
      wait: "Prepárate.",
      go: "Toca en el segundo 5 exacto.",
      early: "Más de 5 s de error. Toca para intentarlo otra vez.",
    },
    latido: {
      ready: `Toca para empezar. Sigue el pulso de la pantalla con ${BEATS} toques.`,
      wait: "Ya viene el ritmo.",
      go: `Toque ${Math.min(tapCount + 1, BEATS)} de ${BEATS}.`,
      early: "Toca al menos 4 veces al ritmo. Toca para intentarlo otra vez.",
    },
  }[game][phase as "ready"] ?? `${unit}${stoppedSec ? ` · Paraste en ${stoppedSec} s` : ""} · Terminaron ${finished} de ${playerCount}.`;

  const pulse = game === "latido" && phase === "go"
    ? { transform: `scale(${beat % 2 ? 1 : 1.08})`, transition: "transform 80ms" }
    : undefined;

  return (
    <div
      className={`game ${cls}`}
      onPointerDown={phase === "done" ? undefined : tap}
      role={phase === "done" ? undefined : "button"}
      tabIndex={phase === "done" ? -1 : 0}
      aria-label={phase === "done" ? undefined : "Tocar la pantalla"}
      onKeyDown={(e) => { if (phase !== "done" && (e.key === " " || e.key === "Enter")) { e.preventDefault(); tap(); } }}
    >
      <div className="topbar">
        <span className="brand" style={{ color: "inherit" }}><Mark /><span>Divider</span></span>
        <span className="mono" style={{ fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>
          {GAMES[game].ranked ? "Cuenta para el ranking" : "Cooperativo"}
        </span>
      </div>

      {game === "latido" && phase === "go" ? (
        <div className="row" style={{ gap: 6, marginTop: 20 }} aria-hidden="true">
          {Array.from({ length: BEATS }).map((_, i) => (
            <span key={i} className="seg" style={{ opacity: i < tapCount ? 1 : 0.25 }} />
          ))}
        </div>
      ) : (
        <div className="row" style={{ gap: 8, marginTop: 20 }}><span className="seg" /></div>
      )}

      <p className="mono" style={{ marginTop: 28, fontSize: 13, fontWeight: 500, letterSpacing: ".04em" }}>
        {GAMES[game].t}
        {round.castigo_kind === "recargo" && GAMES[game].ranked ? ` · Recargo ${round.castigo_pct}%` : ""}
      </p>

      <div style={{ marginTop: "auto", marginBottom: "auto" }} aria-live="polite">
        <h1 className="big num" style={{ fontSize: phase === "go" || phase === "ready" ? 120 : 72, ...pulse }}>{title}</h1>
        <p style={{ marginTop: 20, fontSize: 22, fontWeight: 500, lineHeight: 1.3, letterSpacing: "-.01em" }}>
          {phase === "done"
            ? `${unit}${stoppedSec ? ` · Paraste en ${stoppedSec} s` : ""} · Terminaron ${finished} de ${playerCount}.`
            : sub}
        </p>
        {phase === "done" && saving && (
          <p className="row muted" style={{ marginTop: 12, fontSize: 14 }}>
            <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Guardando puntaje…
          </p>
        )}
        {phase === "done" && saveError && (
          <div className="stack" style={{ marginTop: 16 }}>
            <div className="error" role="alert">{saveError}</div>
            {ms != null && (
              <button className="btn btn-ghost btn-md" onClick={() => { void persistScore(ms); }}>Reintentar guardar</button>
            )}
          </div>
        )}
      </div>

      {phase === "done" ? (
        <div className="stack" style={{ gap: 10 }}>
          {board.done.length > 0 && (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {board.done.map((p) => (
                <span key={p.uid} className={`pill ${p.uid === uid ? "pill-menta" : "pill-gray"} num`}>
                  {p.uid === uid ? "Tú" : p.name}: {p.ms} ms
                </span>
              ))}
            </div>
          )}
          <button className="btn btn-primary btn-block" onClick={() => go(`/b/${billId}/ranking`)}>
            {GAMES[game].ranked ? "Ver ranking" : "Ver resultado de la mesa"}
          </button>
        </div>
      ) : (
        <div>
          <p className="mono" style={{ marginBottom: 12, fontSize: 12, fontWeight: 500, letterSpacing: ".04em" }}>
            Jugando {playerCount} {playerCount === 1 ? "persona" : "personas"} · Terminaron {finished}
          </p>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {members.filter((m) => playerIds.has(m.user_id)).map((m) => (
              <span key={m.user_id} className={`player${m.user_id === uid ? " me" : ""}`}>
                {m.user_id === uid ? "Tú" : m.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
