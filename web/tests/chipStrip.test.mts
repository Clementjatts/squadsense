// Checks lib/chipStrip.ts, which builds the Chips page's 38-week strip:
// played weeks from the chip plan, and the weeks left from the season
// roadmap (the plan's chips, the roadmap's chips, blanks and doubles).
// Run with: npm test

import { seasonStrip } from "../lib/chipStrip.ts";
import type { ChipPlan, RoadmapWeek } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const timeline: ChipPlan["timeline"] = [
  { gameweek: 11, used: ["WC"], recommended: [], saved: [], quality: null },
  { gameweek: 12, used: [], recommended: [], saved: [], quality: null },
  { gameweek: 13, used: [], recommended: ["FH"], saved: [], quality: "near" },
  { gameweek: 14, used: [], recommended: [], saved: ["BB"], quality: "near" },
  { gameweek: 20, used: [], recommended: [], saved: [], quality: "far" },
];

const roadmapWeeks: RoadmapWeek[] = [
  { gameweek: 13, half: 1, quality: "near", blanks: [], doubles: [], chips: [{ chip: "freehit", source: "plan", gain: 9 }] },
  { gameweek: 14, half: 1, quality: "near", blanks: ["ARS", "CHE"], doubles: [], chips: [] },
  { gameweek: 20, half: 2, quality: "far", blanks: [], doubles: ["LIV"], chips: [{ chip: "bboost", source: "roadmap", gain: 12 }] },
];

const strip = seasonStrip(timeline, roadmapWeeks, 13, 20);
const week = (gameweek: number) => strip.find((entry) => entry.gameweek === gameweek)!;

check("past weeks come from the chip plan's timeline", week(11).kind === "used" && week(11).chips === "WC" && week(11).past);
check("the coming week is marked current", week(13).current && !week(12).current);
check("the plan's chip is recommended", week(13).kind === "recommended" && week(13).chips === "FH");
check("weeks left follow the roadmap, not the old saved mark", week(14).kind === "none" && week(14).chips === "");
check("a blank shows how many clubs miss out, with names in the title", week(14).note?.text === "B 2" && week(14).note?.title === "Blank: ARS, CHE");
check("the roadmap's chip is pencilled in", week(20).kind === "saved" && week(20).chips === "BB");
check("the second half starts with a gap", week(20).halfGap && !week(14).halfGap);
check("a double outranks a blank in the note", week(20).note?.text === "D 1");
check("weeks beyond five are rough", week(20).far && !week(13).far);

const noRoadmap = seasonStrip(timeline, null, 13, 20);
check("without a roadmap the timeline's saved mark stays", noRoadmap.find((entry) => entry.gameweek === 14)!.kind === "saved");
