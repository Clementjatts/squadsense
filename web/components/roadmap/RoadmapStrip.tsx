// The strip of every gameweek left, split where the second set of chips
// starts. Each week shows its chip (played, played by the five-week plan,
// or pencilled in by the roadmap) and whether any club blanks or plays twice.

import type { ChipCode, RoadmapWeek } from "@/lib/types";

const CHIP_SHORT: Record<ChipCode, string> = { bboost: "BB", "3xc": "TC", freehit: "FH", wildcard: "WC" };

// The strip's class for a week: the plan's chips win over the roadmap's, and both over played ones.
function weekClass(week: RoadmapWeek, isFirst: boolean, startsHalf: boolean): string {
  const classes = ["chip-week"];
  const sources = week.chips.map((chip) => chip.source);
  if (sources.includes("plan")) classes.push("recommended");
  else if (sources.includes("roadmap")) classes.push("saved");
  else if (sources.includes("played")) classes.push("used");
  if (isFirst) classes.push("current");
  if (startsHalf) classes.push("half-gap");
  if (week.quality === "far") classes.push("far");
  return classes.join(" ");
}

// A short note under the week number: "x2" for doubles, "B" for blanks, with the clubs in the tooltip.
function fixtureNote(week: RoadmapWeek): { text: string; title: string } | null {
  if (week.doubles.length > 0) return { text: `x2 ${week.doubles.length}`, title: `Double: ${week.doubles.join(", ")}` };
  if (week.blanks.length > 0) return { text: `B ${week.blanks.length}`, title: `Blank: ${week.blanks.join(", ")}` };
  return null;
}

export function RoadmapStrip({ weeks }: { weeks: RoadmapWeek[] }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>Gameweeks left</h2>
        <span className="muted">GW{weeks[0]?.gameweek} to GW{weeks[weeks.length - 1]?.gameweek}</span>
      </div>
      <div className="roadmap-strip">
        <div className="chip-timeline">
          {weeks.map((week, index) => {
            const note = fixtureNote(week);
            const startsHalf = index > 0 && week.half !== weeks[index - 1].half;
            return (
              <div key={week.gameweek} className={weekClass(week, index === 0, startsHalf)}>
                <div className="chip-week-box" title={week.chips.map((chip) => `${CHIP_SHORT[chip.chip]} (${chip.source})`).join(", ")}>
                  {week.chips.map((chip) => CHIP_SHORT[chip.chip]).join(" ")}
                </div>
                <span>{week.gameweek}</span>
                <span className={note ? "roadmap-fixture-note" : "roadmap-fixture-note empty"} title={note?.title}>
                  {note?.text ?? "."}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="ticker-key">
        <span><i className="swatch recommended" aria-hidden="true" /> Played by the five-week plan</span>
        <span><i className="swatch saved" aria-hidden="true" /> Pencilled in by the roadmap</span>
        <span><i className="swatch used" aria-hidden="true" /> Played</span>
        <span><i className="swatch far" aria-hidden="true" /> Rougher estimate (beyond the next five gameweeks)</span>
        <span className="muted">x2 = clubs with a double, B = clubs with a blank (hover for names)</span>
      </div>
    </section>
  );
}
