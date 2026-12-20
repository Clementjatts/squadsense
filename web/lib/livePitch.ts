// Your live team as the Gameweek page draws it on the shared pitch
// (components/BroadcastPitch.tsx). FPL's picks put the starters in slots 1
// to 11 and the bench in 12 to 15. Once teamLivePoints in lib/live.ts has
// made the automatic subs, a bench player who came on takes the slot of the
// starter he replaced, and that starter drops to the bench in his place, so
// the pitch shows the eleven that actually counts.

import type { PlayerLive, TeamLive } from "./live.ts";
import type { LiveTeamPicks, PitchPlayer, Position } from "./types.ts";

/** One player's live numbers on the pitch, with how many times his points count for you. */
export interface LivePitchLine {
  points: number; // his own points, provisional bonus included
  multiplier: number; // 0 not counted, 1 counted, 2 captain, 3 Triple Captain
  minutes: number;
  provisionalBonus: number;
  confirmedBonus: number;
  status: PlayerLive["status"];
  subbedOn: boolean;
  subbedOff: boolean;
}

export interface LivePitch {
  starters: number[];
  bench: number[];
  captain: number;
  viceCaptain: number;
  benchCounts: boolean; // Bench Boost: the bench's points count too
  players: Record<string, PitchPlayer>;
  lines: Record<string, LivePitchLine>;
}

const STARTING_SLOTS = 11;
const POSITIONS: Record<number, Position> = { 1: "GK", 2: "DEF", 3: "MID", 4: "FWD" };
const NOT_PLAYED: PlayerLive = { points: 0, provisionalBonus: 0, confirmedBonus: 0, minutes: 0, status: "waiting" };

/**
 * The pitch for your live team. `result` is teamLivePoints' answer for the
 * same picks, `players` every player's live numbers, `elements` the live
 * picks table ({id: [club id, position 1-4, short name]}), `clubs` club ids
 * to short names and `names` a fallback for players the table has no name for.
 */
export function livePitch(
  team: Pick<LiveTeamPicks, "picks" | "active_chip">,
  result: TeamLive,
  players: Map<number, PlayerLive>,
  elements: Record<string, [number, number, string?]>,
  clubs: Map<number, string>,
  names: Record<string, string> = {},
): LivePitch {
  const slots = [...team.picks].sort((a, b) => a.position - b.position).map((pick) => pick.element);
  // Each automatic sub swaps two slots: the bench player moves up, the starter moves down.
  for (const sub of result.subs) {
    const outSlot = slots.indexOf(sub.out);
    const inSlot = slots.indexOf(sub.in);
    if (outSlot < 0 || inSlot < 0) continue;
    slots[outSlot] = sub.in;
    slots[inSlot] = sub.out;
  }
  const multipliers = new Map(result.lineup.map((line) => [line.element, line.multiplier]));
  const pitchPlayers: Record<string, PitchPlayer> = {};
  const lines: Record<string, LivePitchLine> = {};
  for (const element of slots) {
    const [club, type, shortName] = elements[String(element)] ?? [0, 3, undefined];
    pitchPlayers[String(element)] = {
      id: element,
      name: shortName ?? names[String(element)] ?? `#${element}`,
      team: clubs.get(club) ?? "",
      position: POSITIONS[type] ?? "MID",
      xp: {},
    };
    const live = players.get(element) ?? NOT_PLAYED;
    lines[String(element)] = {
      points: live.points,
      multiplier: multipliers.get(element) ?? 0,
      minutes: live.minutes,
      provisionalBonus: live.provisionalBonus,
      confirmedBonus: live.confirmedBonus,
      status: live.status,
      subbedOn: result.subs.some((sub) => sub.in === element),
      subbedOff: result.subs.some((sub) => sub.out === element),
    };
  }
  return {
    starters: slots.slice(0, STARTING_SLOTS),
    bench: slots.slice(STARTING_SLOTS),
    captain: team.picks.find((pick) => pick.is_captain)?.element ?? -1,
    viceCaptain: team.picks.find((pick) => pick.is_vice_captain)?.element ?? -1,
    benchCounts: team.active_chip === "bboost",
    players: pitchPlayers,
    lines,
  };
}

/** What a player's tag on the live pitch says (the same shape as BroadcastPitch's PlayerTag). */
export interface LiveTag {
  text: string;
  label: string;
  tone: "live" | "waiting" | "plain";
}

/**
 * The tag for one player: the points he has earned you so far (captains
 * doubled or tripled; an uncounted bench player shows his own points),
 * green while his match is on, plain once it's over, and a dash before
 * kick-off. The screen-reader label adds minutes and bonus.
 */
export function liveTag(line: LivePitchLine): LiveTag {
  if (line.status === "waiting") return { text: "-", label: "not kicked off yet", tone: "waiting" };
  const earned = line.points * Math.max(1, line.multiplier);
  const bonus = line.confirmedBonus + line.provisionalBonus;
  const details = [`${line.minutes} minutes`];
  if (bonus > 0) details.push(line.provisionalBonus > 0 ? `${bonus} bonus so far` : `${bonus} bonus`);
  if (line.multiplier === 0) details.push("not counted");
  const tone = line.status === "playing" ? "live" : "plain";
  return { text: String(earned), label: `${earned} points, ${details.join(", ")}${tone === "live" ? ", playing now" : ""}`, tone };
}

/** The last line of a player's card on the Live pitch: minutes so far and any bonus. */
export function liveNote(line: LivePitchLine): { text: string; tone: "plain" | "good" } {
  if (line.status === "waiting") return { text: "Not kicked off", tone: "plain" };
  const bonus = line.confirmedBonus + line.provisionalBonus;
  const minutes = `${line.minutes} min${bonus > 0 ? `, ${bonus} bonus` : ""}`;
  return line.status === "playing" ? { text: `${minutes}, on now`, tone: "good" } : { text: minutes, tone: "plain" };
}
