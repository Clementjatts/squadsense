// Checks for the Planner's Season top scorers ranking in lib/topScorers.ts.
// Run with: npm test

import { hasSeasonPoints, pointsPerMillion, rankScorers } from "../lib/topScorers.ts";
import type { Player, Position } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// A player with only the fields the ranking reads filled in.
const player = (id: number, position: Position, seasonPoints: number | undefined, price: number, windowXp = 0): Player => ({
  id, name: `P${id}`, team: "ARS", teamId: 1, position, price, sellingPrice: price, ownership: 0, chance: null, news: "",
  yellowCards: 0, netTransfersToday: 0, xp: {}, windowXp, form: [], setPieces: { penalties: null, corners: null, freeKicks: null },
  fplXp: null, seasonPoints,
});

const players = [
  player(1, "MID", 90, 130, 30),
  player(2, "FWD", 70, 70, 35),
  player(3, "DEF", 70, 50, 20),
  player(4, "GK", 60, 45, 22),
  player(5, "MID", 20, 45, 10),
];

const byPoints = rankScorers(players, "ALL", "points");
check("most season points first", byPoints[0].player.id === 1);
check("ranks count from 1", byPoints.map((row) => row.rank).join() === "1,2,3,4,5");
check("a points tie goes to the cheaper player", byPoints[1].player.id === 3 && byPoints[2].player.id === 2);
check("the position filter keeps only that position", rankScorers(players, "MID", "points").map((row) => row.player.id).join() === "1,5");
check("points per £m uses tenths of a million", pointsPerMillion(players[2]) === 14);
check("sorting by value puts the best points per £m first", rankScorers(players, "ALL", "value")[0].player.id === 3);
check("sorting by xP uses the plan window's xP", rankScorers(players, "ALL", "xp")[0].player.id === 2);
check("a snapshot without season points is spotted", !hasSeasonPoints([player(9, "MID", undefined, 50)]) && hasSeasonPoints(players));
