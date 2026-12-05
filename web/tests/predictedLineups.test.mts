// Checks lib/predictedLineups.ts, which arranges each club's predicted
// eleven for the Lineups page: rows from forwards down to the keeper,
// filtering and sorting clubs, and the label for the next match.
// Run with: npm test

import { certainty, clubsToShow, doubtSlots, nextMatchLabel, positionRows } from "../lib/predictedLineups.ts";
import type { ClubLineup, FixtureTicker } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const entry = (id: number, position: "GK" | "DEF" | "MID" | "FWD", start: number, mine = false) =>
  ({ id, name: `P${id}`, position, start, sub: 0.05, news: "", mine });

const club = (teamId: number, name: string, settled: number, mine = false): ClubLineup => ({
  teamId, name, shortName: name.slice(0, 3).toUpperCase(), formation: "4-3-3", settled,
  starters: [entry(1, "GK", 0.95), entry(2, "DEF", 0.9), entry(3, "DEF", 0.9), entry(4, "DEF", 0.8), entry(5, "DEF", 0.7),
    entry(6, "MID", 0.9), entry(7, "MID", 0.6, mine), entry(8, "MID", 0.5), entry(9, "FWD", 0.95), entry(10, "FWD", 0.4), entry(11, "FWD", 0.3)],
  bench: [], doubts: [],
});

const rows = positionRows(club(1, "Arsenal", 0.8));
check("rows run forwards, midfield, defence, keeper", rows.map((row) => row.position).join() === "FWD,MID,DEF,GK");
check("each row keeps its players", rows.map((row) => row.players.length).join() === "3,3,4,1");

const clubs = [club(1, "Chelsea", 0.7), club(2, "Arsenal", 0.9, true), club(3, "Burnley", 0.6)];
check("clubs sort by name", clubsToShow(clubs, "all", "name").map((item) => item.name).join() === "Arsenal,Burnley,Chelsea");
check("most settled first", clubsToShow(clubs, "all", "settled").map((item) => item.name).join() === "Arsenal,Chelsea,Burnley");
check("my clubs only keeps clubs with one of my players", clubsToShow(clubs, "mine", "name").map((item) => item.name).join() === "Arsenal");

check("80% and over is sure", certainty(0.8) === "sure");
check("60% to 80% is likely", certainty(0.65) === "likely");
check("under 60% is a guess", certainty(0.4) === "guess");

const match = (opponent: string, isHome: boolean) => ({ opponent, isHome, attackDifficulty: 3, defenceDifficulty: 3 });
const ticker: FixtureTicker = {
  weeks: [14], windows: [3],
  teams: [
    { id: 1, name: "ARS", matches: { "14": [match("CHE", true)] }, scores: { attack: {}, defence: {} } },
    { id: 2, name: "BUR", matches: { "14": [match("MCI", false), match("LIV", true)] }, scores: { attack: {}, defence: {} } },
    { id: 3, name: "CHE", matches: { "14": [] }, scores: { attack: {}, defence: {} } },
  ],
};
check("one match reads opponent and venue", nextMatchLabel(ticker, 1) === "CHE (H)");
check("a double lists both", nextMatchLabel(ticker, 2) === "MCI (A), LIV (H)");
check("a blank says so", nextMatchLabel(ticker, 3) === "No match");

const doubt = (id: number) => ({ id, name: `D${id}`, position: "MID" as const, start: 0.4, fitStart: 0.9, news: "Knock", mine: false });
const two = doubtSlots([doubt(1), doubt(2)]);
check("two doubts fill both lines", two.shown.length === 2 && two.more === 0);
const four = doubtSlots([doubt(1), doubt(2), doubt(3), doubt(4)]);
check("more doubts than lines keep one line for the count", four.shown.length === 1 && four.more === 3);
check("no doubts leaves both lines empty", doubtSlots([]).shown.length === 0);
