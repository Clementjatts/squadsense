// Verdicts for the Gameweek page's decision tiles and model check, kept here
// so they can be tested without rendering the page.

import type { GameweekReview, ModelBand, TransferLine } from "./types";

type ReviewTeam = Pick<NonNullable<GameweekReview["team"]>, "chip" | "transferCost" | "captain" | "modelCaptain" | "transfers">;

// Your captain against the most-captained player. The armband's extra
// points are (multiplier - 1) times his score, so that is what moves your
// rank against the many managers who captained the popular pick. `gap` is
// null when FPL named no most-captained player.
export function captainVerdict(team: ReviewTeam, mostCaptained: { playerId: number; points: number } | null) {
  const extra = team.chip === "3xc" ? 2 : 1;
  return {
    gap: mostCaptained ? (team.captain.points - mostCaptained.points) * extra : null,
    sameAsField: mostCaptained?.playerId === team.captain.playerId,
    modelPick: team.modelCaptain ?? null,
  };
}

// This week's transfers and their points after hits: what the players
// bought scored minus what the players sold scored, minus the hits.
export function transferVerdict(team: ReviewTeam, gameweek: number): { moves: TransferLine[]; net: number } {
  const moves = (team.transfers ?? []).filter((line) => line.gameweek === gameweek);
  const gained = moves.reduce((sum, line) => sum + (line.weekNet ?? 0), 0);
  return { moves, net: gained - team.transferCost };
}

// Average points minus average xP for one band, rounded to a tenth; null
// for an empty band. Negative means the model expected too much.
export function bandGap(band: ModelBand): number | null {
  if (band.count === 0) return null;
  return Math.round((band.points - band.xp) * 10) / 10;
}
