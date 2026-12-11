import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

export type CastigoKind = "none" | "recargo";
export type GameKind = "reflejos" | "pulso" | "latido";
/** Lo que elige el anfitrión: juego, castigo (sin castigo o recargo %) y cuándo lo inició. */
export type Castigo = { kind: CastigoKind; pct: number; ts: number; game?: GameKind; started?: number };
export type Player = { uid: string; name: string; in: boolean; ms: number | null; castigo: Castigo; seen?: number };
type Mine = Omit<Player, "uid" | "name">;

const DEFAULT: Mine = { in: false, ms: null, castigo: { kind: "none", pct: 10, ts: 0, game: "reflejos" } };
const key = (billId: string) => `divider:ronda:${billId}`;
function load(billId: string): Mine {
  try { return { ...DEFAULT, ...JSON.parse(sessionStorage.getItem(key(billId)) ?? "{}") }; } catch { return DEFAULT; }
}
function save(billId: string, m: Mine) {
  try { sessionStorage.setItem(key(billId), JSON.stringify(m)); } catch { /* sin storage */ }
}

/**
 * Estado de la ronda compartido por Presence: quién entra, su tiempo y el castigo elegido.
 * Cada teléfono mide su propio tiempo; el castigo vigente es el último que alguien eligió.
 */
export function useRound(billId: string, uid: string, name: string) {
  const [mine, setMine] = useState<Mine>(() => load(billId));
  const [players, setPlayers] = useState<Player[]>([]);
  const chRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const mineRef = useRef(mine);
  mineRef.current = mine;

  useEffect(() => {
    const ch = supabase.channel(`ronda:${billId}`, { config: { presence: { key: uid } } });
    chRef.current = ch;
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState<Player>();
      setPlayers(Object.values(state).map((metas) => metas[metas.length - 1]).filter(Boolean));
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") void ch.track({ uid, name, ...mineRef.current });
    });
    return () => { chRef.current = null; void supabase.removeChannel(ch); };
  }, [billId, uid, name]);

  function update(patch: Partial<Mine>) {
    const next = { ...mineRef.current, ...patch };
    mineRef.current = next;
    setMine(next);
    save(billId, next);
    void chRef.current?.track({ uid, name, ...next });
  }

  // Los demás aún no conectados no aparecen: me incluyo siempre.
  const all = players.some((p) => p.uid === uid) ? players.map((p) => (p.uid === uid ? { uid, name, ...mine } : p)) : [...players, { uid, name, ...mine }];
  const castigo = all.reduce<Castigo>((acc, p) => (p.castigo?.ts > acc.ts ? p.castigo : acc), mine.castigo);

  return {
    mine,
    players: all,
    castigo,
    game: (castigo.game ?? "reflejos") as GameKind,
    setCastigo: (c: Partial<Omit<Castigo, "ts">>) => update({ castigo: { ...castigo, ...c, ts: Date.now() } }),
    setIn: (v: boolean) => update({ in: v }),
    setMs: (ms: number | null) => update({ ms }),
    /** El anfitrión inicia el juego: todos los teléfonos de la mesa entran solos. */
    start: (patch: Partial<Omit<Castigo, "ts">> = {}) => { const t = Date.now(); update({ in: true, ms: null, seen: t, castigo: { ...castigo, ...patch, started: t, ts: t } }); },
    /** Marca un inicio como visto y entra al juego. */
    join: (t: number) => update({ in: true, ms: null, seen: t }),
  };
}

/** Si el anfitrión inició un juego nuevo, entra solo. */
export function useFollowHost(r: ReturnType<typeof useRound>, billId: string, go: (p: string) => void) {
  const started = r.castigo.started ?? 0;
  const seen = r.mine.seen ?? 0;
  useEffect(() => {
    if (started > seen && Date.now() - started < 10 * 60_000) { r.join(started); go(`/b/${billId}/reflejos`); }
  }, [started, seen]); // eslint-disable-line react-hooks/exhaustive-deps
}


export const GAMES: Record<GameKind, { t: string; d: string; unit: string; max: number; min: number; ranked: boolean }> = {
  reflejos: { t: "Reflejos", d: "Toca lo más rápido posible cuando aparece la señal", unit: "ms", min: 100, max: 3000, ranked: true },
  pulso: { t: "Pulso", d: "Para el reloj en los 5 segundos exactos, a ciegas", unit: "ms de error", min: 0, max: 5000, ranked: true },
  latido: { t: "Latido de mesa", d: "Todos tocan al ritmo. Cooperativo: sin perdedor", unit: "ms de desfase", min: 0, max: 1000, ranked: false },
};

/** Valida que el tiempo sea plausible para el juego (fuera de rango no cuenta). */
export const plausible = (g: GameKind, ms: number | null) => ms != null && ms >= GAMES[g].min && ms <= GAMES[g].max;


