// The Deadline room: what to check in the last hours before a deadline that
// the Planner doesn't show. The moves still to make with how sure the plan is
// of each, news on the team you'll field, tonight's price changes that touch
// this week's moves, and a lineup check. Everything follows the plan as the
// Planner shows it (lib/plannedWeek.ts), so the two never disagree.

import { changesTonight } from "./prices.ts";
import { isValidFormation, type WeekPlan } from "./planning.ts";
import type { PlannedWeeks } from "./plannedWeek.ts";
import type { Player, Position, Snapshot } from "./types.ts";

export const FIRM_SHARE = 0.7; // share of noisy re-solves that must make a move the same week, as in briefs.py
export const NEWS_WINDOW_HOURS = 26; // news this close to the deadline is tagged NEW: the plan brief's window

export type MoveTag = "FIRM" | "CLOSE CALL" | "MAKE NOW" | "YOUR PICK" | "DONE";

export interface MoveLine {
  out: number;
  in: number;
  tag: MoveTag | null;
  note: string | null; // the plan's price note, if any
  done: boolean; // already in the snapshot's squad, so there's nothing left to mark
}

export interface NewsLine {
  playerId: number;
  news: string;
  chance: number | null; // FPL's chance of playing next round, null when fit
  isNew: boolean; // added within NEWS_WINDOW_HOURS of the deadline
  addedAt: string | null;
}

export interface PriceLine {
  playerId: number;
  direction: 1 | -1;
  role: "buying" | "selling";
  advice: string;
}

export interface DoubtLine {
  playerId: number;
  chance: number;
  cover: number | null; // the substitute FPL would bring on if he doesn't play
}

export interface BenchLine {
  playerId: number;
  slot: string; // "GK", "1", "2" or "3"
  xp: number;
  chance: number | null;
  warning: string | null;
}

const nameOf = (snapshot: Snapshot, id: number) => snapshot.players[String(id)]?.name ?? `#${id}`;

/** MAKE NOW for a move tonight's price change makes worth doing early, otherwise FIRM or CLOSE CALL from the plan's re-solves. Mirrors briefs.move_tag. */
export function moveTag(move: { priceNote?: string | null; sameWeekShare?: number } | undefined): MoveTag | null {
  if (!move) return "YOUR PICK"; // a move you added in the Planner, which the plan didn't judge
  if (move.priceNote) return "MAKE NOW";
  if (move.sameWeekShare === undefined) return null; // older plans have no re-solves to judge by
  return move.sameWeekShare >= FIRM_SHARE ? "FIRM" : "CLOSE CALL";
}

/** Moves already made (in the snapshot's squad) first, then the Planner's moves for the coming week, each with its tag. */
export function moveLines(snapshot: Snapshot, planned: PlannedWeeks): MoveLine[] {
  const planMoves = snapshot.solverPlan?.weeks[0]?.moves ?? [];
  const done: MoveLine[] = (snapshot.madeMoves ?? [])
    .filter((move) => move.gameweek === snapshot.gameweek)
    .map((move) => ({ out: move.out, in: move.in, tag: "DONE", note: null, done: true }));
  const toMake: MoveLine[] = planned.firstWeekMoves.map((move) => {
    const fromPlan = planMoves.find((each) => each.out === move.outId && each.in === move.inId);
    return { out: move.outId, in: move.inId, tag: moveTag(fromPlan), note: fromPlan?.priceNote ?? null, done: false };
  });
  return [...done, ...toMake];
}

/** The squad that plays the coming week: the Free Hit squad, or yours after the Planner's moves. */
export function playingSquad(week: WeekPlan): number[] {
  return week.freeHitSquad ?? week.squad;
}

/** True when FPL added the news within NEWS_WINDOW_HOURS of the deadline. */
export function isRecentNews(addedAt: string | null | undefined, deadline: string): boolean {
  if (!addedAt) return false;
  const hoursBefore = (Date.parse(deadline) - Date.parse(addedAt)) / 3_600_000;
  return hoursBefore <= NEWS_WINDOW_HOURS;
}

/** News on every player in the team you'll field, newest first; news FPL didn't date goes last. */
export function newsLines(snapshot: Snapshot, week: WeekPlan): NewsLine[] {
  return playingSquad(week)
    .map((id) => snapshot.players[String(id)])
    .filter((player): player is Player => Boolean(player?.news))
    .map((player) => ({
      playerId: player.id,
      news: player.news,
      chance: player.chance,
      isNew: isRecentNews(player.newsAdded, snapshot.deadline),
      addedAt: player.newsAdded ?? null,
    }))
    .sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
}

/** The next 00:00 in London after `now`, when FPL changes prices. Handles the clocks changing. */
export function nextUkMidnight(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "Europe/London" }).formatToParts(now);
  const part = (type: string) => Number(parts.find((each) => each.type === type)?.value);
  const secondsLeft = 24 * 3600 - (part("hour") * 3600 + part("minute") * 60 + part("second"));
  return new Date(now.getTime() + secondsLeft * 1000);
}

/** True when tonight's price change comes before the deadline, so it can change what this week's moves cost. */
export function priceChangeBeforeDeadline(deadline: string, now: Date): boolean {
  return nextUkMidnight(now).getTime() < Date.parse(deadline);
}

// What a likely price change means for a player you're buying or selling.
const ADVICE: Record<PriceLine["role"], Record<"1" | "-1", string>> = {
  buying: { "1": "Rising tonight. Buy before 00:00 to pay £0.1m less.", "-1": "Falling tonight. Buying after 00:00 costs £0.1m less." },
  selling: { "1": "Rising tonight. Selling after 00:00 may get £0.1m more.", "-1": "Falling tonight. Sell before 00:00 to keep his selling price." },
};

/** Players the coming week's moves buy or sell whose price is likely to change tonight (FPL's likelihood 5, not locked). */
export function priceLines(snapshot: Snapshot, moves: MoveLine[]): PriceLine[] {
  const roles = new Map<number, PriceLine["role"]>();
  for (const move of moves.filter((each) => !each.done)) {
    roles.set(move.in, "buying");
    roles.set(move.out, "selling");
  }
  return snapshot.priceWatch.players
    .filter((row) => roles.has(row.id) && changesTonight(row.likelihood) && !row.lockedUntil)
    .map((row) => {
      const role = roles.get(row.id)!;
      const direction = row.likelihood > 0 ? 1 : -1;
      return { playerId: row.id, direction, role, advice: ADVICE[role][String(direction) as "1" | "-1"] };
    });
}

/** The first substitute, in bench order, who could come on for this starter and keep a legal formation. Goalkeepers only replace goalkeepers. */
export function coverFor(starterId: number, week: WeekPlan, positionOf: (id: number) => Position): number | null {
  const isKeeper = positionOf(starterId) === "GK";
  const others = week.starters.filter((id) => id !== starterId).map(positionOf);
  const cover = week.bench.find((id) => {
    if ((positionOf(id) === "GK") !== isKeeper) return false;
    return isValidFormation([...others, positionOf(id)]);
  });
  return cover ?? null;
}

/**
 * Starters FPL lists as doubtful (a chance under 100%), each with the
 * substitute who'd replace him. Like FPL's automatic subs, they're taken in
 * lineup order and each substitute comes on once, as if all of them miss out.
 */
export function doubtLines(snapshot: Snapshot, week: WeekPlan): DoubtLine[] {
  const positionOf = (id: number) => snapshot.players[String(id)].position;
  const doubtful = week.starters.filter((id) => {
    const chance = snapshot.players[String(id)]?.chance;
    return chance !== null && chance !== undefined && chance < 100;
  });
  let lineup = week;
  return doubtful.map((id) => {
    const cover = coverFor(id, lineup, positionOf);
    if (cover !== null) lineup = { ...lineup, starters: lineup.starters.map((each) => (each === id ? cover : each)), bench: lineup.bench.filter((each) => each !== cover) };
    return { playerId: id, chance: snapshot.players[String(id)].chance!, cover };
  });
}

/** The bench in FPL's order: the keeper, then outfield subs 1 to 3, each flagged when doubtful or out of xP order. */
export function benchLines(snapshot: Snapshot, week: WeekPlan): BenchLine[] {
  const player = (id: number) => snapshot.players[String(id)];
  const xpOf = (id: number) => player(id)?.xp[String(week.week)] ?? 0;
  const keeper = week.bench.filter((id) => player(id)?.position === "GK");
  const outfield = week.bench.filter((id) => player(id)?.position !== "GK");
  const line = (id: number, slot: string, warning: string | null): BenchLine => ({ playerId: id, slot, xp: xpOf(id), chance: player(id)?.chance ?? null, warning });
  const doubtful = (id: number) => {
    const chance = player(id)?.chance;
    return chance !== null && chance !== undefined && chance < 100 ? `${chance}% to play` : null;
  };
  return [
    ...keeper.map((id) => line(id, "GK", doubtful(id))),
    ...outfield.map((id, index) => {
      const ahead = outfield[index - 1];
      // With Bench Boost all four play, so their order doesn't matter.
      const outOfOrder = week.chip !== "bboost" && ahead !== undefined && xpOf(id) > xpOf(ahead) ? `More xP than ${nameOf(snapshot, ahead)} ahead of him` : null;
      return line(id, String(index + 1), doubtful(id) ?? outOfOrder);
    }),
  ];
}
