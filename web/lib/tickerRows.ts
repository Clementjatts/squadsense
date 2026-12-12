// Helpers for the Fixture Ticker: rank every club by its score over the
// chosen window, pin the clubs you own players from above the rest, and
// give each cell the number behind its color. The scores and numbers come
// from the sync (ticker.py); this only orders and formats them.

import type { FixtureTicker, TickerMatch, TickerTeam } from "./types";

export type TickerMode = "attack" | "defence";

// Names for the difficulty levels, 1 (easiest) to 5 (hardest).
export const DIFFICULTY_LABELS = ["Easiest", "Easy", "Medium", "Hard", "Hardest"];

// One club's row: its overall rank (1 is the easiest run) and window score.
export interface TickerRow {
  team: TickerTeam;
  rank: number;
  score: number;
}

// Every club ranked for the window, split into your clubs (pinned) and the rest.
// Ranks count all clubs, so a pinned row still says where it stands overall.
export function tickerRows(ticker: FixtureTicker, mode: TickerMode, windowLength: number, myTeamIds: number[]) {
  const ranked = ticker.teams
    .map((team) => ({ team, score: team.scores[mode][String(windowLength)] ?? 0 }))
    .sort((a, b) => b.score - a.score)
    .map((row, index): TickerRow => ({ ...row, rank: index + 1 }));
  const mine = new Set(myTeamIds);
  return {
    pinned: ranked.filter((row) => mine.has(row.team.id)),
    others: ranked.filter((row) => !mine.has(row.team.id)),
  };
}

// The number shown under the opponent: expected goals for attackers, the
// clean-sheet chance for defenders. Empty for snapshots without them.
export function cellNumber(match: TickerMatch, mode: TickerMode): string {
  if (mode === "attack") return match.xg === undefined ? "" : match.xg.toFixed(1);
  return match.cleanSheet === undefined ? "" : `${Math.round(match.cleanSheet * 100)}%`;
}

// A club's numbers over the window, for the columns after the gameweeks.
// Doubles count each match and blanks add nothing. `averageDifficulty`
// is null when the club has no match in the window.
export interface WindowStats {
  averageDifficulty: number | null;
  xg: number;
  cleanSheet: number | null;
}

// Adds up one club's matches in the shown weeks: the average difficulty
// for the chosen mode, its expected goals in total and its average
// clean-sheet chance. Older snapshots without xg or cleanSheet give 0 and null.
export function windowStats(team: TickerTeam, weeks: number[], mode: TickerMode): WindowStats {
  const matches = weeks.flatMap((week) => team.matches[String(week)] ?? []);
  if (matches.length === 0) return { averageDifficulty: null, xg: 0, cleanSheet: null };
  const level = (match: TickerMatch) => (mode === "attack" ? match.attackDifficulty : match.defenceDifficulty);
  const withSheets = matches.filter((match) => match.cleanSheet !== undefined);
  return {
    averageDifficulty: matches.reduce((sum, match) => sum + level(match), 0) / matches.length,
    xg: matches.reduce((sum, match) => sum + (match.xg ?? 0), 0),
    cleanSheet: withSheets.length
      ? withSheets.reduce((sum, match) => sum + (match.cleanSheet ?? 0), 0) / withSheets.length
      : null,
  };
}

// The 1-to-5 color level for an average difficulty, rounded to the nearest.
export function averageLevel(average: number): number {
  return Math.min(5, Math.max(1, Math.round(average)));
}

// The opponent and venue as shown in a cell, like "TOT (H)".
export function opponentLabel(match: TickerMatch): string {
  return `${match.opponent} (${match.isHome ? "H" : "A"})`;
}
