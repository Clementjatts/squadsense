// Checks for livePitch and liveTag in lib/livePitch.ts with a made-up
// team: an automatic sub swaps the starter and the bench player's slots,
// captains count double, and each tag reads right for a match that's
// finished, playing or not started.
// Run with: npm test

import { teamLivePoints, type PlayerLive } from "../lib/live.ts";
import { liveNote, livePitch, liveTag } from "../lib/livePitch.ts";
import type { LivePick } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// Players 1-15 in FPL's slot order: GK, 4 DEF, 4 MID, 2 FWD, then GK and three outfield subs.
const positions = [1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 1, 2, 3, 4];
const elements: Record<string, [number, number, string?]> = Object.fromEntries(
  positions.map((position, index) => [String(index + 1), [index < 8 ? 1 : 2, position, `P${index + 1}`]]),
);
const picks: LivePick[] = positions.map((_, index) => ({
  element: index + 1,
  position: index + 1,
  multiplier: index === 9 ? 2 : index < 11 ? 1 : 0,
  is_captain: index === 9,
  is_vice_captain: index === 5,
}));

// Every match is over except club 2's, which is on. Defender 2 got no minutes, so sub 13 (a defender) comes on.
const done = (points: number, minutes = 90): PlayerLive => ({ points, provisionalBonus: 0, confirmedBonus: 0, minutes, status: "done" });
const players = new Map<number, PlayerLive>(positions.map((_, index) => [index + 1, done(2)]));
players.set(2, done(0, 0));
players.set(13, done(6));
players.set(10, { points: 8, provisionalBonus: 2, confirmedBonus: 0, minutes: 70, status: "playing" });
players.set(15, { points: 0, provisionalBonus: 0, confirmedBonus: 0, minutes: 0, status: "waiting" });

const team = { picks, active_chip: null };
const result = teamLivePoints(team, players, elements);
const pitch = livePitch(team, result, players, elements, new Map([[1, "ARS"], [2, "CHE"]]));

check("the sub takes the missing defender's slot", pitch.starters[1] === 13 && pitch.starters.length === 11);
check("the missing defender drops to the sub's bench slot", pitch.bench[1] === 2 && pitch.bench.length === 4);
check("sub marked on, starter marked off", pitch.lines["13"].subbedOn && pitch.lines["2"].subbedOff);
check("club and position come from the picks table", pitch.players["10"].team === "CHE" && pitch.players["10"].position === "FWD");
check("captain and vice come from the picks", pitch.captain === 10 && pitch.viceCaptain === 6);

const captainTag = liveTag(pitch.lines["10"]);
check("a playing captain's tag is doubled and lime", captainTag.text === "16" && captainTag.tone === "live");
check("its label gives minutes and bonus so far", captainTag.label === "16 points, 70 minutes, 2 bonus so far, playing now");
check("a finished player's tag is plain", liveTag(pitch.lines["1"]).tone === "plain");
check("a player not kicked off shows a dash", liveTag(pitch.lines["15"]).text === "-" && liveTag(pitch.lines["15"]).tone === "waiting");
check("an uncounted bench player shows his own points", liveTag(pitch.lines["2"]).text === "0" && liveTag(pitch.lines["2"]).label.includes("not counted"));

// The card note under each tag: minutes and bonus, "on now" while playing, nothing played yet before kick-off.
const line = (status: PlayerLive["status"], minutes: number, provisionalBonus = 0) => ({ points: 0, multiplier: 1, minutes, provisionalBonus, confirmedBonus: 0, status, subbedOn: false, subbedOff: false });
check("note before kick-off", liveNote(line("waiting", 0)).text === "Not kicked off");
check("note while playing", liveNote(line("playing", 62, 2)).text === "62 min, 2 bonus, on now" && liveNote(line("playing", 62)).tone === "good");
check("note once finished", liveNote(line("done", 90)).text === "90 min" && liveNote(line("done", 90)).tone === "plain");
