// Checks the Review page's verdicts (lib/reviewChecks.ts): the captain
// against the most-captained player, this week's transfers after hits, and
// the model check's bands.
// Run with: npm test

import { captainVerdict, transferVerdict, bandGap } from "../lib/reviewChecks.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const team = {
  chip: null,
  transferCost: 4,
  captain: { playerId: 1, points: 5 },
  modelCaptain: { playerId: 2, points: 12 },
  transfers: [
    { gameweek: 13, in: 7, out: 8, weekNet: 6, sinceNet: 6, weeks: 1, freeHit: false },
    { gameweek: 13, in: 9, out: 10, weekNet: -1, sinceNet: -1, weeks: 1, freeHit: false },
    { gameweek: 12, in: 11, out: 12, weekNet: 3, sinceNet: 9, weeks: 2, freeHit: false },
  ],
};

const behind = captainVerdict(team, { playerId: 3, points: 9 });
check("a captain behind the most-captained player loses the gap once", behind.gap === -4);
check("the model's pick is named with his points", behind.modelPick?.points === 12);
const triple = captainVerdict({ ...team, chip: "3xc" }, { playerId: 3, points: 9 });
check("Triple Captain doubles the gap", triple.gap === -8);
const same = captainVerdict(team, { playerId: 1, points: 5 });
check("captaining the most-captained player is level", same.gap === 0 && same.sameAsField);
check("no most-captained player means no gap", captainVerdict(team, null).gap === null);

const transfers = transferVerdict(team, 13);
check("only this week's transfers are counted", transfers.moves.length === 2);
check("their net is after hits", transfers.net === 1);
check("a week without transfers or hits is level", transferVerdict({ ...team, transferCost: 0, transfers: [] }, 13).net === 0);

check("a band the model over-rates shows a negative gap", bandGap({ label: "4-6", count: 50, xp: 4.8, points: 3.6 }) === -1.2);
check("an empty band has no gap", bandGap({ label: "6+", count: 0, xp: 0, points: 0 }) === null);
