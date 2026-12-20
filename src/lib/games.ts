import { largestRemainder, surcharge, type Member } from "./split";

export type CastigoKind = "none" | "recargo";
export type GameKind = "reflejos" | "pulso" | "latido";

export type GameRound = {
  id: string;
  bill_id: string;
  game: GameKind;
  castigo_kind: CastigoKind;
  castigo_pct: number;
  created_by: string;
  created_at: string;
};

export type GameScore = {
  round_id: string;
  bill_id: string;
  user_id: string;
  score_ms: number;
  created_at: string;
};

export const GAMES: Record<GameKind, { t: string; d: string; unit: string; max: number; min: number; ranked: boolean }> = {
  reflejos: { t: "Reflejos", d: "Toca lo más rápido posible cuando aparece la señal", unit: "ms", min: 100, max: 3000, ranked: true },
  pulso: { t: "Pulso", d: "Para el reloj en los 5 segundos exactos, a ciegas", unit: "ms de error", min: 0, max: 5000, ranked: true },
  latido: { t: "Latido de mesa", d: "Todos tocan al ritmo. Cooperativo: sin perdedor", unit: "ms de desfase", min: 0, max: 1000, ranked: false },
};

/** Valida que el tiempo sea plausible para el juego (fuera de rango no cuenta). */
export const plausible = (g: GameKind, ms: number | null | undefined): ms is number =>
  ms != null && Number.isFinite(ms) && ms >= GAMES[g].min && ms <= GAMES[g].max;

export const wasMemberAtRound = (joinedAt: string | undefined, round: GameRound): boolean =>
  !joinedAt || Date.parse(joinedAt) <= Date.parse(round.created_at);

export type LeaderboardEntry = {
  uid: string;
  name: string;
  ms: number;
  rank: number;
  createdAt: string;
};

export type RoundLeaderboard = {
  done: LeaderboardEntry[];
  pending: { uid: string; name: string }[];
  allDone: boolean;
  winners: LeaderboardEntry[];
  tiedLast: LeaderboardEntry[];
  avgMs: number;
  syncPct: number;
};

/** Calcula el ranking de una ronda a partir de los puntajes guardados y los miembros de la mesa. */
export function computeLeaderboard(
  round: GameRound,
  scores: GameScore[],
  members: Member[],
): RoundLeaderboard {
  const memberMap = new Map(members.map((m) => [m.user_id, m.name]));
  const roundScores = scores
    .filter((s) => s.round_id === round.id && plausible(round.game, s.score_ms))
    .sort((a, b) => a.score_ms - b.score_ms || a.created_at.localeCompare(b.created_at));

  const done: LeaderboardEntry[] = [];
  for (let i = 0; i < roundScores.length; i++) {
    const s = roundScores[i];
    const rank = i > 0 && roundScores[i - 1].score_ms === s.score_ms ? done[i - 1].rank : i + 1;
    done.push({
      uid: s.user_id,
      name: memberMap.get(s.user_id) ?? "Jugador",
      ms: s.score_ms,
      rank,
      createdAt: s.created_at,
    });
  }

  const doneIds = new Set(done.map((d) => d.uid));
  const pending = members
    .filter((m) => !doneIds.has(m.user_id) && wasMemberAtRound(m.joined_at, round))
    .map((m) => ({ uid: m.user_id, name: m.name }));

  const allDone = pending.length === 0 && done.length > 0;
  const ranked = GAMES[round.game].ranked;
  const winners = done.filter((d) => d.rank === 1);
  const lastMs = done.length ? done[done.length - 1].ms : null;
  const rawLast = allDone && ranked && done.length >= 2 && lastMs != null
    ? done.filter((d) => d.ms === lastMs)
    : [];
  // Si todos empataron en el mismo tiempo, no hay perdedor.
  const tiedLast = rawLast.length < done.length ? rawLast : [];

  const avgMs = done.length ? Math.round(done.reduce((a, d) => a + d.ms, 0) / done.length) : 0;
  const syncPct = Math.max(0, Math.round(100 - avgMs / 3));

  return { done, pending, allDone, winners, tiedLast, avgMs, syncPct };
}

export type RoundSurcharge = {
  extra: number;
  each: number;
  losers: (LeaderboardEntry & { extra: number })[];
  others: (LeaderboardEntry & { discount: number })[];
};

export function latestCompletedRound(rounds: GameRound[], scores: GameScore[], members: Member[]) {
  const ordered = [...rounds].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
  for (const round of ordered) {
    const board = computeLeaderboard(round, scores, members);
    if (board.allDone) return { round, board };
  }
  return null;
}

/** Calcula el recargo del último lugar para una ronda terminada con castigo de recargo. */
export function computeRoundSurcharge(
  board: RoundLeaderboard,
  round: GameRound,
  parts: Record<string, number>,
): RoundSurcharge | null {
  if (!GAMES[round.game].ranked || round.castigo_kind !== "recargo") return null;
  if (!board.allDone || board.tiedLast.length === 0) return null;
  const loserIds = new Set(board.tiedLast.map((l) => l.uid));
  const others = board.done.filter((d) => !loserIds.has(d.uid)).map((d) => ({ ...d, discount: 0 }));
  if (!others.length) return null;
  const losers = board.tiedLast.map((p) => ({ ...p, extra: surcharge(parts[p.uid] ?? 0, round.castigo_pct, 1).extra }));
  const capacities = others.map((p) => Math.max(0, parts[p.uid] ?? 0));
  const requested = losers.reduce((total, payer) => total + payer.extra, 0);
  const extra = Math.min(requested, capacities.reduce((total, amount) => total + amount, 0));
  if (extra < requested) {
    const charges = largestRemainder(extra, losers.map((p) => p.extra));
    losers.forEach((p, i) => { p.extra = charges[i]; });
  }

  let remaining = extra;
  let recipients = others.map((_, i) => i);
  while (recipients.length > 0) {
    const share = Math.floor(remaining / recipients.length);
    const funded = recipients.filter((i) => capacities[i] <= share);
    if (!funded.length) {
      const remainder = remaining % recipients.length;
      recipients.forEach((i, j) => { others[i].discount = share + Number(j < remainder); });
      break;
    }
    for (const i of funded) {
      others[i].discount = capacities[i];
      remaining -= capacities[i];
    }
    recipients = recipients.filter((i) => capacities[i] > share);
  }
  const each = Math.floor(extra / others.length);
  return { extra, each, losers, others };
}

export function applyRoundSurcharge(amounts: Record<string, number>, payout: RoundSurcharge | null) {
  if (!payout) return amounts;
  const adjusted = { ...amounts };
  for (const { uid, extra } of payout.losers) adjusted[uid] += extra;
  for (const { uid, discount } of payout.others) adjusted[uid] -= discount;
  return adjusted;
}

export type TableStanding = {
  uid: string;
  name: string;
  roundsPlayed: number;
  wins: number;
  losses: number;
  bestByGame: Partial<Record<GameKind, number>>;
  avgScoreMs: number | null;
};

/** Tabla general acumulada de todas las rondas jugadas en una mesa. */
export function computeTableLeaderboard(
  rounds: GameRound[],
  scores: GameScore[],
  members: Member[],
): TableStanding[] {
  const stats = new Map<string, {
    uid: string;
    name: string;
    roundsPlayed: number;
    wins: number;
    losses: number;
    bestByGame: Partial<Record<GameKind, number>>;
    sumMs: number;
  }>();

  for (const m of members) {
    stats.set(m.user_id, {
      uid: m.user_id,
      name: m.name,
      roundsPlayed: 0,
      wins: 0,
      losses: 0,
      bestByGame: {},
      sumMs: 0,
    });
  }

  for (const round of rounds) {
    const board = computeLeaderboard(round, scores, members);
    const ranked = GAMES[round.game].ranked;
    const winnerIds = new Set(
      ranked && board.done.length >= 2 && board.winners.length < board.done.length
        ? board.winners.map((w) => w.uid)
        : [],
    );
    const loserIds = new Set(board.tiedLast.map((l) => l.uid));

    for (const entry of board.done) {
      let row = stats.get(entry.uid);
      if (!row) {
        row = { uid: entry.uid, name: entry.name, roundsPlayed: 0, wins: 0, losses: 0, bestByGame: {}, sumMs: 0 };
        stats.set(entry.uid, row);
      }
      row.roundsPlayed += 1;
      row.sumMs += entry.ms;
      if (winnerIds.has(entry.uid)) row.wins += 1;
      if (loserIds.has(entry.uid)) row.losses += 1;
      const prev = row.bestByGame[round.game];
      if (prev == null || entry.ms < prev) row.bestByGame[round.game] = entry.ms;
    }
  }

  return Array.from(stats.values())
    .map((r) => ({
      uid: r.uid,
      name: r.name,
      roundsPlayed: r.roundsPlayed,
      wins: r.wins,
      losses: r.losses,
      bestByGame: r.bestByGame,
      avgScoreMs: r.roundsPlayed > 0 ? Math.round(r.sumMs / r.roundsPlayed) : null,
    }))
    .sort((a, b) =>
      b.wins - a.wins
      || b.roundsPlayed - a.roundsPlayed
      || (a.avgScoreMs ?? Number.POSITIVE_INFINITY) - (b.avgScoreMs ?? Number.POSITIVE_INFINITY)
      || a.name.localeCompare(b.name),
    );
}
