// Checks for lib/liveSummary.ts: player counts by match status, the
// armband passing to the vice-captain, bench points, moves in a live
// table, ordinals and kick-off labels.
// Run with: npm test

import type { LivePitch, LivePitchLine } from "../lib/livePitch.ts";
import { kickoffLabel, listSections, liveSummary, ordinal, tableMoves } from "../lib/liveSummary.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// Builds one player's live line with sensible defaults.
const line = (points: number, multiplier: number, status: LivePitchLine["status"]): LivePitchLine => ({
  points, multiplier, status, minutes: status === "waiting" ? 0 : 90, provisionalBonus: 0, confirmedBonus: 0, subbedOn: false, subbedOff: false,
});

// Players 1-11 start, 12-15 sit on the bench. Captain 10, vice 6.
const ids = Array.from({ length: 15 }, (_, index) => index + 1);
const statuses: LivePitchLine["status"][] = ["done", "done", "done", "playing", "playing", "playing", "waiting", "waiting", "waiting", "playing", "waiting"];
const basePitch = (): LivePitch => ({
  starters: ids.slice(0, 11),
  bench: ids.slice(11),
  captain: 10,
  viceCaptain: 6,
  benchCounts: false,
  players: Object.fromEntries(ids.map((id) => [String(id), { id, name: `P${id}`, team: "ARS", position: "MID" as const, xp: {} }])),
  lines: Object.fromEntries(ids.map((id) => [String(id), id <= 11 ? line(2, id === 10 ? 2 : 1, statuses[id - 1]) : line(id === 12 ? 6 : 1, 0, "done")])),
});

const summary = liveSummary(basePitch());
check("counts the eleven", summary.counted === 11);
check("4 playing, 3 finished, 4 waiting", summary.playing === 4 && summary.finished === 3 && summary.waiting === 4);
check("captain doubled", summary.captain?.name === "P10" && summary.captain.points === 4 && !summary.captain.isVice);
check("bench points are the bench's own points", summary.benchPoints === 9);

// The captain missed his match, so the vice-captain has the armband.
const viceWeek = basePitch();
viceWeek.lines["10"] = line(0, 0, "done");
viceWeek.lines["6"] = line(5, 2, "done");
const vice = liveSummary(viceWeek);
check("vice-captain takes the armband", vice.captain?.name === "P6" && vice.captain.points === 10 && vice.captain.isVice);

// Bench Boost: all fifteen count and nothing is left on the bench.
const boost = basePitch();
boost.benchCounts = true;
const boosted = liveSummary(boost);
check("Bench Boost counts 15", boosted.counted === 15 && boosted.benchPoints === 0);

// Team 3 passes teams 1 and 2; team 4 stays last.
const moves = tableMoves([
  { entry: 3, before: 800, total: 860 },
  { entry: 1, before: 840, total: 850 },
  { entry: 2, before: 820, total: 830 },
  { entry: 4, before: 700, total: 710 },
]);
check("team 3 up two", moves.get(3) === 2);
check("teams 1 and 2 down one", moves.get(1) === -1 && moves.get(2) === -1);
check("team 4 unchanged", moves.get(4) === 0);

check("ordinals", ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "102nd"].join() === [1, 2, 3, 4, 11, 12, 13, 21, 102].map(ordinal).join());
check("kick-off in UK time (winter)", kickoffLabel("2026-12-12T15:00:00Z") === "Sat 15:00");
check("kick-off in UK time (summer)", kickoffLabel("2026-08-22T11:30:00Z") === "Sat 12:30");
check("no kick-off time", kickoffLabel(null) === "");

// The list view's blocks: starters by position, then the bench.
const shaped = basePitch();
const positions = ["GK", "DEF", "DEF", "DEF", "DEF", "MID", "MID", "MID", "MID", "FWD", "FWD", "GK", "DEF", "MID", "FWD"] as const;
ids.forEach((id, index) => { shaped.players[String(id)].position = positions[index]; });
const sections = listSections(shaped);
check("blocks in order", sections.map((section) => section.key).join() === "GK,DEF,MID,FWD,bench");
check("defenders block", sections[1].ids.join() === "2,3,4,5" && sections[1].points === 8);
check("forwards count the captain twice", sections[3].points === 6);
check("bench adds nothing without Bench Boost", sections[4].ids.length === 4 && sections[4].points === 0);
