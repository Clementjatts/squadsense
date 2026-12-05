// Transfer Planner drafts: what you've planned (moves, chips, captains and
// lineups), saved so a reload or another device picks up where you left
// off. Drafts go to Supabase through /api/drafts; when that isn't
// available they're kept in this browser instead, and the Planner says so.
//
// "current" is saved as you plan. Up to MAX_NAMED_DRAFTS more are named
// scenarios, such as "Roll GW12" against "Wildcard GW12", to compare.

import type { LineupChoice, PlannedCaptains, PlannedChips, PlannedLineups, PlannedMove } from "./planning";
import type { Snapshot } from "./types";

export const CURRENT_DRAFT = "current";
export const MAX_NAMED_DRAFTS = 3;
const NAME_LENGTH = 30;
const BROWSER_KEY = "squadsense.plannerDrafts";
// Every draft today's Planner saves carries this. A draft without it came
// from a page opened before 29 November 2026, which can't tell a copy of
// the plan from your own changes.
export const DRAFT_VERSION = 2;
const OUT_OF_DATE = "This page is out of date. Reload it to keep planning.";

export interface PlannerDraft {
  moves: PlannedMove[];
  chips: PlannedChips;
  captains: PlannedCaptains;
  lineups: PlannedLineups;
  // The five-week plan this draft was copied from (planKey), if it was.
  // While the draft still matches it, the Planner follows the newest plan.
  planKey?: string;
  // Older drafts (29 November 2026) marked a plan copy this way instead. Read only.
  followsPlan?: boolean;
  version?: number; // DRAFT_VERSION for drafts saved by today's Planner
}

export interface SavedDraft {
  name: string;
  draft: PlannerDraft;
  updatedAt: string;
}

// Where drafts are being kept right now, and why when it's the browser.
export interface DraftStore {
  where: "shared" | "browser";
  reason: string | null;
}

/** A draft name with spaces trimmed and cut to NAME_LENGTH characters, or "" if nothing is left. */
export function cleanDraftName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, NAME_LENGTH);
}

// Keeps only the entries of a gameweek-keyed record whose week is still being planned.
function keepWeeks<T>(record: Partial<Record<number, T>> | undefined, weeks: number[]): Partial<Record<number, T>> {
  return Object.fromEntries(Object.entries(record ?? {}).filter(([week]) => weeks.includes(Number(week))));
}

/**
 * Fits a saved draft to today's snapshot. Weeks that have passed are
 * dropped, and so are moves naming a player the snapshot doesn't know
 * and moves already marked "Done on FPL" (the sync has made them).
 * The Planner's own rules then report anything that no longer works (a
 * move selling someone you've since sold, for example).
 */
export function draftForSnapshot(draft: Partial<PlannerDraft>, snapshot: Snapshot): PlannerDraft {
  const known = (id: number) => snapshot.players[String(id)] !== undefined;
  // A move marked "Done on FPL" is already in the squad once the sync has run.
  const made = new Set((snapshot.madeMoves ?? []).map((move) => `${move.gameweek}:${move.out}:${move.in}`));
  const alreadyMade = (move: PlannedMove) => made.has(`${move.week}:${move.outId}:${move.inId}`);
  return {
    moves: (draft.moves ?? []).filter((move) => snapshot.weeks.includes(move.week) && known(move.outId) && known(move.inId) && !alreadyMade(move)),
    chips: keepWeeks(draft.chips, snapshot.weeks),
    captains: keepWeeks(draft.captains, snapshot.weeks),
    lineups: keepWeeks<LineupChoice>(draft.lineups, snapshot.weeks),
    planKey: draft.planKey,
    version: draft.version,
  };
}

/** True when a draft has nothing in it, so there's nothing worth restoring. */
export function isEmptyDraft(draft: PlannerDraft): boolean {
  return draft.moves.length === 0 && [draft.chips, draft.captains, draft.lineups].every((record) => Object.values(record).every((value) => value === undefined));
}

// The plan's moves and chips as a draft, before it's stamped with its planKey.
function planMovesAndChips(snapshot: Snapshot): PlannerDraft {
  const weeks = snapshot.solverPlan?.weeks ?? [];
  const chips: PlannedChips = {};
  for (const week of weeks) if (week.chip) chips[week.gameweek] = week.chip;
  return {
    moves: weeks.flatMap((week) => week.moves.map((move) => ({ week: week.gameweek, outId: move.out, inId: move.in }))),
    chips,
    captains: {},
    lineups: {},
    version: DRAFT_VERSION,
  };
}

// The draft's moves, chips, captains and lineups, without empty entries or
// any plan marks, written out the same way every time so two drafts can be
// compared as text. Each move and lineup is rebuilt with its fields in a
// fixed order, because Supabase hands saved drafts back with the fields of
// each object reordered.
function draftKey(draft: PlannerDraft): string {
  const filled = <T>(record: Partial<Record<number, T>>) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
  const moves = draft.moves.map((move) => ({ week: move.week, outId: move.outId, inId: move.inId }));
  const lineups = Object.fromEntries(Object.entries(filled<LineupChoice>(draft.lineups) as Record<string, LineupChoice>).map(([week, choice]) => [
    week, { starters: choice.starters, bench: choice.bench, captain: choice.captain, viceCaptain: choice.viceCaptain },
  ]));
  return JSON.stringify({ moves, chips: filled(draft.chips), captains: filled(draft.captains), lineups });
}

/** A fingerprint of the snapshot's five-week plan, or undefined when there is no plan. */
export function planKey(snapshot: Snapshot): string | undefined {
  return snapshot.solverPlan ? draftKey(planMovesAndChips(snapshot)) : undefined;
}

/**
 * The five-week plan as a Planner draft: every move and every chip, Free
 * Hit and Wildcard included, stamped with the plan it came from. With it
 * loaded, a Free Hit week shows the plan's one-week squad and a Wildcard
 * week shows the squad after the plan's Wildcard transfers. Empty when the
 * snapshot has no plan.
 */
export function recommendedDraft(snapshot: Snapshot): PlannerDraft {
  const key = planKey(snapshot);
  return key === undefined ? planMovesAndChips(snapshot) : { ...planMovesAndChips(snapshot), planKey: key };
}

/**
 * True when the draft is still exactly the plan it was copied from, so
 * nothing in it is yours. It is judged against that plan, not today's: a
 * copy of an older plan is still a copy, and moves on to the newest one.
 * Both are first fitted to the snapshot's weeks, because the Planner drops
 * a finished week from its copy once the deadline passes.
 */
export function isPlanCopy(draft: PlannerDraft, snapshot: Snapshot): boolean {
  if (draft.planKey === undefined) return draft.followsPlan === true;
  const copiedPlan = JSON.parse(draft.planKey) as PlannerDraft;
  return draftKey(draftForSnapshot(draft, snapshot)) === draftKey(draftForSnapshot(copiedPlan, snapshot));
}

/**
 * What the Planner opens with. A draft you changed yourself comes back as
 * you left it (fitted to today's snapshot). Otherwise it opens on the
 * newest five-week plan: when nothing is saved, when the saved draft is
 * empty, when it is an unchanged copy of any plan, and when an old page
 * saved it (no version or plan mark, so it can't be told apart from a copy).
 */
export function openingDraft(saved: PlannerDraft | null, snapshot: Snapshot): PlannerDraft {
  const fitted = saved ? draftForSnapshot(saved, snapshot) : null;
  const yours = saved !== null && (saved.version === DRAFT_VERSION || saved.followsPlan !== undefined) && !isPlanCopy(saved, snapshot);
  if (yours && fitted && !isEmptyDraft(fitted)) return fitted;
  return recommendedDraft(snapshot);
}

/**
 * Why /api/drafts won't save this draft, or null when it can. Only today's
 * Planner may save, so a page left open from before can't put an old plan
 * copy back over your draft.
 */
export function draftSaveProblem(draft: Partial<PlannerDraft>): string | null {
  return draft.version === DRAFT_VERSION ? null : OUT_OF_DATE;
}

/**
 * The newest plan, when the Planner is showing an unchanged copy of an
 * older one (new data arrived while the page was open), or null when
 * there's nothing to switch to. Your own changes are never replaced.
 */
export function newerPlan(current: PlannerDraft, snapshot: Snapshot): PlannerDraft | null {
  if (!isPlanCopy(current, snapshot) || current.planKey === planKey(snapshot)) return null;
  return recommendedDraft(snapshot);
}

/** True when your own changes were made on a plan that has since changed, so the Planner can offer the new one. */
export function planChangedSince(draft: PlannerDraft, snapshot: Snapshot): boolean {
  const today = planKey(snapshot);
  return draft.planKey !== undefined && today !== undefined && draft.planKey !== today && !isPlanCopy(draft, snapshot);
}

/**
 * The plan's Wildcard transfers for `week`, for when you pick Wildcard in
 * the chip list, or null when the plan doesn't play its Wildcard that week
 * (then you choose the players yourself).
 */
export function planWildcardMoves(snapshot: Snapshot, week: number): PlannedMove[] | null {
  const planned = snapshot.solverPlan?.weeks.find((each) => each.gameweek === week && each.chip === "wildcard");
  return planned ? planned.moves.map((move) => ({ week, outId: move.out, inId: move.in })) : null;
}

// The drafts kept in this browser, by name. Storage can be blocked
// (private browsing), in which case this says so and starts empty.
function browserDrafts(): Record<string, SavedDraft> {
  try {
    return JSON.parse(window.localStorage.getItem(BROWSER_KEY) ?? "{}") as Record<string, SavedDraft>;
  } catch (error) {
    console.warn("Couldn't read the drafts saved in this browser:", error);
    return {};
  }
}

// Writes the browser's drafts back, reporting (not hiding) a failure.
function writeBrowserDrafts(drafts: Record<string, SavedDraft>): void {
  try {
    window.localStorage.setItem(BROWSER_KEY, JSON.stringify(drafts));
  } catch (error) {
    console.warn("Couldn't save the draft in this browser; it will be lost when you leave the page:", error);
  }
}

// Calls /api/drafts. Returns the JSON body, or throws an Error carrying the
// route's own explanation, so callers can show it and fall back.
async function callDrafts(method: "GET" | "PUT" | "DELETE", body?: object): Promise<Record<string, unknown>> {
  const response = await fetch("/api/drafts", {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw Object.assign(new Error(String(result.error ?? `Drafts request failed with status ${response.status}`)), { status: response.status });
  return result;
}

// True for an error that means "keep using the browser" (no Supabase or no
// table yet) rather than a real problem to show.
function meansUseBrowser(error: unknown): boolean {
  const status = (error as { status?: number }).status;
  return status === 501 || status === 503;
}

/** Every saved draft, newest first, and where they're being kept. */
export async function loadDrafts(): Promise<{ store: DraftStore; drafts: SavedDraft[] }> {
  try {
    const result = await callDrafts("GET");
    return { store: { where: "shared", reason: null }, drafts: result.drafts as SavedDraft[] };
  } catch (error) {
    if (!meansUseBrowser(error)) console.warn("Couldn't load drafts from Supabase; using this browser:", error);
    const drafts = Object.values(browserDrafts()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { store: { where: "browser", reason: (error as Error).message }, drafts };
  }
}

/**
 * Saves one draft where drafts are being kept, falling back to the
 * browser if Supabase fails. Returns the store actually used. A refusal
 * (too many scenarios, say) is thrown for the Planner to show.
 */
export async function saveDraft(name: string, draft: PlannerDraft, store: DraftStore): Promise<DraftStore> {
  if (store.where === "shared") {
    try {
      await callDrafts("PUT", { name, draft });
      return store;
    } catch (error) {
      if ((error as { status?: number }).status === 409) throw error;
      console.warn("Couldn't save the draft to Supabase; saving it in this browser:", error);
      saveInBrowser(name, draft);
      return { where: "browser", reason: (error as Error).message };
    }
  }
  const named = Object.keys(browserDrafts()).filter((each) => each !== CURRENT_DRAFT && each !== name);
  if (name !== CURRENT_DRAFT && named.length >= MAX_NAMED_DRAFTS) throw new Error(`You can keep ${MAX_NAMED_DRAFTS} scenarios. Delete one first.`);
  saveInBrowser(name, draft);
  return store;
}

// Stores one draft in this browser under its name.
function saveInBrowser(name: string, draft: PlannerDraft): void {
  writeBrowserDrafts({ ...browserDrafts(), [name]: { name, draft, updatedAt: new Date().toISOString() } });
}

/** Deletes one draft from wherever drafts are being kept. Errors are thrown for the Planner to show. */
export async function deleteDraft(name: string, store: DraftStore): Promise<void> {
  if (store.where === "shared") {
    await callDrafts("DELETE", { name });
    return;
  }
  const drafts = browserDrafts();
  delete drafts[name];
  writeBrowserDrafts(drafts);
}
