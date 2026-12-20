// Checks for lib/liveSummary.ts: player counts by match status, the
// armband passing to the vice-captain, bench points and kick-off labels.
// Run with: npm test

import type { LivePitch, LivePitchLine } from "../lib/livePitch.ts";
import { kickoffLabel, listSections, liveSummary } from "../lib/liveSummary.ts";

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
check("no automatic subs and no bonus yet", summary.autoSubs === 0 && summary.bonus === 0);

// Player 7 didn't play and 12 came on; 1 has confirmed bonus and 2 a provisional guess.
const subbed = basePitch();
subbed.lines["12"] = { ...line(6, 1, "done"), subbedOn: true };
subbed.lines["7"] = { ...line(0, 0, "done"), subbedOff: true };
subbed.starters = subbed.starters.map((id) => (id === 7 ? 12 : id));
subbed.bench = subbed.bench.map((id) => (id === 12 ? 7 : id));
subbed.lines["1"] = { ...line(5, 1, "done"), confirmedBonus: 2 };
subbed.lines["2"] = { ...line(4, 1, "done"), provisionalBonus: 1 };
const subbedSummary = liveSummary(subbed);
check("counts automatic subs", subbedSummary.autoSubs === 1);
check("bonus adds confirmed and provisional", subbedSummary.bonus === 3);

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
