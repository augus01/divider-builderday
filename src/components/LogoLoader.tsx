import { useEffect, useState } from "react";
import { LEFT, RIGHT } from "./Logo";

const SPIN_MS = 900;
const OPEN_MS = 700;

/**
 * Pantalla de carga con el logo girando. Al llegar `ready`, termina la vuelta y las dos mitades
 * salen cada una por su lado, dejando ver lo que hay detrás.
 */
export function LogoLoader({ label, ready = false }: { label: string; ready?: boolean }) {
  const [phase, setPhase] = useState<"spin" | "open" | "gone">("spin");
  // Misma fase del giro aunque el componente se vuelva a montar entre una carga y otra.
  const [delay] = useState(() => -(performance.now() % SPIN_MS));

  useEffect(() => {
    if (!ready) { setPhase("spin"); return; }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setPhase("gone"); return; }
    const upright = SPIN_MS - (performance.now() % SPIN_MS);
    const open = window.setTimeout(() => setPhase("open"), upright);
    const gone = window.setTimeout(() => setPhase("gone"), upright + OPEN_MS);
    return () => { clearTimeout(open); clearTimeout(gone); };
  }, [ready]);

  if (phase === "gone") return null;
  return (
    <div className={`logo-loader ${phase}`} role="status">
      <span className="sr-only">{label}</span>
      <div className="logo-loader-mark" aria-hidden="true" style={{ animationDelay: `${delay}ms` }}>
        <svg viewBox="170 105 244 255"><path d={LEFT} fill="currentColor" /></svg>
        <svg viewBox="170 105 244 255"><path d={RIGHT} fill="currentColor" /></svg>
      </div>
    </div>
  );
}
