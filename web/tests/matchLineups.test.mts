// Checks lib/matchLineups.ts, which pairs the coming gameweek's matches
// with both clubs' predicted elevens for the Fixtures page, splits an
// eleven into lines from the keeper forwards, rates how firm a start
// chance is and fits the doubts into a fixed number of lines.
// Run with: npm test

import { certainty, doubtSlots, formatKickoff, matchLines, matchesToShow, myPlayerCount, myPlayersIn, nextMatches, openingMatchKey } from "../lib/matchLineups.ts";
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

const team = (id: number, matches: { opponent: string; isHome: boolean; kickoff?: string }[]): TickerTeam => ({
  id, name: `T${id}`, scores: { attack: {}, defence: {} },
  matches: { "15": matches.map((match) => ({ ...match, attackDifficulty: 3, defenceDifficulty: 3 })) },
});

const ticker: FixtureTicker = {
  weeks: [15, 16], windows: [3],
  teams: [
    // AAA v BBB kicks off last, so it should come after the CCC v DDD matches.
    team(1, [{ opponent: "BBB", isHome: true, kickoff: "2026-12-14T20:00:00Z" }]),
    team(2, [{ opponent: "AAA", isHome: false, kickoff: "2026-12-14T20:00:00Z" }]),
    // A double gameweek: CCC and DDD meet twice, once at each ground.
    team(3, [{ opponent: "DDD", isHome: true, kickoff: "2026-12-13T12:30:00Z" }, { opponent: "DDD", isHome: false, kickoff: "2026-12-13T15:00:00Z" }]),
    team(4, [{ opponent: "CCC", isHome: false, kickoff: "2026-12-13T12:30:00Z" }, { opponent: "CCC", isHome: true, kickoff: "2026-12-13T15:00:00Z" }]),
    team(5, []),
  ],
};
const clubs = [club(1, "AAA"), club(2, "BBB", true), club(3, "CCC"), club(4, "DDD"), club(5, "EEE")];

const matches = nextMatches(ticker, clubs);
check("one match per home fixture", matches.length === 3);
check("matches run in kick-off order", matches.map((match) => match.home.shortName).join() === "CCC,DDD,AAA");
const aaa = matches[2];
check("home side comes first", aaa.home.shortName === "AAA" && aaa.away.shortName === "BBB");
check("a match keeps its kick-off", aaa.kickoff === "2026-12-14T20:00:00Z");
check("a double gives two matches", matches.filter((match) => match.home.shortName === "CCC" || match.away.shortName === "CCC").length === 2);
check("each match has its own key", new Set(matches.map((match) => match.key)).size === 3);
check("a club with a blank has no match", !matches.some((match) => match.home.shortName === "EEE" || match.away.shortName === "EEE"));
check("a club missing from the predictions is skipped", nextMatches(ticker, clubs.slice(1)).length === 2);
check("no predictions gives no matches", nextMatches(ticker, []).length === 0);

check("my matches keeps only clubs with my players", matchesToShow(matches, "mine").map((match) => match.key).join() === aaa.key);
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

check("my players counts each of mine once across both sides", myPlayerCount(aaa) === 1);
const both = { ...aaa, away: { ...aaa.away, bench: [entry(999, "MID", true)], doubts: [{ ...doubt(998), mine: true }] } };
check("my players adds bench and doubts", myPlayerCount(both) === 3);
check("no players of mine gives 0", myPlayerCount(matches[0]) === 0);

check("the page opens on the first match with my players", openingMatchKey(matches) === aaa.key);
check("without my players it opens on the first match", openingMatchKey(matches.slice(0, 2)) === matches[0].key);
check("no matches opens nothing", openingMatchKey([]) === null);

// 13 December 2026 at 12:30 UTC is 12:30 in the UK (GMT); 14 June would be 13:30 (BST).
check("kick-off reads as UK day and time", formatKickoff("2026-12-13T12:30:00Z") === "Sun 12:30");
check("the long form names the whole day", formatKickoff("2026-12-13T12:30:00Z", "long") === "Sunday 12:30");
check("summer kick-offs use UK summer time", formatKickoff("2026-06-14T12:30:00Z") === "Sun 13:30");
check("no kick-off yet says so", formatKickoff(null) === "Time to be set");

const mineIn = myPlayersIn(both);
check("my players in a match lists each with his role", mineIn.map((player) => player.role).join() === "Starts,Bench,Doubt");
check("my players are sorted likeliest first", mineIn[0].start >= mineIn[1].start && mineIn[1].start >= mineIn[2].start);
check("each of my players carries his club", mineIn.every((player) => player.clubCode === "BBB"));
