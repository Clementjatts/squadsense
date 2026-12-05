// Checks for the Planner's transfer card grouping in lib/weekMoves.ts.
// Run with: npm test

import { groupMovesByPosition } from "../lib/weekMoves.ts";
import type { Player, Position } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// A player with only the fields the grouping reads filled in.
const player = (id: number, position: Position, windowXp: number): Player => ({
  id, name: `P${id}`, team: "ARS", teamId: 1, position, price: 50, sellingPrice: 50, ownership: 0, chance: null, news: "",
  yellowCards: 0, netTransfersToday: 0, xp: {}, windowXp, form: [], setPieces: { penalties: null, corners: null, freeKicks: null },
  fplXp: null,
});

const players: Record<string, Player> = Object.fromEntries(
  [player(1, "DEF", 10), player(2, "DEF", 14), player(3, "DEF", 9), player(4, "DEF", 20), player(5, "FWD", 15), player(6, "FWD", 18)]
    .map((entry) => [String(entry.id), entry]),
);

const groups = groupMovesByPosition(
  [{ outId: 1, inId: 2 }, { outId: 3, inId: 4 }, { outId: 5, inId: 6 }],
  players,
);
check("always four groups in squad order", groups.map((group) => group.position).join() === "GK,DEF,MID,FWD");
check("a position with no moves keeps an empty group", groups[0].moves.length === 0 && groups[2].moves.length === 0);
check("moves land in their position", groups[1].moves.length === 2 && groups[3].moves.length === 1);
check("biggest gain first", groups[1].moves[0].inId === 4 && groups[1].moves[0].gain === 11);
check("gain is the xP difference", groups[3].moves[0].gain === 3);
check("a move with an unknown player is left out", groupMovesByPosition([{ outId: 1, inId: 99 }], players).every((group) => group.moves.length === 0));
check("no moves gives four empty groups", groupMovesByPosition([], players).every((group) => group.moves.length === 0));
