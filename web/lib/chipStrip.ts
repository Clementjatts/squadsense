// The Chips page's 38-week strip, as one list of weeks with fixed fields so
// every box renders the same size. Weeks already played come from the chip
// plan's timeline. Weeks left come from the season roadmap when there is
// one (the five-week plan's chips, then the roadmap's), with blank and
// double counts; without it they fall back to the timeline.

import type { ChipCode, ChipPlan, RoadmapWeek } from "./types";

const CHIP_SHORT: Record<ChipCode, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC" };

export type StripKind = "recommended" | "saved" | "used" | "none";

export interface StripWeek {
  gameweek: number;
  chips: string; // short chip names, like "BB", or "" for none
  kind: StripKind;
  past: boolean;
  current: boolean;
  halfGap: boolean; // the first week of the second half
  far: boolean; // beyond the next five gameweeks, so a rougher estimate
  note: { text: string; title: string } | null; // blanks and doubles
}

type TimelineWeek = ChipPlan["timeline"][number];

// A week from the chip plan's own timeline: played, played by the plan, or saved.
function fromTimeline(week: TimelineWeek): Pick<StripWeek, "chips" | "kind" | "far" | "note"> {
  const kind: StripKind = week.recommended.length > 0 ? "recommended" : week.saved.length > 0 ? "saved" : week.used.length > 0 ? "used" : "none";
  return { chips: [...week.used, ...week.recommended, ...week.saved].join(" "), kind, far: week.quality === "far", note: null };
}

// A week from the roadmap: the plan's chips win over the roadmap's, and both over played ones.
function fromRoadmap(week: RoadmapWeek): Pick<StripWeek, "chips" | "kind" | "far" | "note"> {
  const sources = week.chips.map((chip) => chip.source);
  const kind: StripKind = sources.includes("plan") ? "recommended" : sources.includes("roadmap") ? "saved" : sources.includes("played") ? "used" : "none";
  let note: StripWeek["note"] = null;
  if (week.doubles.length > 0) note = { text: `D ${week.doubles.length}`, title: `Double: ${week.doubles.join(", ")}` };
  else if (week.blanks.length > 0) note = { text: `B ${week.blanks.length}`, title: `Blank: ${week.blanks.join(", ")}` };
  return { chips: week.chips.map((chip) => CHIP_SHORT[chip.chip]).join(" "), kind, far: week.quality === "far", note };
}

// Every gameweek in the timeline, with the roadmap's view for the weeks it covers.
export function seasonStrip(timeline: TimelineWeek[], roadmapWeeks: RoadmapWeek[] | null, currentWeek: number, gapWeek: number): StripWeek[] {
  const ahead = new Map((roadmapWeeks ?? []).map((week) => [week.gameweek, week]));
  return timeline.map((week) => {
    const fromRoad = ahead.get(week.gameweek);
    return {
      gameweek: week.gameweek,
      ...(fromRoad ? fromRoadmap(fromRoad) : fromTimeline(week)),
      past: week.gameweek < currentWeek,
      current: week.gameweek === currentWeek,
      halfGap: week.gameweek === gapWeek,
    };
  });
}
