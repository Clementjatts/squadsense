// Checks that the Dashboard shows the plan the Planner shows (lib/plannedWeek.ts):
// the same eleven, captain, moves and chip for the coming week, from the
// newest plan when nothing of your own is saved and from your draft when it is.
// Run with: npm test

import { readFileSync } from "node:fs";
import { DRAFT_VERSION, recommendedDraft, type PlannerDraft } from "../lib/drafts.ts";
import { plannedWeeks } from "../lib/plannedWeek.ts";
import type { Snapshot } from "../lib/types.ts";

const snapshot: Snapshot = JSON.parse(readFileSync(new URL("../data/sample-snapshot.json", import.meta.url), "utf8"));
const plan = snapshot.solverPlan!;
const first = plan.weeks[0];

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const fromPlan = plannedWeeks(snapshot, null);
const week = fromPlan.weeks[0];
const playing = first.freeHitSquad ?? first.squad;
check("with nothing saved the Dashboard follows the newest plan", same(fromPlan.draft, recommendedDraft(snapshot)) && !fromPlan.yourOwn);
check("the pitch shows the squad the plan plays this week", same([...week.starters, ...week.bench].sort(), [...playing].sort()));
check("the captain is the plan's captain", week.captain === first.captain);
check("the coming week's moves are the plan's", same(fromPlan.firstWeekMoves.map((move) => [move.outId, move.inId]), first.moves.map((move) => [move.out, move.in])));
check("the chip is the plan's", week.chip === first.chip);

// Your own captain in the Planner shows on the Dashboard too.
const otherStarter = week.starters.find((id) => id !== week.captain)!;
const own: PlannerDraft = { ...recommendedDraft(snapshot), captains: { [first.gameweek]: otherStarter }, version: DRAFT_VERSION };
const fromDraft = plannedWeeks(snapshot, own);
check("a captain you picked in the Planner is the Dashboard's captain", fromDraft.weeks[0].captain === otherStarter && fromDraft.yourOwn);
