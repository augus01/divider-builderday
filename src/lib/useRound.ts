import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

export type CastigoKind = "none" | "recargo" | "ronda" | "reto";
export type Castigo = { kind: CastigoKind; pct: number; ts: number };
export type Player = { uid: string; name: string; in: boolean; ms: number | null; castigo: Castigo };
type Mine = Omit<Player, "uid" | "name">;

const DEFAULT: Mine = { in: false, ms: null, castigo: { kind: "none", pct: 10, ts: 0 } };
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
    setCastigo: (c: Omit<Castigo, "ts">) => update({ castigo: { ...c, ts: Date.now() } }),
    setIn: (v: boolean) => update({ in: v }),
    setMs: (ms: number | null) => update({ ms }),
  };
}

export const RETOS = [
  ["Apodo oficial", "La mesa le pone un apodo y lo usa toda la noche."],
  ["Ni sí ni no", "Dos minutos respondiendo sin decir sí ni no."],
  ["Mímica exprés", "Representa una película en 20 segundos, sin hablar."],
  ["Brindis de 15 s", "Se para y dedica un brindis a la mesa."],
] as const;
