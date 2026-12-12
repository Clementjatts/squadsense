// The figures the Live page shows around the pitch, worked out from the
// live pitch (lib/livePitch.ts) and the live league rows: how many of the
// counted players are playing, finished or still to kick off, the
// captain's points, the bench's points, each team's move in a live table
// and the kick-off time of a match that hasn't started.
//
// Pure functions only, so tests/liveSummary.test.mts can check them.

import type { LivePitch } from "./livePitch.ts";

/** Where the players who count for you this week stand, and the captain and bench in points. */
export interface LiveSummary {
  counted: number; // 11, or 15 with Bench Boost
  playing: number;
  finished: number;
  waiting: number;
  captain: { name: string; points: number; multiplier: number; isVice: boolean } | null;
  benchPoints: number;
}

/**
 * Counts the players whose points count (the eleven after automatic subs,
 * or all fifteen with Bench Boost) by match status, and finds whoever wears
 * the armband now: the vice-captain once the captain has missed his match.
 * Bench points are the uncounted bench's own points, the points left on it.
 */
export function liveSummary(pitch: LivePitch): LiveSummary {
  const counted = pitch.benchCounts ? [...pitch.starters, ...pitch.bench] : pitch.starters;
  const statuses = counted.map((id) => pitch.lines[String(id)]?.status ?? "waiting");
  const armbandId = counted.find((id) => (pitch.lines[String(id)]?.multiplier ?? 0) >= 2);
  const armbandLine = armbandId === undefined ? undefined : pitch.lines[String(armbandId)];
  const benchPoints = pitch.benchCounts ? 0 : pitch.bench.reduce((sum, id) => sum + (pitch.lines[String(id)]?.points ?? 0), 0);
  return {
    counted: counted.length,
    playing: statuses.filter((status) => status === "playing").length,
    finished: statuses.filter((status) => status === "done").length,
    waiting: statuses.filter((status) => status === "waiting").length,
    captain: armbandId === undefined || !armbandLine ? null : {
      name: pitch.players[String(armbandId)]?.name ?? `#${armbandId}`,
      points: armbandLine.points * armbandLine.multiplier,
      multiplier: armbandLine.multiplier,
      isVice: armbandId === pitch.viceCaptain,
    },
    benchPoints,
  };
}

/** One team in a live table: its total before this week and its live total. */
export interface TableRow {
  entry: number;
  before: number;
  total: number;
}

/**
 * How many places each team has moved in a live table since the deadline:
 * its place by the totals before this week minus its place by live totals,
 * so +2 means up two. Ties keep the order the rows came in. Places only
 * count the teams in the table, so for a big league's sample it's the move
 * within that sample.
 */
export function tableMoves(rows: TableRow[]): Map<number, number> {
  const placeBy = (key: "before" | "total") => new Map(
    rows.map((row, index) => ({ row, index }))
      .sort((a, b) => b.row[key] - a.row[key] || a.index - b.index)
      .map(({ row }, place) => [row.entry, place]),
  );
  const before = placeBy("before");
  const now = placeBy("total");
  return new Map(rows.map((row) => [row.entry, (before.get(row.entry) ?? 0) - (now.get(row.entry) ?? 0)]));
}

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st. */
export function ordinal(place: number): string {
  const lastTwo = place % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${place}th`;
  const suffix = ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[place % 10] ?? "th";
  return `${place}${suffix}`;
}

/** A kick-off time in UK time, e.g. "Sat 15:00". Empty when FPL hasn't set one. */
export function kickoffLabel(isoTime: string | null | undefined): string {
  if (!isoTime) return "";
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "Europe/London" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
  return `${day} ${time}`;
}

/** One block of the Live page's list view: a position's starters, or the bench. */
export interface ListSection {
  key: string;
  label: string;
  ids: number[];
  points: number; // what this block has added to your score so far
}

const POSITION_BLOCKS: { position: string; label: string }[] = [
  { position: "GK", label: "Goalkeeper" },
  { position: "DEF", label: "Defenders" },
  { position: "MID", label: "Midfielders" },
  { position: "FWD", label: "Forwards" },
];

/**
 * Splits the live team into the list view's blocks: the starters by
 * position (after automatic subs), then the bench in its order. Each block
 * carries the points it has added, captains doubled; the bench adds
 * nothing unless Bench Boost is on. A position with no starter is left out.
 */
export function listSections(pitch: LivePitch): ListSection[] {
  const added = (ids: number[]) => ids.reduce((sum, id) => {
    const line = pitch.lines[String(id)];
    return sum + (line ? line.points * line.multiplier : 0);
  }, 0);
  const blocks = POSITION_BLOCKS
    .map(({ position, label }) => {
      const ids = pitch.starters.filter((id) => pitch.players[String(id)]?.position === position);
      return { key: position, label, ids, points: added(ids) };
    })
    .filter((block) => block.ids.length > 0);
  return [...blocks, { key: "bench", label: "Bench", ids: pitch.bench, points: added(pitch.bench) }];
}
