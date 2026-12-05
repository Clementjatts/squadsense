// The Planner's "Season top scorers" list: every player ranked by FPL points
// so far this season (or by points per £m, or by our xP for the plan's
// weeks), with an optional position filter. Kept apart from the component
// so tests can check the ranking without a browser.

import type { Player, Position } from "./types";

export type ScorerSort = "points" | "value" | "xp";
export type ScorerPosition = Position | "ALL";

export interface ScorerRow {
  rank: number; // 1 is the top of the list as sorted
  player: Player;
  points: number;
  pointsPerMillion: number; // season points for each £1m of today's price
}

// His season points, or 0 for a snapshot made before the sync saved them.
export function seasonPoints(player: Player): number {
  return player.seasonPoints ?? 0;
}

// Season points per £1m of price. Prices are in tenths of a million, so 60 is £6.0m.
export function pointsPerMillion(player: Player): number {
  return player.price > 0 ? (seasonPoints(player) * 10) / player.price : 0;
}

// The number a sort ranks by, biggest first.
function sortValue(player: Player, sort: ScorerSort): number {
  if (sort === "value") return pointsPerMillion(player);
  if (sort === "xp") return player.windowXp;
  return seasonPoints(player);
}

// Players in `position` (or everyone for "ALL"), ranked by `sort`. Ties go
// to the player with more season points, then the cheaper one, then the
// lower id, so the order never changes between renders.
export function rankScorers(players: Player[], position: ScorerPosition, sort: ScorerSort): ScorerRow[] {
  return players
    .filter((player) => position === "ALL" || player.position === position)
    .sort(
      (a, b) =>
        sortValue(b, sort) - sortValue(a, sort) ||
        seasonPoints(b) - seasonPoints(a) ||
        a.price - b.price ||
        a.id - b.id,
    )
    .map((player, index) => ({
      rank: index + 1,
      player,
      points: seasonPoints(player),
      pointsPerMillion: pointsPerMillion(player),
    }));
}

// True when the snapshot carries season points at all. Snapshots saved
// before 5 December 2026 don't, and the list says so instead of showing zeros.
export function hasSeasonPoints(players: Player[]): boolean {
  return players.some((player) => player.seasonPoints !== undefined);
}
