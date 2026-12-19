// The plan as the Transfer Planner shows it, for every other page. The
// Planner is what Clement follows, so the Deadline room reads its moves,
// captain, lineup and chip from here instead of working them out again.
// Both run openingDraft and simulatePlan on the same inputs, so they can't
// disagree.

import { isPlanCopy, openingDraft, type PlannerDraft } from "./drafts.ts";
import { simulatePlan, type FreeHitSquads, type PlannedMove, type WeekPlan } from "./planning.ts";
import type { Snapshot } from "./types";

export interface PlannedWeeks {
  draft: PlannerDraft; // what the Planner opens with: the newest plan, or your own changes
  weeks: WeekPlan[]; // one entry per gameweek in the planning window
  firstWeekMoves: PlannedMove[]; // the coming week's transfers
  yourOwn: boolean; // true when the draft has changes of your own, so it isn't the plan as made
}

/** The one-week Free Hit squads the plan built, by gameweek, for the Planner's chip picker and the Dashboard. */
export function freeHitSquadsFrom(snapshot: Snapshot): FreeHitSquads {
  const squads: FreeHitSquads = {};
  for (const [week, squad] of Object.entries(snapshot.solverPlan?.freeHitSquads ?? {})) squads[Number(week)] = squad;
  for (const week of snapshot.solverPlan?.weeks ?? []) if (week.freeHitSquad) squads[week.gameweek] = week.freeHitSquad;
  return squads;
}

/**
 * Replays what the Planner would open with. `saved` is your saved
 * "current" draft, or null when there is none or it couldn't be read; the
 * Planner then shows the newest five-week plan, and so does this.
 */
export function plannedWeeks(snapshot: Snapshot, saved: PlannerDraft | null): PlannedWeeks {
  const draft = openingDraft(saved, snapshot);
  const weeks = simulatePlan(snapshot, draft.moves, draft.chips, freeHitSquadsFrom(snapshot), draft.captains, draft.lineups);
  return {
    draft,
    weeks,
    firstWeekMoves: draft.moves.filter((move) => move.week === snapshot.weeks[0]),
    yourOwn: Boolean(snapshot.solverPlan) && !isPlanCopy(draft, snapshot),
  };
}
