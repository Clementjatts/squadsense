// Checks for the Planner's squad sheet in lib/weekMoves.ts.
// Run with: npm test

import { squadSheet } from "../lib/weekMoves.ts";
import type { Player, Position } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// A player with only the fields the sheet reads filled in.
const player = (id: number, position: Position, windowXp: number): Player => ({
  id, name: `P${id}`, team: "ARS", teamId: 1, position, price: 50, sellingPrice: 50, ownership: 0, chance: null, news: "",
  yellowCards: 0, netTransfersToday: 0, xp: {}, windowXp, form: [], setPieces: { penalties: null, corners: null, freeKicks: null },
  fplXp: null,
});

const players: Record<string, Player> = Object.fromEntries(
  [player(1, "DEF", 10), player(2, "DEF", 14), player(3, "DEF", 9), player(4, "DEF", 20), player(5, "FWD", 15), player(6, "FWD", 18), player(7, "GK", 8), player(8, "MID", 12)]
    .map((entry) => [String(entry.id), entry]),
);

// The squad after the moves: 2, 4 and 6 came in for 1, 3 and 5.
const sheet = squadSheet([6, 8, 2, 4, 7], [{ outId: 5, inId: 6 }, { outId: 1, inId: 2 }, { outId: 3, inId: 4 }], players);
check("changes in squad order", sheet.changes.map((change) => change.position).join() === "DEF,DEF,FWD");
check("biggest gain first within a position", sheet.changes[0].inId === 4 && sheet.changes[0].gain === 11);
check("gain is the xP difference", sheet.changes[2].gain === 3);
check("kept players leave out the incoming ones, keeper first", sheet.kept.join() === "7,8");
check("changes and kept add up to the squad", sheet.changes.length + sheet.kept.length === 5);
check("a move with an unknown player is left out", squadSheet([1], [{ outId: 1, inId: 99 }], players).changes.length === 0);
check("no moves keeps the whole squad", squadSheet([5, 1, 7], [], players).kept.join() === "7,1,5");
