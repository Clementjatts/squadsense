// The home page's top row: the selected gameweek's projection above the
// five gameweek tiles (click one to plan that week), beside four tiles for
// the money and the plan as a whole. Every figure comes from the Planner's
// live plan, so it changes as you add or undo moves.

import { AnimatedNumber } from "../AnimatedNumber";
import { formation, rangeForWeek } from "@/lib/dashboard";
import { formatFreeTransfers, formatGain, formatPrice, formatXp } from "@/lib/format";
import type { WeekPlan } from "@/lib/planning";
import type { Snapshot } from "@/lib/types";
import { PLANNER_CHIP_LABELS as CHIP_LABELS, PLANNER_CHIP_SHORT as CHIP_SHORT } from "./chipLabels";

const MOST_FREE_TRANSFERS = 5; // FPL banks free transfers up to five

interface PlannerTopRowProps {
  snapshot: Snapshot;
  plans: WeekPlan[]; // one per gameweek in the window, from simulatePlan
  weekPlan: WeekPlan; // the selected gameweek's entry in plans
  gainOverNoMoves: number; // the plan's xP against keeping today's squad
  onChooseWeek: (week: number) => void;
}

export function PlannerTopRow({ snapshot, plans, weekPlan, gainOverNoMoves, onChooseWeek }: PlannerTopRowProps) {
  return (
    <div className="ds-grid pl-top">
      <ProjectionCard snapshot={snapshot} plans={plans} weekPlan={weekPlan} onChooseWeek={onChooseWeek} />
      <PlanTotalsCard snapshot={snapshot} plans={plans} weekPlan={weekPlan} gainOverNoMoves={gainOverNoMoves} />
    </div>
  );
}

// Why there's no range: none made yet, a later week, or an eleven the sync didn't simulate.
function rangeMissing(snapshot: Snapshot, weekPlan: WeekPlan): string {
  if (!snapshot.projectionRange) return "Range comes with the next sync";
  if (weekPlan.week !== snapshot.projectionRange.week) return `Range shows for GW${snapshot.projectionRange.week} only`;
  return "Range shows for the plan's own eleven";
}

// The big number for the selected week, the plan's totals, then the five gameweek tiles.
function ProjectionCard({ snapshot, plans, weekPlan, onChooseWeek }: Omit<PlannerTopRowProps, "gainOverNoMoves">) {
  const total = plans.reduce((sum, plan) => sum + plan.expectedPoints, 0);
  const best = plans.reduce((top, plan) => (plan.expectedPoints > top.expectedPoints ? plan : top), plans[0]);
  const hits = plans.reduce((sum, plan) => sum + plan.hitPoints, 0);
  const range = rangeForWeek(snapshot.projectionRange, weekPlan);
  return (
    <section className="ds-card" aria-label="Plan by gameweek">
      <div className="ds-card-head">
        <h1 className="ds-title">
          GW{weekPlan.week} projection
          <span className="ds-title-meta">Your plan, {formation(weekPlan.starters, snapshot.players)}</span>
        </h1>
        <span className="ds-head-note">
          {snapshot.squadSource === "model"
            ? "Model-picked squad until your picks go public. Nothing changes on FPL until you make it there."
            : "Test moves before you make them. Nothing changes on FPL until you make it there."}
        </span>
      </div>
      <div className="pl-projection">
        <div className="pl-projection-figure">
          <span className="ds-giant">
            <AnimatedNumber value={weekPlan.expectedPoints} format={formatXp} />
            <small>xP</small>
          </span>
          <div className="pl-projection-sub">
            <span className="ds-label">Projected points</span>
            <span className="ds-range" title="From 2,000 simulated weeks of your plan's eleven, checked against past seasons: about 8 weeks in 10 land in this range">
              {range ? <>8 weeks in 10: <b>{formatXp(range.low)} to {formatXp(range.high)}</b></> : rangeMissing(snapshot, weekPlan)}
            </span>
          </div>
        </div>
        <dl className="ds-facts pl-facts">
          <div>
            <dt>{plans.length}-week total</dt>
            <dd>{formatXp(total)}</dd>
          </div>
          <div>
            <dt>Best week</dt>
            <dd>GW{best.week}</dd>
          </div>
          <div>
            <dt>Hits planned</dt>
            <dd className={hits > 0 ? "ds-warn" : undefined}>{hits > 0 ? `-${hits}` : "None"}</dd>
          </div>
        </dl>
      </div>
      <div className="pl-weeks">
        {plans.map((plan) => <WeekTile key={plan.week} snapshot={snapshot} plan={plan} selected={plan.week === weekPlan.week} onChoose={onChooseWeek} />)}
      </div>
    </section>
  );
}

// One gameweek's tile: its chip or a double, its xP, transfers and free transfers. Click to plan that week.
function WeekTile({ snapshot, plan, selected, onChoose }: { snapshot: Snapshot; plan: WeekPlan; selected: boolean; onChoose: (week: number) => void }) {
  return (
    <button type="button" className="week-card" aria-pressed={selected} onClick={() => onChoose(plan.week)}>
      <span className="week-card-top">
        <span className="week-card-gw">GW{plan.week}</span>
        {plan.chip ? (
          <span className="chip good" title={CHIP_LABELS[plan.chip]}>
            <span className="week-chip-long">{CHIP_LABELS[plan.chip]}</span>
            <span className="week-chip-short" aria-hidden="true">{CHIP_SHORT[plan.chip]}</span>
          </span>
        ) : (
          snapshot.doubles[String(plan.week)]?.length > 0 && <span className="chip good">Double</span>
        )}
      </span>
      <span className="week-card-xp">
        <AnimatedNumber value={plan.expectedPoints} format={formatXp} />
        <span className="week-card-unit">xP</span>
      </span>
      <span className="week-card-meta">
        {plan.transfersMade === 0 ? "No transfers" : `${plan.transfersMade} transfer${plan.transfersMade > 1 ? "s" : ""}`} · Free{" "}
        {formatFreeTransfers(plan.freeTransfersBefore)}
        {plan.hitPoints > 0 && <b className="bc-warn"> · -{plan.hitPoints}</b>}
      </span>
    </button>
  );
}

// "Uses 2", "Uses 3, -4 hit", "Rolls them" or "Unlimited with the chip" for the selected week.
function transfersNote(week: WeekPlan): string {
  if (week.chip === "wildcard" || week.chip === "freehit") return "Unlimited with the chip";
  if (week.transfersMade === 0) return "Plan rolls them";
  return `Plan uses ${week.transfersMade}${week.hitPoints > 0 ? `, -${week.hitPoints} hit` : ""}`;
}

// Bank and free transfers for the selected week, then what the whole plan gains and costs.
function PlanTotalsCard({ snapshot, plans, weekPlan, gainOverNoMoves }: Omit<PlannerTopRowProps, "onChooseWeek">) {
  const free = weekPlan.freeTransfersBefore;
  const hits = plans.reduce((sum, plan) => sum + plan.hitPoints, 0);
  return (
    <section className="ds-card" aria-label="Money and plan totals">
      <div className="ds-card-head">
        <h2 className="ds-title">This plan</h2>
        <span className="ds-head-note">Updates as you plan</span>
      </div>
      <div className="ds-tiles pl-tiles">
        <div className="ds-tile">
          <span className="ds-label">Bank after GW{weekPlan.week}</span>
          <span className="ds-tile-value">
            {/* Prices are whole tenths, so round the in-between values before formatting. */}
            <AnimatedNumber value={weekPlan.bankAfter} format={(value) => formatPrice(Math.round(value))} />
          </span>
          <span className="ds-tile-note">Now {formatPrice(snapshot.bank)}, squad value {formatPrice(snapshot.squadValue)}</span>
        </div>
        <div className="ds-tile">
          <span className="ds-label">Free transfers</span>
          <span className="ds-tile-value">
            {formatFreeTransfers(free)}
            {free !== null && (
              <span className="ds-pips" aria-hidden="true">
                {Array.from({ length: MOST_FREE_TRANSFERS }, (_, index) => <span key={index} className={index < free ? "ds-pip ds-pip-on" : "ds-pip"} />)}
              </span>
            )}
          </span>
          <span className="ds-tile-note">{transfersNote(weekPlan)}</span>
        </div>
        <div className="ds-tile">
          <span className="ds-label">Vs no moves</span>
          <span className="ds-tile-value bc-accent">
            <AnimatedNumber value={gainOverNoMoves} format={(value) => `${formatGain(value)} xP`} />
          </span>
          <span className="ds-tile-note">Against keeping your squad for {plans.length} gameweeks</span>
        </div>
        <div className="ds-tile">
          <span className="ds-label">Points hit</span>
          <span className={hits === 0 ? "ds-tile-value" : "ds-tile-value bc-warn"}>{hits === 0 ? "0" : `-${hits}`}</span>
          <span className="ds-tile-note">4 for each extra transfer</span>
        </div>
      </div>
    </section>
  );
}
