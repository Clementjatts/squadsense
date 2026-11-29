// Checks what the Transfer Planner opens with (lib/drafts.ts). With no
// draft of your own it opens on the five-week plan, so a Free Hit week
// shows the plan's one-week squad and a Wildcard week shows the plan's new
// squad. A draft you changed yourself opens as you left it.
// Run with: npm test

import { readFileSync } from "node:fs";
import { followsPlan, openingDraft, planWildcardMoves, recommendedDraft, type PlannerDraft } from "../lib/drafts.ts";
import { simulatePlan } from "../lib/planning.ts";
import type { Snapshot } from "../lib/types.ts";

const snapshot: Snapshot = JSON.parse(readFileSync(new URL("../data/sample-snapshot.json", import.meta.url), "utf8"));
const plan = snapshot.solverPlan!;

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const emptyDraft: PlannerDraft = { moves: [], chips: {}, captains: {}, lineups: {} };

// The sample plan plays Free Hit in GW16 and makes moves in GW13 and GW14.
const freeHitWeek = plan.weeks.find((week) => week.chip === "freehit")!;
const planMoves = plan.weeks.flatMap((week) => week.moves.map((move) => ({ week: week.gameweek, outId: move.out, inId: move.in })));
const recommended = recommendedDraft(snapshot);

check("the recommended draft has every move in the plan", same(recommended.moves, planMoves));
check("the recommended draft has the plan's chips, Free Hit included", recommended.chips[freeHitWeek.gameweek] === "freehit" && recommended.chips[13] === "3xc");
check("a snapshot with no plan gives an empty draft", same(recommendedDraft({ ...snapshot, solverPlan: null }), emptyDraft));

check("with no saved draft the Planner opens on the plan", same(openingDraft(null, snapshot), recommended));
check("an empty saved draft opens on the plan", same(openingDraft(emptyDraft, snapshot), recommended));

// A draft you changed yourself: one move of your own, no chips.
const ownMove = { week: 13, outId: planMoves[0].outId, inId: planMoves[0].inId };
const ownDraft: PlannerDraft = { moves: [ownMove], chips: {}, captains: {}, lineups: {} };
check("a draft of your own opens as you left it", same(openingDraft(ownDraft, snapshot).moves, [ownMove]));
check("your own draft doesn't follow the plan", !followsPlan(ownDraft, snapshot));
check("the recommended draft follows the plan", followsPlan(recommended, snapshot));

// A saved copy of an older plan (it had no chips) is replaced by today's plan.
const olderPlan: PlannerDraft = { ...ownDraft, followsPlan: true };
check("a saved copy of an older plan opens on today's plan", same(openingDraft(olderPlan, snapshot), recommended));

// On the plan, the Free Hit week plays the one-week squad and the week after goes back to yours.
const plans = simulatePlan(snapshot, recommended.moves, recommended.chips, plan.freeHitSquads);
const freeHitPlan = plans.find((week) => week.week === freeHitWeek.gameweek)!;
const weekAfter = plans.find((week) => week.week === freeHitWeek.gameweek + 1)!;
const onPitch = [...freeHitPlan.starters, ...freeHitPlan.bench];
check("the Free Hit week's pitch shows the one-week squad", same([...onPitch].sort(), [...freeHitWeek.freeHitSquad!].sort()));
check("the week after a Free Hit shows your own squad again", [...weekAfter.starters, ...weekAfter.bench].every((id) => weekAfter.squad.includes(id)) && !same([...weekAfter.squad].sort(), [...freeHitWeek.freeHitSquad!].sort()));

// A plan with a Wildcard in GW15: picking Wildcard that week loads the plan's Wildcard transfers.
const wildcardOut = snapshot.squad.slice(0, 2);
const wildcardIn = Object.values(snapshot.players).filter((player) => !snapshot.squad.includes(player.id)).slice(0, 2).map((player) => player.id);
const wildcardSnapshot: Snapshot = {
  ...snapshot,
  solverPlan: {
    ...plan,
    weeks: plan.weeks.map((week) =>
      week.gameweek === 15 ? { ...week, chip: "wildcard", moves: wildcardOut.map((out, index) => ({ out, in: wildcardIn[index], value: 1 })) } : week,
    ),
  },
};
check(
  "picking Wildcard in the plan's Wildcard week gives the plan's transfers",
  same(planWildcardMoves(wildcardSnapshot, 15), wildcardOut.map((outId, index) => ({ week: 15, outId, inId: wildcardIn[index] }))),
);
check("picking Wildcard in another week gives no transfers to load", planWildcardMoves(wildcardSnapshot, 16) === null);
check("the plan's Wildcard week opens with the new squad", same(recommendedDraft(wildcardSnapshot).moves.filter((move) => move.week === 15).map((move) => move.inId), wildcardIn));
