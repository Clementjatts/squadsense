// Checks lib/matchLineups.ts, which pairs the coming gameweek's matches
// with both clubs' predicted elevens for the Fixtures page, splits an
// eleven into lines from the keeper forwards, rates how firm a start
// chance is and fits the doubts into a fixed number of lines.
// Run with: npm test

import { certainty, doubtSlots, matchLines, matchesToShow, nextMatches } from "../lib/matchLineups.ts";
import type { ClubLineup, FixtureTicker, TickerTeam } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const entry = (id: number, position: "GK" | "DEF" | "MID" | "FWD", mine = false) =>
  ({ id, name: `P${id}`, position, start: 0.9, sub: 0.05, news: "", mine });

const club = (teamId: number, shortName: string, mine = false): ClubLineup => ({
  teamId, name: `${shortName} FC`, shortName, formation: "4-4-2", settled: 0.8,
  starters: [entry(teamId * 100, "GK"), entry(teamId * 100 + 1, "DEF", mine), entry(teamId * 100 + 2, "MID"), entry(teamId * 100 + 3, "FWD")],
  bench: [], doubts: [],
});

const team = (id: number, matches: { opponent: string; isHome: boolean }[]): TickerTeam => ({
  id, name: `T${id}`, scores: { attack: {}, defence: {} },
  matches: { "15": matches.map((match) => ({ ...match, attackDifficulty: 3, defenceDifficulty: 3 })) },
});

const ticker: FixtureTicker = {
  weeks: [15, 16], windows: [3],
  teams: [
    team(1, [{ opponent: "BBB", isHome: true }]),
    team(2, [{ opponent: "AAA", isHome: false }]),
    // A double gameweek: CCC and DDD meet twice, once at each ground.
    team(3, [{ opponent: "DDD", isHome: true }, { opponent: "DDD", isHome: false }]),
    team(4, [{ opponent: "CCC", isHome: false }, { opponent: "CCC", isHome: true }]),
    team(5, []),
  ],
};
const clubs = [club(1, "AAA"), club(2, "BBB", true), club(3, "CCC"), club(4, "DDD"), club(5, "EEE")];

const matches = nextMatches(ticker, clubs);
check("one match per home fixture", matches.length === 3);
check("home side comes first", matches[0].home.shortName === "AAA" && matches[0].away.shortName === "BBB");
check("a double gives two matches", matches.filter((match) => match.home.shortName === "CCC" || match.away.shortName === "CCC").length === 2);
check("each match has its own key", new Set(matches.map((match) => match.key)).size === 3);
check("a club with a blank has no match", !matches.some((match) => match.home.shortName === "EEE" || match.away.shortName === "EEE"));
check("a club missing from the predictions is skipped", nextMatches(ticker, clubs.slice(1)).length === 2);
check("no predictions gives no matches", nextMatches(ticker, []).length === 0);

check("my matches keeps only clubs with my players", matchesToShow(matches, "mine").map((match) => match.key).join() === matches[0].key);
check("all matches keeps every match", matchesToShow(matches, "all").length === 3);

const lines = matchLines(club(1, "AAA"));
check("lines run keeper, defence, midfield, attack", lines.map((line) => line.position).join() === "GK,DEF,MID,FWD");
check("each line keeps its players", lines.map((line) => line.players.length).join() === "1,1,1,1");

check("80% and over is sure", certainty(0.8) === "sure");
check("60% to 80% is likely", certainty(0.65) === "likely");
check("under 60% is a guess", certainty(0.4) === "guess");

const doubt = (id: number) => ({ id, name: `D${id}`, position: "MID" as const, start: 0.4, fitStart: 0.9, news: "Knock", mine: false });
const two = doubtSlots([doubt(1), doubt(2)]);
check("two doubts fill both lines", two.shown.length === 2 && two.more === 0);
const four = doubtSlots([doubt(1), doubt(2), doubt(3), doubt(4)]);
check("more doubts than lines keep one line for the count", four.shown.length === 1 && four.more === 3);
check("no doubts leaves both lines empty", doubtSlots([]).shown.length === 0);
