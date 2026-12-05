// Helpers for the Lineups page: arranging a club's predicted eleven into
// rows like a team sheet, choosing which clubs to show, and naming the
// coming match. The predictions themselves come from the sync (lineups.py).

import type { ClubLineup, FixtureTicker, LineupPlayer, Position } from "./types";

export type ClubFilter = "all" | "mine";
export type ClubSort = "name" | "settled";
export type Certainty = "sure" | "likely" | "guess";

// Top to bottom on the card, the way a pitch is drawn attacking upwards.
const ROW_ORDER: Position[] = ["FWD", "MID", "DEF", "GK"];

// The eleven split into rows by position, forwards first.
export function positionRows(club: ClubLineup): { position: Position; players: LineupPlayer[] }[] {
  return ROW_ORDER.map((position) => ({ position, players: club.starters.filter((player) => player.position === position) }));
}

// Whether a club has one of your players in its eleven, bench or doubts.
function hasMine(club: ClubLineup): boolean {
  return [...club.starters, ...club.bench, ...club.doubts].some((player) => player.mine);
}

// The clubs to show: all or only yours, by name or most settled first.
export function clubsToShow(clubs: ClubLineup[], filter: ClubFilter, sort: ClubSort): ClubLineup[] {
  const shown = filter === "mine" ? clubs.filter(hasMine) : [...clubs];
  return shown.sort((a, b) => (sort === "settled" ? b.settled - a.settled : a.name.localeCompare(b.name)));
}

// How firm a start chance is, for the chip's fill: sure (80%+), likely (60-80%) or a guess.
export function certainty(start: number): Certainty {
  if (start >= 0.8) return "sure";
  if (start >= 0.6) return "likely";
  return "guess";
}

// The club's match or matches in the ticker's first week, like "CHE (H)".
export function nextMatchLabel(ticker: FixtureTicker, teamId: number): string {
  const team = ticker.teams.find((item) => item.id === teamId);
  const matches = team?.matches[String(ticker.weeks[0])] ?? [];
  if (matches.length === 0) return "No match";
  return matches.map((match) => `${match.opponent} (${match.isHome ? "H" : "A"})`).join(", ");
}

// Lines the doubts area always takes on a card, so every card's layout matches.
export const DOUBT_LINES = 2;

// The doubts to list by name and how many more to count, fitting DOUBT_LINES.
// With more doubts than lines, the last line becomes "and N more".
export function doubtSlots<T>(doubts: T[]): { shown: T[]; more: number } {
  if (doubts.length <= DOUBT_LINES) return { shown: doubts, more: 0 };
  const shown = doubts.slice(0, DOUBT_LINES - 1);
  return { shown, more: doubts.length - shown.length };
}
