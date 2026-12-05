// Checks what the Transfer Planner opens with (lib/drafts.ts). With no
// changes of your own it shows the newest five-week plan, so a Free Hit
// week shows the plan's one-week squad and a Wildcard week shows the plan's
// new squad, and it moves on when the plan changes. A draft you changed
// yourself opens as you left it, with a note when the plan has changed.
// Run with: npm test

import { readFileSync } from "node:fs";
import {
  DRAFT_VERSION, draftSaveProblem, isPlanCopy, newerPlan, openingDraft, planChangedSince, planKey, planWildcardMoves, recommendedDraft, type PlannerDraft,
} from "../lib/drafts.ts";
import { simulatePlan } from "../lib/planning.ts";
import type { Snapshot, SolverWeek } from "../lib/types.ts";

const snapshot: Snapshot = JSON.parse(readFileSync(new URL("../data/sample-snapshot.json", import.meta.url), "utf8"));
const plan = snapshot.solverPlan!;

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const emptyDraft: PlannerDraft = { moves: [], chips: {}, captains: {}, lineups: {}, version: DRAFT_VERSION };

// The same snapshot with its plan's weeks replaced, as after a sync that changed the plan.
const withPlanWeeks = (weeks: SolverWeek[]): Snapshot => ({ ...snapshot, solverPlan: { ...plan, weeks } });

// The sample plan plays Free Hit in one week and makes moves in others.
const freeHitWeek = plan.weeks.find((week) => week.chip === "freehit")!;
const planMoves = plan.weeks.flatMap((week) => week.moves.map((move) => ({ week: week.gameweek, outId: move.out, inId: move.in })));
const recommended = recommendedDraft(snapshot);

// An older plan: Triple Captain moved to GW15 and no GW14 moves, so it differs from today's.
const olderSnapshot = withPlanWeeks(
  plan.weeks.map((week) => (week.gameweek === 13 ? { ...week, chip: null } : week.gameweek === 14 ? { ...week, moves: [] } : week.gameweek === 15 ? { ...week, chip: "3xc" } : week)),
);
const olderCopy = recommendedDraft(olderSnapshot);

check("the recommended draft has every move in the plan", same(recommended.moves, planMoves));
const planChips = plan.weeks.filter((week) => week.chip).map((week) => [week.gameweek, week.chip]);
check("the recommended draft has the plan's chips, Free Hit included",
  recommended.chips[freeHitWeek.gameweek] === "freehit" && planChips.every(([gameweek, chip]) => recommended.chips[gameweek as number] === chip));
check("the recommended draft records which plan it came from", recommended.planKey === planKey(snapshot));
check("a snapshot with no plan gives an empty draft", same(recommendedDraft({ ...snapshot, solverPlan: null }), emptyDraft));
check("the older plan really is different", planKey(olderSnapshot) !== planKey(snapshot));

check("with no saved draft the Planner opens on the plan", same(openingDraft(null, snapshot), recommended));
check("an empty saved draft opens on the plan", same(openingDraft(emptyDraft, snapshot), recommended));

// The bug from 29 November: an unchanged copy of an older plan must open on today's plan.
check("an unchanged copy of the plan is a plan copy", isPlanCopy(recommended, snapshot));
check("an unchanged copy of an older plan is still a plan copy", isPlanCopy(olderCopy, snapshot));
check("an unchanged copy of an older plan opens on today's plan", same(openingDraft(olderCopy, snapshot), recommended));
check("drafts saved with followsPlan before plan keys existed open on today's plan", same(openingDraft({ ...olderCopy, planKey: undefined, followsPlan: true }, snapshot), recommended));

// The second bug from 29 November: a page opened before the fix kept saving
// the old plan copy with no marks at all, which read as a draft of your own.
const oldPageDraft: PlannerDraft = { moves: olderCopy.moves, chips: olderCopy.chips, captains: {}, lineups: {} };
check("a draft saved by a page from before drafts had a version opens on today's plan", same(openingDraft(oldPageDraft, snapshot), recommended));
check("the drafts route refuses a save from an out-of-date page", draftSaveProblem(oldPageDraft) === "This page is out of date. Reload it to keep planning.");
check("the drafts route accepts a save from today's Planner", draftSaveProblem(recommended) === null && draftSaveProblem({ ...oldPageDraft, version: DRAFT_VERSION }) === null);

// A plan that changes while the page is open replaces an unchanged copy, and nothing else.
check("a newer plan replaces an unchanged copy of the old one", same(newerPlan(olderCopy, snapshot), recommended));
check("an unchanged copy of today's plan has nothing newer", newerPlan(recommended, snapshot) === null);

// Your own change on top of the older plan: kept, with a note that the plan has changed.
const ownChange: PlannerDraft = { ...olderCopy, captains: { 13: planMoves[0].inId } };
check("a change of your own is not a plan copy", !isPlanCopy(ownChange, snapshot));
check("a draft with your own change opens as you left it", same(openingDraft(ownChange, snapshot).captains, ownChange.captains));
check("a newer plan never replaces your own changes", newerPlan(ownChange, snapshot) === null);
check("your own changes on an older plan get the 'plan changed' note", planChangedSince(ownChange, snapshot));
check("your own changes on today's plan get no note", !planChangedSince({ ...recommended, captains: { 13: planMoves[0].inId } }, snapshot));

// A draft you built yourself, never from the plan: kept, and no note.
const ownMove = { week: 13, outId: planMoves[0].outId, inId: planMoves[0].inId };
const ownDraft: PlannerDraft = { moves: [ownMove], chips: {}, captains: {}, lineups: {}, version: DRAFT_VERSION };
check("a draft built from scratch opens as you left it", same(openingDraft(ownDraft, snapshot).moves, [ownMove]));
check("a draft built from scratch gets no 'plan changed' note", !planChangedSince(ownDraft, snapshot));

// On the plan, the Free Hit week plays the one-week squad and the weeks around it play yours.
// The week next to it is the week after, or the week before when Free Hit is the plan's last week.
const plans = simulatePlan(snapshot, recommended.moves, recommended.chips, plan.freeHitSquads);
const freeHitPlan = plans.find((week) => week.week === freeHitWeek.gameweek)!;
const nextDoor = plans.find((week) => week.week === freeHitWeek.gameweek + 1) ?? plans.find((week) => week.week === freeHitWeek.gameweek - 1)!;
const onPitch = [...freeHitPlan.starters, ...freeHitPlan.bench];
check("the Free Hit week's pitch shows the one-week squad", same([...onPitch].sort(), [...freeHitWeek.freeHitSquad!].sort()));
check("the week next to a Free Hit shows your own squad", [...nextDoor.starters, ...nextDoor.bench].every((id) => nextDoor.squad.includes(id)) && !same([...nextDoor.squad].sort(), [...freeHitWeek.freeHitSquad!].sort()));

// A plan with a Wildcard in GW15: picking Wildcard that week loads the plan's Wildcard transfers.
const wildcardOut = snapshot.squad.slice(0, 2);
const wildcardIn = Object.values(snapshot.players).filter((player) => !snapshot.squad.includes(player.id)).slice(0, 2).map((player) => player.id);
const wildcardSnapshot = withPlanWeeks(
  plan.weeks.map((week) => (week.gameweek === 15 ? { ...week, chip: "wildcard", moves: wildcardOut.map((out, index) => ({ out, in: wildcardIn[index], value: 1 })) } : week)),
);
check(
  "picking Wildcard in the plan's Wildcard week gives the plan's transfers",
  same(planWildcardMoves(wildcardSnapshot, 15), wildcardOut.map((outId, index) => ({ week: 15, outId, inId: wildcardIn[index] }))),
);
check("picking Wildcard in another week gives no transfers to load", planWildcardMoves(wildcardSnapshot, 16) === null);
check("the plan's Wildcard week opens with the new squad", same(recommendedDraft(wildcardSnapshot).moves.filter((move) => move.week === 15).map((move) => move.inId), wildcardIn));

// The bug from 5 December: once a deadline passes, the Planner drops the
// finished week from its copy of the plan and saves it. That trimmed copy
// no longer matched its plan's mark word for word, so it read as a draft of
// your own and the Planner stayed on the old plan (a 7-move Wildcard after
// the plan had moved on to a 14-move one).
const nextWeeks = snapshot.weeks.slice(1);
const nextSnapshot: Snapshot = {
  ...snapshot,
  gameweek: nextWeeks[0],
  weeks: nextWeeks,
  solverPlan: { ...plan, weeks: plan.weeks.slice(1).map((week, index) => (index === 0 ? { ...week, moves: [], chip: null } : week)) },
};
const trimmedCopy: PlannerDraft = {
  ...recommended,
  moves: recommended.moves.filter((move) => move.week !== snapshot.weeks[0]),
  chips: Object.fromEntries(Object.entries(recommended.chips).filter(([week]) => Number(week) !== snapshot.weeks[0])),
};
check("the next week's plan really is different", planKey(nextSnapshot) !== planKey(snapshot) && !same(recommendedDraft(nextSnapshot).moves, trimmedCopy.moves));
check("a copy with a finished week dropped is still a plan copy", isPlanCopy(trimmedCopy, nextSnapshot));
check("a copy with a finished week dropped opens on the newest plan", same(openingDraft(trimmedCopy, nextSnapshot), recommendedDraft(nextSnapshot)));
check("a copy with a finished week dropped moves on to the newest plan", same(newerPlan(trimmedCopy, nextSnapshot), recommendedDraft(nextSnapshot)));
check("a copy with a finished week dropped gets no 'plan changed' note", !planChangedSince(trimmedCopy, nextSnapshot));

// Supabase hands a saved draft back with each move's fields reordered
// ({inId, week, outId}), which used to make every saved copy of the plan
// read as a draft of your own.
const reordered = { ...recommended, moves: recommended.moves.map((move) => ({ inId: move.inId, week: move.week, outId: move.outId })) } as PlannerDraft;
check("a plan copy read back from Supabase is still a plan copy", isPlanCopy(reordered, snapshot));
check("a plan copy read back from Supabase opens on the plan", same(openingDraft(reordered, snapshot), recommended));
