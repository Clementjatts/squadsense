// Chip Planner: every chip from now to GW38 on one page. The strip and the
// cards for this half come from the one chip strategy
// (jobs/squadsense/strategy.py), the same one the five-week plan on the
// Planner and the Dashboard use, so the pages always agree. After the
// five-week plan, chips are pencilled in by the season roadmap
// (jobs/squadsense/roadmap.py), which also sets the squad to aim for in
// each block of five weeks. Nothing here is interactive, so it renders on
// the server.

import { PageHero } from "@/components/PageHero";
import { TopChipsCard } from "@/components/top/TopChipsCard";
import { HalfCard, WindowCard } from "@/components/chips/RoadmapCards";
import { SeasonStrip } from "@/components/chips/SeasonStrip";
import { seasonStrip } from "@/lib/chipStrip";
import { formatGain } from "@/lib/format";
import { getSnapshot } from "@/lib/snapshot";
import type { ChipCard, ChipPlan, FixtureWarnings, Roadmap, Snapshot } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ChipsPage() {
  const { snapshot } = await getSnapshot();
  const plan = snapshot.chipPlan;
  const roadmap = snapshot.roadmap ?? null;
  const half = plan.halfStart === 1 ? "First-half" : "Second-half";
  // The week where the second set of chips starts, from FPL's chip windows.
  const gapWeek = plan.halfStart === 1 ? plan.halfStop + 1 : plan.halfStart;
  const laterHalves = (roadmap?.halves ?? []).filter((entry) => entry.start > plan.halfStop);
  return (
    <div className="bc-page">
      <PageHero
        eyebrow={`${half} chips expire ${formatWindowDeadline(plan.halfDeadline)}`}
        title="Chip planner"
        subtitle={plan.source === "plan"
          ? "Decided together with your five-week transfer plan: a chip is played now only if it beats saving it for later. Later weeks are valued on the squad you're likely to have by then."
          : "Estimate only: there's no transfer plan for this squad yet, so each chip's best week is judged on its own."}
        figures={heroFigures(plan, roadmap)}
      />
      <SeasonStrip weeks={seasonStrip(plan.timeline, roadmap?.weeks ?? null, plan.currentWeek, gapWeek)} currentWeek={plan.currentWeek} gapWeek={gapWeek} />
      <div className="chip-cards">
        {plan.cards.map((card) => (
          <ChipCardView key={card.chip} card={card} snapshot={snapshot} />
        ))}
      </div>
      <div className="bc-row bc-row-2">
        <FixtureWarningsCard warnings={plan.fixtureWarnings} />
        {laterHalves.map((entry) => <HalfCard key={entry.stop} half={entry} />)}
      </div>
      {roadmap && roadmap.windows.length > 0 && (
        <>
          <div className="bc-section-head" id="roadmap">
            <span className="bc-section-slash" aria-hidden="true" />
            <div>
              <h2 className="bc-section-title">Road to GW38</h2>
              <p className="bc-note">The squad to aim for in each block of five weeks, against the squad you have and the one you&apos;re likely to have</p>
            </div>
          </div>
          <section className="roadmap-windows" aria-label="Squad targets by block of five weeks">
            {roadmap.windows.map((window) => (
              <WindowCard key={window.weeks[0]} window={window} />
            ))}
          </section>
        </>
      )}
      {snapshot.topManagers && snapshot.topManagers.tiers.length > 0 && <TopChipsCard top={snapshot.topManagers} />}
      <p className="bc-note">
        How the strategy decides: chips are planned with your transfers over the next five gameweeks, and every value is measured against
        the free transfers you&apos;d make anyway. A chip is played inside those five weeks only if it beats 90% of its best week later in
        the half; a Wildcard must also clear a 5-point safety margin, since it can&apos;t be undone. After the five weeks, chips are valued
        on the squad you&apos;re likely to have, moving one transfer a week toward each block&apos;s target, and a Bench Boost right after a
        Wildcard is valued on the Wildcard&apos;s squad. Bars show each week&apos;s value. Doubles only show once FPL schedules them.
        {snapshot.solverPlan && <> <a href="/plan">See the full plan and how it was reached.</a></>}
      </p>
    </div>
  );
}

// The hero's figures: chips left in each half, and the next chip to play.
function heroFigures(plan: ChipPlan, roadmap: Roadmap | null) {
  const halves = roadmap?.halves ?? [];
  if (halves.length === 0) {
    return [
      { label: "Chips left", value: plan.chipsLeft, accent: true },
      { label: "Gameweeks left", value: plan.weeksLeft },
    ];
  }
  const nextPick = halves.flatMap((entry) => entry.picks).sort((a, b) => a.week - b.week)[0];
  return [
    ...halves.map((entry) => ({ label: `Chips left GW${entry.start}-${entry.stop}`, value: entry.chipsLeft })),
    { label: nextPick ? `Next chip: ${nextPick.label}` : "Next chip", value: nextPick ? `GW${nextPick.week}` : "None", accent: true },
  ];
}

// "Sat 2 Jan, 13:30" in UK time, for the end of the chip window.
function formatWindowDeadline(isoTime: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London",
  }).format(new Date(isoTime));
}

// The badge in each card's corner: what the strategy does with this chip.
function statusBadge(card: ChipCard): { text: string; className: string } {
  if (card.status === "used") return { text: `Played GW${card.usedIn}`, className: "chip" };
  const decision = card.decision!;
  if (decision.closeCall) return { text: "Close call", className: "chip warn" };
  if (decision.action === "play" && decision.playNow) return { text: "Play now", className: "chip good" };
  if (decision.action === "play") return { text: `Play GW${decision.week}`, className: "chip good" };
  if (decision.action === "save") return { text: "Save", className: "chip" };
  return { text: "Not needed", className: "chip" };
}

// One short line on how risky the chip is, in that chip's own terms.
function riskLine(card: ChipCard, snapshot: Snapshot): string | null {
  const risk = card.risk;
  if (risk.haulChance !== undefined) {
    const captain = risk.captainId ? snapshot.players[String(risk.captainId)]?.name : undefined;
    return `${captain ?? "Captain"}: ${Math.round(risk.haulChance * 100)}% chance of 10+ (30+ tripled), ${Math.round((risk.blankChance ?? 0) * 100)}% of 2 or fewer`;
  }
  if (risk.allBenchPlay !== undefined) return `${Math.round(risk.allBenchPlay * 100)}% chance all four bench players get on`;
  if (risk.changes !== undefined) return `${risk.changes} of your 15 would change`;
  return null;
}

// The value of saving the chip instead, so playing and saving can be compared at a glance.
function keepLine(card: ChipCard): string | null {
  const decision = card.decision;
  if (!decision || decision.action !== "play" || decision.keepValue === null) return null;
  const later = decision.laterWeek ? ` (best later week GW${decision.laterWeek})` : "";
  return `Saving it instead is worth about ${formatGain(decision.keepValue)} xP${later}`;
}

function ChipCardView({ card, snapshot }: { card: ChipCard; snapshot: Snapshot }) {
  const decision = card.decision;
  const week = card.status === "used" ? "Second half" : decision?.week ? `GW${decision.week}` : "None";
  const badge = statusBadge(card);
  const risk = riskLine(card, snapshot);
  const keep = keepLine(card);
  return (
    <section className={`card chip-card ${card.status}`}>
      <div className="card-head">
        <h2>{card.label}</h2>
        <span className={badge.className}>{badge.text}</span>
      </div>
      <div className="chip-card-stats">
        <span>
          <span className="muted">{decision?.action === "save" ? "Saved for" : "Week"}</span>
          <b className="num">{week}</b>
        </span>
        <span>
          <span className="muted">Adds</span>
          <b className="num">{decision?.gain === null || decision?.gain === undefined ? "n/a" : `${formatGain(decision.gain)} xP`}</b>
        </span>
      </div>
      {card.byWeek.length > 0 && <WeekBars card={card} />}
      <div className="chip-card-lines">
        {keep && <span>{keep}</span>}
        {risk && <span>{risk}</span>}
        {decision?.closeCall && <span className="bc-warn">Close call: playing and saving are within a couple of points. Your call.</span>}
        {card.quality === "far" && <span className="bc-warn">GW{decision?.week} is outside the next five gameweeks, so this is a rougher estimate</span>}
      </div>
      <span className="muted">{card.reason}</span>
    </section>
  );
}

// A small bar per remaining week of the half, tallest = best week. Fixed height so cards line up.
function WeekBars({ card }: { card: ChipCard }) {
  const top = Math.max(...card.byWeek.map((week) => week.gain), 0.1);
  return (
    <div className="chip-bars" aria-label={`${card.label} expected gain by gameweek`}>
      {card.byWeek.map((week) => (
        <span key={week.gameweek} className="chip-bar-slot" title={`GW${week.gameweek}: ${formatGain(week.gain)} xP`}>
          <span
            className={week.gameweek === card.decision?.week ? "chip-bar best" : "chip-bar"}
            style={{ height: `${Math.max(4, (Math.max(week.gain, 0) / top) * 100)}%` }}
          />
          <span className="chip-bar-label">{week.gameweek}</span>
        </span>
      ))}
    </div>
  );
}

// Known blank and double gameweeks, matches waiting for a date, and kick-offs not yet confirmed.
function FixtureWarningsCard({ warnings }: { warnings: FixtureWarnings }) {
  const nothing = warnings.weeks.length === 0 && warnings.unscheduled.length === 0 && warnings.provisional.length === 0;
  return (
    <section className="card">
      <div className="card-head"><h2>Blanks and doubles</h2><span className="muted">Rest of this half</span></div>
      {nothing && <p className="muted" style={{ margin: 0 }}>No blank or double gameweeks known yet, and every match has a date.</p>}
      <ul className="share-list">
        {warnings.weeks.map((week) => (
          <li key={week.gameweek} className="fixture-warning-row">
            <b className="num">GW{week.gameweek}</b>
            <span>
              {week.doubles.length > 0 && <span className="bc-accent">Double: {week.doubles.join(", ")}</span>}
              {week.doubles.length > 0 && week.blanks.length > 0 && " · "}
              {week.blanks.length > 0 && <span className="bc-warn">Blank: {week.blanks.join(", ")}</span>}
            </span>
          </li>
        ))}
      </ul>
      {warnings.unscheduled.length > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          Waiting for a new date (each will make a double for both clubs): {warnings.unscheduled.join(", ")}.
        </p>
      )}
      {warnings.provisional.length > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          Kick-off not confirmed: {warnings.provisional.map((item) => `${item.match} (GW${item.gameweek})`).join(", ")}.
        </p>
      )}
    </section>
  );
}
