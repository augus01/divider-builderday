import { describe, it, expect } from "vitest";
import {
  applyRoundSurcharge,
  computeLeaderboard,
  computeRoundSurcharge,
  computeTableLeaderboard,
  latestCompletedRound,
  plausible,
  type GameRound,
  type GameScore,
} from "./games";
import type { Member } from "./split";

const member = (id: string, name: string, is_host = false): Member => ({
  bill_id: "b1",
  user_id: id,
  name,
  is_host,
});

const round = (overrides: Partial<GameRound> = {}): GameRound => ({
  id: "r1",
  bill_id: "b1",
  game: "reflejos",
  castigo_kind: "none",
  castigo_pct: 10,
  created_by: "u1",
  created_at: "2026-12-19T20:00:00Z",
  ...overrides,
});

const score = (round_id: string, user_id: string, score_ms: number, created_at = "2026-12-19T20:01:00Z"): GameScore => ({
  round_id,
  bill_id: "b1",
  user_id,
  score_ms,
  created_at,
});

describe("plausible", () => {
  it("validates bounds per game", () => {
    expect(plausible("reflejos", 99)).toBe(false);
    expect(plausible("reflejos", 100)).toBe(true);
    expect(plausible("reflejos", 3000)).toBe(true);
    expect(plausible("reflejos", 3001)).toBe(false);
    expect(plausible("pulso", 0)).toBe(true);
    expect(plausible("pulso", 5000)).toBe(true);
    expect(plausible("pulso", 5001)).toBe(false);
    expect(plausible("latido", 0)).toBe(true);
    expect(plausible("latido", 1000)).toBe(true);
    expect(plausible("latido", 1001)).toBe(false);
  });
});

describe("computeLeaderboard", () => {
  const members = [member("u1", "Cata", true), member("u2", "Pablo"), member("u3", "Sofi")];

  it("ranks players ascending by score_ms with tie handling", () => {
    const r = round();
    const scores = [
      score("r1", "u2", 250, "2026-12-19T20:01:02Z"),
      score("r1", "u1", 250, "2026-12-19T20:01:01Z"),
      score("r1", "u3", 410, "2026-12-19T20:01:03Z"),
    ];
    const board = computeLeaderboard(r, scores, members);
    expect(board.allDone).toBe(true);
    expect(board.pending).toEqual([]);
    expect(board.done.map((d) => [d.uid, d.rank, d.ms])).toEqual([
      ["u1", 1, 250],
      ["u2", 1, 250],
      ["u3", 3, 410],
    ]);
    expect(board.winners.map((w) => w.uid)).toEqual(["u1", "u2"]);
    expect(board.tiedLast.map((l) => l.uid)).toEqual(["u3"]);
  });

  it("marks solo round as allDone with no last-place loser", () => {
    const solo = [member("u1", "Cata", true)];
    const board = computeLeaderboard(round({ castigo_kind: "recargo" }), [score("r1", "u1", 310)], solo);
    expect(board.allDone).toBe(true);
    expect(board.tiedLast).toEqual([]);
    expect(computeRoundSurcharge(board, round({ castigo_kind: "recargo" }), { u1: 10000 })).toBeNull();
  });

  it("does not assign a loser when all players tie", () => {
    const two = [member("u1", "Cata", true), member("u2", "Pablo")];
    const r = round({ castigo_kind: "recargo", castigo_pct: 10 });
    const board = computeLeaderboard(r, [score("r1", "u1", 300), score("r1", "u2", 300)], two);
    expect(board.allDone).toBe(true);
    expect(board.tiedLast).toEqual([]);
    expect(computeRoundSurcharge(board, r, { u1: 8000, u2: 2000 })).toBeNull();
  });

  it("keeps past results complete when a new member joins between rounds", () => {
    const lateMember = { ...members[2], joined_at: "2026-12-19T20:03:00Z" };
    const table = [members[0], members[1], lateMember];
    const scores = [score("r1", "u1", 210), score("r1", "u2", 300)];
    const previous = computeLeaderboard(round(), scores, table);
    expect(previous.pending).toEqual([]);
    expect(previous.tiedLast.map((p) => p.uid)).toEqual(["u2"]);
    const next = computeLeaderboard(round({ id: "r2", created_at: "2026-12-19T20:05:00Z" }), scores, table);
    expect(next.pending.map((p) => p.uid)).toContain("u3");
  });

  it("computes surcharge and discount split for ranked recargo round", () => {
    const r = round({ castigo_kind: "recargo", castigo_pct: 10 });
    const scores = [
      score("r1", "u1", 210),
      score("r1", "u2", 300),
      score("r1", "u3", 480),
    ];
    const board = computeLeaderboard(r, scores, members);
    const s = computeRoundSurcharge(board, r, { u1: 5000, u2: 5000, u3: 10000 });
    expect(s).not.toBeNull();
    expect(s?.extra).toBe(1000);
    expect(s?.each).toBe(500);
    expect(s?.losers.map((l) => l.uid)).toEqual(["u3"]);
    expect(s?.others.map((o) => o.uid)).toEqual(["u1", "u2"]);
  });

  it("computes cooperative sync percentage for latido", () => {
    const r = round({ game: "latido", castigo_kind: "none" });
    const scores = [score("r1", "u1", 30), score("r1", "u2", 60), score("r1", "u3", 90)];
    const board = computeLeaderboard(r, scores, members);
    expect(board.avgMs).toBe(60);
    expect(board.syncPct).toBe(80);
    expect(board.tiedLast).toEqual([]);
  });

  it("distributes the entire surcharge when it doesn't divide evenly", () => {
    const r = round({ castigo_kind: "recargo" });
    const scores = [score("r1", "u1", 200), score("r1", "u2", 300), score("r1", "u3", 400)];
    const payout = computeRoundSurcharge(computeLeaderboard(r, scores, members), r, { u1: 8000, u2: 4000, u3: 2010 });
    expect(payout?.extra).toBe(201);
    expect(payout?.others).toMatchObject([{ uid: "u1", discount: 101 }, { uid: "u2", discount: 100 }]);
    const amounts = { u1: 8800, u2: 4400, u3: 2211 };
    expect(applyRoundSurcharge(amounts, payout)).toEqual({ u1: 8699, u2: 4300, u3: 2412 });
    expect(amounts).toEqual({ u1: 8800, u2: 4400, u3: 2211 });
  });

  it("limits discounts to balances and only charges what can be redistributed", () => {
    const r = round({ castigo_kind: "recargo" });
    const scores = [score("r1", "u1", 200), score("r1", "u2", 300), score("r1", "u3", 400)];
    const parts = { u1: 0, u2: 50, u3: 2010 };
    const payout = computeRoundSurcharge(computeLeaderboard(r, scores, members), r, parts);
    expect(payout?.extra).toBe(50);
    expect(applyRoundSurcharge(parts, payout)).toEqual({ u1: 0, u2: 0, u3: 2060 });
  });

  it("ignores newer unfinished rounds but lets a completed round without a surcharge supersede an older one", () => {
    const r1 = round({ castigo_kind: "recargo" });
    const r2 = round({ id: "r2", created_at: "2026-12-19T20:05:00Z" });
    const completeFirst = members.map((m, i) => score("r1", m.user_id, 200 + 100 * i));
    expect(latestCompletedRound([r1, r2], completeFirst, members)?.round).toBe(r1);
    const completeSecond = members.map((m, i) => score("r2", m.user_id, 200 + 100 * i, "2026-12-19T20:06:00Z"));
    const latest = latestCompletedRound([r1, r2], [...completeFirst, ...completeSecond], members);
    expect(latest?.round).toBe(r2);
    expect(latest && computeRoundSurcharge(latest.board, latest.round, { u1: 8000, u2: 4000, u3: 2010 })).toBeNull();
  });

  it("reports each payer's own surcharge when last place is tied", () => {
    const r = round({ castigo_kind: "recargo", castigo_pct: 10 });
    const scores = [score("r1", "u1", 200), score("r1", "u2", 400), score("r1", "u3", 400)];
    const payout = computeRoundSurcharge(computeLeaderboard(r, scores, members), r, { u1: 8000, u2: 2000, u3: 5000 });
    expect(payout?.losers.map(({ uid, extra }) => [uid, extra])).toEqual([["u2", 200], ["u3", 500]]);
    expect(payout?.extra).toBe(700);
  });
});

describe("computeTableLeaderboard", () => {
  it("aggregates wins, rounds played, and best scores across multiple rounds", () => {
    const members = [member("u1", "Cata", true), member("u2", "Pablo")];
    const rounds = [
      round({ id: "r1", game: "reflejos" }),
      round({ id: "r2", game: "pulso", created_at: "2026-12-19T20:05:00Z" }),
      round({ id: "r3", game: "latido", created_at: "2026-12-19T20:10:00Z" }),
    ];
    const scores = [
      score("r1", "u1", 220),
      score("r1", "u2", 340),
      score("r2", "u1", 400),
      score("r2", "u2", 95),
      score("r3", "u1", 40),
      score("r3", "u2", 50),
    ];
    const standings = computeTableLeaderboard(rounds, scores, members);
    // Both have 1 win, 3 rounds; Pablo has lower avg (162 vs 220).
    expect(standings[0].uid).toBe("u2");
    expect(standings[0].wins).toBe(1);
    expect(standings[0].losses).toBe(1);
    expect(standings[0].roundsPlayed).toBe(3);
    expect(standings[0].bestByGame).toEqual({ reflejos: 340, pulso: 95, latido: 50 });
    expect(standings[1].uid).toBe("u1");
    expect(standings[1].bestByGame).toEqual({ reflejos: 220, pulso: 400, latido: 40 });
  });
});
