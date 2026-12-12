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
  kickoff: string | null; // UTC, from FPL's fixtures
}

// From the keeper outwards, the way each side lines up from its own goal.
const LINE_ORDER: Position[] = ["GK", "DEF", "MID", "FWD"];

// The coming gameweek's matches in kick-off order, home side first. A double
// gameweek gives two matches. A club the predictions don't cover is skipped.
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
      matches.push({ key: `${home.teamId}-${away.teamId}-${index}`, home, away, kickoff: match.kickoff ?? null });
    });
  }
  // Matches without a time yet go last; the sort keeps the ticker's order for equal times.
  return matches.sort((a, b) => (a.kickoff ?? "~").localeCompare(b.kickoff ?? "~"));
}

// How many of your players are in a match: elevens, benches and doubts of both sides.
export function myPlayerCount(match: MatchLineup): number {
  const everyone = [match.home, match.away].flatMap((club) => [...club.starters, ...club.bench, ...club.doubts]);
  return new Set(everyone.filter((player) => player.mine).map((player) => player.id)).size;
}

// One of your players in a match: his club, whether he's in the likely
// eleven, closest to starting or a doubt, and his chance of 60+ minutes.
export interface MyMatchPlayer {
  id: number;
  name: string;
  position: Position;
  clubCode: string;
  role: "Starts" | "Bench" | "Doubt";
  start: number;
}

// Your players in a match, likeliest to play first.
export function myPlayersIn(match: MatchLineup): MyMatchPlayer[] {
  const found: MyMatchPlayer[] = [];
  for (const club of [match.home, match.away]) {
    const groups = [["Starts", club.starters], ["Bench", club.bench], ["Doubt", club.doubts]] as const;
    for (const [role, players] of groups) {
      for (const player of players) {
        if (player.mine && !found.some((other) => other.id === player.id)) {
          found.push({ id: player.id, name: player.name, position: player.position, clubCode: club.shortName, role, start: player.start });
        }
      }
    }
  }
  return found.sort((a, b) => b.start - a.start);
}

// The match the page opens on: the first with one of your players, else the first.
export function openingMatchKey(matches: MatchLineup[]): string | null {
  return (matches.find((match) => myPlayerCount(match) > 0) ?? matches[0])?.key ?? null;
}

// A kick-off in UK time: "Sat 12:30", or "Saturday 12:30" in the long form.
export function formatKickoff(kickoff: string | null | undefined, form: "short" | "long" = "short"): string {
  if (!kickoff) return "Time to be set";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", weekday: form, hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(kickoff));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("weekday")} ${part("hour")}:${part("minute")}`;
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
