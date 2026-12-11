// Checks for the Dashboard helpers in lib/dashboard.ts that the new design
// added: each pitch card's note (injury chance, captain's chance of 10+ or
// the week's fixture), the fixture label, and how sure the plan is of its
// moves, the projected range, plus the header's deadline countdown. Uses the demo snapshot.
// Run with: npm test

import { readFileSync } from "node:fs";
import { moveShares, pitchNote, rangeForWeek, weekFixtureLabel } from "../lib/dashboard.ts";
import { formatCountdown } from "../lib/format.ts";
import type { Snapshot } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const snapshot: Snapshot = JSON.parse(readFileSync(new URL("../data/sample-snapshot.json", import.meta.url), "utf8"));
const coming = snapshot.weeks[0];
const later = snapshot.weeks[1];
const squad = snapshot.lineups[String(coming)];
const ids = [...squad.starters, ...squad.bench];

// A flagged player shows his chance to play in the coming week only.
const flagged = ids.find((id) => { const chance = snapshot.players[String(id)].chance; return chance !== null && chance < 100; })!;
check("flagged player shows his chance this week", pitchNote(snapshot, flagged, coming, -1).text === `${snapshot.players[String(flagged)].chance}% to play`);
check("flagged player shows a fixture later", pitchNote(snapshot, flagged, later, -1).text.startsWith("v ") || pitchNote(snapshot, flagged, later, -1).text === "No match");

// The captain gets the sync's calibrated chance of 10+ in the coming week.
const option = snapshot.captainOptions.find((each) => { const chance = snapshot.players[String(each.playerId)].chance; return chance === null || chance >= 100; })!;
check("captain shows his chance of 10+", pitchNote(snapshot, option.playerId, coming, option.playerId).text === `${Math.round(option.haulChance * 100)}% chance of 10+`);
check("non-captain shows his fixture", pitchNote(snapshot, option.playerId, coming, -1).text === weekFixtureLabel(snapshot, snapshot.players[String(option.playerId)].teamId, coming));

// A club with no match that week is a blank.
const blankWeek = snapshot.fixtureTicker.weeks.find((week) => snapshot.fixtureTicker.teams.some((team) => (team.matches[String(week)] ?? []).length === 0));
if (blankWeek !== undefined) {
  const team = snapshot.fixtureTicker.teams.find((each) => (each.matches[String(blankWeek)] ?? []).length === 0)!;
  check("blank week has no fixture label", weekFixtureLabel(snapshot, team.id, blankWeek) === null);
}

// Each move keeps its own same-week share, and every move needs one.
const shares = moveShares([{ out: 1, in: 2, sameWeekShare: 1 }, { out: 3, in: 4, sameWeekShare: 0.6 }], 15);
check("each move keeps its share", shares?.[0].share === 1 && shares?.[1].share === 0.6 && shares?.[1].runs === 15);
check("shares need every move's share", moveShares([{ out: 1, in: 2, sameWeekShare: 1 }, { out: 3, in: 4 }], 15) === null);
check("shares need runs", moveShares([{ out: 1, in: 2, sameWeekShare: 1 }], undefined) === null);

// The header's countdown to the deadline.
const deadline = "2026-12-12T11:00:00Z";
const before = (minutes: number) => new Date(deadline).getTime() - minutes * 60_000;
check("countdown with days", formatCountdown(deadline, before(1440 + 14 * 60 + 22)) === "1d 14h 22m");
check("countdown with hours", formatCountdown(deadline, before(3 * 60 + 5)) === "3h 05m");
check("countdown in minutes", formatCountdown(deadline, before(42)) === "42m");
check("countdown after the deadline", formatCountdown(deadline, before(-5)) === "Sat 11:00");

// The projected range shows only for the eleven, captain and chip it was worked out for.
const range = { week: 13, starters: [1, 2, 3], captain: 1, chip: null, expected: 50, low: 40, high: 62 };
check("range shows for its own eleven", rangeForWeek(range, { week: 13, starters: [3, 2, 1], captain: 1, chip: null })?.low === 40);
check("range hides for another captain", rangeForWeek(range, { week: 13, starters: [1, 2, 3], captain: 2, chip: null }) === null);
check("range hides for another eleven", rangeForWeek(range, { week: 13, starters: [1, 2, 4], captain: 1, chip: null }) === null);
check("range hides for another chip", rangeForWeek(range, { week: 13, starters: [1, 2, 3], captain: 1, chip: "3xc" }) === null);
check("range hides without one", rangeForWeek(undefined, { week: 13, starters: [1], captain: 1, chip: null }) === null);
