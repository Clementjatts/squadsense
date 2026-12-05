// The Chips page's 38-week strip: chips played, chips the five-week plan
// plays, chips the season roadmap pencils in, and a note row for blanks
// and doubles. Every week is the same fixed-size slot, so the strip never
// shifts with what's in it.

import type { StripWeek } from "@/lib/chipStrip";

// The classes for one week's slot, matching the key under the strip.
function weekClass(week: StripWeek): string {
  const classes = ["chip-week"];
  if (week.kind !== "none") classes.push(week.kind);
  if (week.past) classes.push("past");
  if (week.current) classes.push("current");
  if (week.halfGap) classes.push("half-gap");
  if (week.far) classes.push("far");
  return classes.join(" ");
}

export function SeasonStrip({ weeks, currentWeek, gapWeek }: { weeks: StripWeek[]; currentWeek: number; gapWeek: number }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>Season timeline</h2>
        <span className="muted">GW1 to GW38</span>
      </div>
      <div className="chip-strip">
        <div className="chip-timeline">
          {weeks.map((week) => (
            <div key={week.gameweek} className={weekClass(week)}>
              <div className="chip-week-box" title={week.chips || undefined}>{week.chips}</div>
              <span>{week.gameweek}</span>
              <span className={week.note ? "chip-fixture-note" : "chip-fixture-note empty"} title={week.note?.title}>
                {week.note?.text ?? "."}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="ticker-key">
        <span><i className="swatch recommended" aria-hidden="true" /> Played by the five-week plan</span>
        <span><i className="swatch saved" aria-hidden="true" /> Pencilled in for later</span>
        <span><i className="swatch used" aria-hidden="true" /> Played</span>
        <span><i className="swatch far" aria-hidden="true" /> Rougher estimate (beyond the next five gameweeks)</span>
        <span className="muted">
          Outlined = this week (GW{currentWeek}). Gap after GW{gapWeek - 1} = end of the first half. D = clubs with a double, B = clubs
          with a blank (hover for names).
        </span>
      </div>
    </section>
  );
}
