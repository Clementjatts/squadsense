// Reads your saved Planner draft on the server, so pages other than the
// Planner can show the same plan (lib/plannedWeek.ts). Server only, since
// it uses the Supabase server key.

import "server-only";
import { serverDatabase } from "./accounts";
import { currentTeam } from "./currentTeam";
import { CURRENT_DRAFT, type PlannerDraft } from "./drafts";

export interface SavedDraftResult {
  draft: PlannerDraft | null; // null when nothing is saved or it couldn't be read
  error: string | null; // why it couldn't be read, for the page to show
}

/**
 * The signed-in team's "current" Planner draft. Without Supabase (the
 * local copy) drafts live in the browser, so there's nothing to read and
 * the page follows the newest plan, as the Planner does with no draft.
 */
export async function loadSavedDraft(): Promise<SavedDraftResult> {
  const db = serverDatabase();
  if (!db) return { draft: null, error: null };
  const { teamId } = await currentTeam();
  const { data, error } = await db.from("planner_drafts").select("draft").eq("team_id", teamId).eq("name", CURRENT_DRAFT).maybeSingle();
  if (error) {
    console.error(`Couldn't load the Planner draft: ${error.message}`);
    return { draft: null, error: "Couldn't read your Planner draft, so this shows the newest plan." };
  }
  return { draft: (data?.draft as PlannerDraft | undefined) ?? null, error: null };
}
