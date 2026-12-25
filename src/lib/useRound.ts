import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { GAMES, plausible, wasMemberAtRound, type CastigoKind, type GameKind, type GameRound, type GameScore } from "./games";

export { GAMES, plausible, type CastigoKind, type GameKind, type GameRound, type GameScore };

export type DraftConfig = { game: GameKind; kind: CastigoKind; pct: number; ts: number };
export type LobbyPlayer = { uid: string; name: string; in: boolean; draft: DraftConfig };

const DEFAULT_DRAFT: DraftConfig = { game: "reflejos", kind: "none", pct: 10, ts: 0 };
const seenKey = (billId: string) => `divider:ronda:seen:${billId}`;

function getSeenRoundId(billId: string): string | null {
  try { return sessionStorage.getItem(seenKey(billId)); } catch { return null; }
}
export function markRoundSeen(billId: string, roundId: string) {
  try { sessionStorage.setItem(seenKey(billId), roundId); } catch { /* sin storage */ }
}

export async function loadRoundResults(billId: string) {
  const [rounds, scores] = await Promise.all([
    supabase.from("game_rounds").select("*").eq("bill_id", billId).order("created_at", { ascending: false }),
    supabase.from("game_scores").select("*").eq("bill_id", billId).order("created_at", { ascending: true }),
  ]);
  return {
    rounds: (rounds.data ?? []) as GameRound[],
    scores: (scores.data ?? []) as GameScore[],
    error: rounds.error ?? scores.error,
  };
}

type Results = { rounds: GameRound[]; scores: GameScore[] };
/** Últimas rondas conocidas de cada mesa, para no volver a cargar al cambiar de pantalla. */
const cache = new Map<string, Results>();

/** Trae las rondas desde la mesa para que el juego y el ranking abran sin espera. */
export async function prefetchRounds(billId: string) {
  const { rounds, scores, error } = await loadRoundResults(billId);
  if (!error) cache.set(billId, { rounds, scores });
}

/**
 * Estado persistente de rondas y puntajes por mesa (Postgres + Realtime),
 * más presencia ligera para el lobby de configuración antes de iniciar.
 */
export function useRound(billId: string, uid: string, name: string) {
  const [rounds, setRounds] = useState<GameRound[]>(() => cache.get(billId)?.rounds ?? []);
  const [scores, setScores] = useState<GameScore[]>(() => cache.get(billId)?.scores ?? []);
  const [loading, setLoading] = useState(() => !cache.has(billId));
  const [error, setError] = useState<string | null>(null);

  const [inLobby, setInLobby] = useState(false);
  const [myDraft, setMyDraft] = useState<DraftConfig>(DEFAULT_DRAFT);
  const [lobbyPlayers, setLobbyPlayers] = useState<LobbyPlayer[]>([]);

  const presenceRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const stateRef = useRef({ inLobby, myDraft });
  stateRef.current = { inLobby, myDraft };

  const load = useCallback(async () => {
    const { rounds, scores, error } = await loadRoundResults(billId);
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    cache.set(billId, { rounds, scores });
    setError(null);
    setRounds(rounds);
    setScores(scores);
    setLoading(false);
  }, [billId]);

  useEffect(() => {
    void load();
    const filter = `bill_id=eq.${billId}`;
    const ch = supabase
      .channel(`games:${billId}`, { config: { postgres_changes_options: { wait: true } } })
      .on("postgres_changes", { event: "*", schema: "public", table: "game_rounds", filter }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "game_scores", filter }, () => void load())
      .subscribe((status) => { if (status === "SUBSCRIBED") void load(); });
    return () => { void supabase.removeChannel(ch); };
  }, [billId, load]);

  useEffect(() => {
    const ch = supabase.channel(`ronda:${billId}`, { config: { presence: { key: uid } } });
    presenceRef.current = ch;
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState<LobbyPlayer>();
      setLobbyPlayers(Object.values(state).map((metas) => metas[metas.length - 1]).filter(Boolean));
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void ch.track({ uid, name, in: stateRef.current.inLobby, draft: stateRef.current.myDraft });
      }
    });
    return () => { presenceRef.current = null; void supabase.removeChannel(ch); };
  }, [billId, uid, name]);

  const trackLobby = useCallback((nextIn: boolean, nextDraft: DraftConfig) => {
    stateRef.current = { inLobby: nextIn, myDraft: nextDraft };
    void presenceRef.current?.track({ uid, name, in: nextIn, draft: nextDraft });
  }, [uid, name]);

  const setIn = useCallback((v: boolean) => {
    setInLobby(v);
    trackLobby(v, stateRef.current.myDraft);
  }, [trackLobby]);

  const allLobby = lobbyPlayers.some((p) => p.uid === uid)
    ? lobbyPlayers.map((p) => (p.uid === uid ? { uid, name, in: inLobby, draft: myDraft } : p))
    : [...lobbyPlayers, { uid, name, in: inLobby, draft: myDraft }];

  const latestRound = rounds[0] ?? null;
  const syncedDraft = allLobby.reduce<DraftConfig>(
    (acc, p) => (p.draft?.ts > acc.ts ? p.draft : acc),
    myDraft,
  );
  const castigo: DraftConfig = syncedDraft.ts > 0
    ? syncedDraft
    : latestRound
      ? { game: latestRound.game, kind: latestRound.castigo_kind, pct: latestRound.castigo_pct, ts: 0 }
      : DEFAULT_DRAFT;

  const setCastigo = useCallback((patch: Partial<Omit<DraftConfig, "ts">>) => {
    const base = stateRef.current.myDraft.ts > 0 ? stateRef.current.myDraft : castigo;
    const next: DraftConfig = { ...base, ...patch, ts: Date.now() };
    setMyDraft(next);
    trackLobby(stateRef.current.inLobby, next);
  }, [castigo, trackLobby]);

  const start = useCallback(async (patch: Partial<Omit<DraftConfig, "ts">> = {}) => {
    const game = patch.game ?? castigo.game;
    const kind = GAMES[game].ranked ? (patch.kind ?? castigo.kind) : "none";
    const pct = patch.pct ?? castigo.pct;
    const { data, error: rpcErr } = await supabase.rpc("create_game_round", {
      p_bill_id: billId,
      p_game: game,
      p_castigo_kind: kind,
      p_castigo_pct: pct,
    });
    if (rpcErr || !data) {
      return { round: null as GameRound | null, error: rpcErr?.message ?? "No se pudo iniciar el juego" };
    }
    const created = data as GameRound;
    markRoundSeen(billId, created.id);
    const known = cache.get(billId);
    if (known && !known.rounds.some((x) => x.id === created.id)) cache.set(billId, { ...known, rounds: [created, ...known.rounds] });
    setRounds((prev) => (prev.some((x) => x.id === created.id) ? prev : [created, ...prev]));
    return { round: created, error: null as string | null };
  }, [billId, castigo]);

  const submitScore = useCallback(async (roundId: string, ms: number) => {
    const { data, error: rpcErr } = await supabase.rpc("submit_game_score", {
      p_round_id: roundId,
      p_score_ms: ms,
    });
    if (rpcErr || !data) {
      return { score: null as GameScore | null, error: rpcErr?.message ?? "No se pudo guardar el puntaje" };
    }
    const saved = data as GameScore;
    const known = cache.get(billId);
    if (known) cache.set(billId, { ...known, scores: [...known.scores.filter((s) => s.round_id !== saved.round_id || s.user_id !== saved.user_id), saved] });
    setScores((prev) => {
      const idx = prev.findIndex((s) => s.round_id === saved.round_id && s.user_id === saved.user_id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [...prev, saved];
    });
    return { score: saved, error: null as string | null };
  }, [billId]);

  const myScore = useCallback(
    (roundId: string | null | undefined) => (roundId ? scores.find((s) => s.round_id === roundId && s.user_id === uid) ?? null : null),
    [scores, uid],
  );

  return {
    rounds,
    scores,
    latestRound,
    loading,
    error,
    reload: load,
    players: allLobby,
    castigo,
    game: castigo.game,
    setCastigo,
    setIn,
    start,
    submitScore,
    myScore,
  };
}

/** Si el anfitrión inició una ronda nueva, los invitados entran solos al juego. */
export function useFollowHost(r: ReturnType<typeof useRound>, billId: string, go: (p: string) => void, {
  enabled = true, joinedAt,
}: { enabled?: boolean; joinedAt?: string } = {}) {
  const latest = r.latestRound;
  const alreadyScored = latest ? r.myScore(latest.id) != null : false;
  useEffect(() => {
    if (!enabled || !latest || alreadyScored || !wasMemberAtRound(joinedAt, latest)) return;
    const seen = getSeenRoundId(billId);
    if (seen === latest.id) return;
    const ageMs = Date.now() - Date.parse(latest.created_at);
    if (ageMs >= 0 && ageMs < 10 * 60_000) {
      markRoundSeen(billId, latest.id);
      go(`/b/${billId}/reflejos`);
    }
  }, [enabled, latest, alreadyScored, joinedAt, billId, go]);
}
