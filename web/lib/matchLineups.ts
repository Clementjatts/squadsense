// Helpers for the Fixtures page's match cards: pairing each of the coming
// gameweek's matches with both clubs' predicted elevens, laying an eleven
// out in lines from the keeper forwards, and rating how firm each start
// chance is. The predictions themselves come from the sync (lineups.py).

import type { ClubLineup, FixtureTicker, LineupPlayer, Position } from "./types";

export type MatchFilter = "all" | "mine";
export type Certainty = "sure" | "likely" | "guess";

// One match of the coming gameweek with both sides' predicted elevens.
export interface MatchLineup {
  key: string;
  home: ClubLineup;
  away: ClubLineup;
}

// From the keeper outwards, the way each side lines up from its own goal.
const LINE_ORDER: Position[] = ["GK", "DEF", "MID", "FWD"];

// The coming gameweek's matches, in the ticker's club order, home side first.
// A double gameweek gives two matches. A club the predictions don't cover is skipped.
export function nextMatches(ticker: FixtureTicker, clubs: ClubLineup[]): MatchLineup[] {
  const week = String(ticker.weeks[0]);
  const byShortName = new Map(clubs.map((club) => [club.shortName, club]));
  const byId = new Map(clubs.map((club) => [club.teamId, club]));
  const matches: MatchLineup[] = [];
  for (const team of ticker.teams) {
    const home = byId.get(team.id);
    (team.matches[week] ?? []).forEach((match, index) => {
      const away = byShortName.get(match.opponent);
      if (!match.isHome || !home || !away) return;
      matches.push({ key: `${home.teamId}-${away.teamId}-${index}`, home, away });
    });
  }
  return matches;
}

// Whether a club has one of your players in its eleven, bench or doubts.
function hasMine(club: ClubLineup): boolean {
  return [...club.starters, ...club.bench, ...club.doubts].some((player) => player.mine);
}

// Every match, or only those with one of your players on either side.
export function matchesToShow(matches: MatchLineup[], filter: MatchFilter): MatchLineup[] {
  return filter === "mine" ? matches.filter((match) => hasMine(match.home) || hasMine(match.away)) : matches;
}

// The eleven split into lines: keeper, defence, midfield, attack.
export function matchLines(club: ClubLineup): { position: Position; players: LineupPlayer[] }[] {
  return LINE_ORDER.map((position) => ({ position, players: club.starters.filter((player) => player.position === position) }));
}

// How firm a start chance is: sure (80%+), likely (60-80%) or a guess.
export function certainty(start: number): Certainty {
  if (start >= 0.8) return "sure";
  if (start >= 0.6) return "likely";
  return "guess";
}

// Lines the doubts area always takes, so every match card's layout matches.
export const DOUBT_LINES = 2;

// The doubts to list by name and how many more to count, fitting DOUBT_LINES.
// With more doubts than lines, the last line becomes "and N more".
export function doubtSlots<T>(doubts: T[]): { shown: T[]; more: number } {
  if (doubts.length <= DOUBT_LINES) return { shown: doubts, more: 0 };
  const shown = doubts.slice(0, DOUBT_LINES - 1);
  return { shown, more: doubts.length - shown.length };
}
