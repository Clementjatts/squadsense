// The selected gameweek's three decisions: transfers, captain and chip,
// with the controls to change the last two. Everything comes from the
// Planner's live plan, which is what you follow. The only sureness figures
// shown are ones the sync computes for the coming week: how often its noisy
// re-solves made each move, and the captain's calibrated chance of 10+.
// The budget check and Apply to FPL sit at the bottom (`footer`).

import Link from "next/link";
import type { ReactNode } from "react";
import { formatGain, formatXp } from "@/lib/format";
import { moveShares, nextFixtures } from "@/lib/dashboard";
import type { PlannedChips, PlannedMove, PlannerChip, WeekPlan } from "@/lib/planning";
import type { ChipCard, Snapshot } from "@/lib/types";
import { PLANNER_CHIP_LABELS } from "./chipLabels";

interface WeekDecisionsCardProps {
  snapshot: Snapshot;
  weekPlan: WeekPlan;
  weekMoves: PlannedMove[]; // the selected week's transfers
  isComingWeek: boolean;
  yourOwn: boolean; // the plan has changes of your own, so it isn't the sync's plan as made
  markedOuts: number[]; // players marked "Done on FPL" as sold in the coming week
  markError: string | null; // why the marks couldn't be read, if they couldn't
  madeLine: string | null; // "Already made on FPL: ..." for the coming week, from the server
  chipOptions: PlannerChip[]; // chips you can pick this week
  chips: PlannedChips;
  onChangeChips: (next: PlannedChips) => void;
  onUseHighestXp: (() => void) | null; // set when you picked this week's captain yourself
  pickedCaptainName: string | null; // your pick, when he isn't in this week's best eleven
  footer: ReactNode;
}

export function WeekDecisionsCard(props: WeekDecisionsCardProps) {
  const { snapshot, weekPlan, footer } = props;
  return (
    <section className="ds-card pl-decisions-card" aria-label={`GW${weekPlan.week} decisions`}>
      <div className="ds-card-head">
        <h2 className="ds-title">GW{weekPlan.week} decisions</h2>
        <Link href="/deadline" className="ds-head-link">Deadline room</Link>
      </div>
      <div className="ds-decisions">
        <TransferBlock {...props} />
        <CaptainBlock snapshot={snapshot} week={weekPlan} isComingWeek={props.isComingWeek} onUseHighestXp={props.onUseHighestXp} pickedCaptainName={props.pickedCaptainName} />
        <ChipBlock snapshot={snapshot} week={weekPlan} options={props.chipOptions} chips={props.chips} onChange={props.onChangeChips} />
      </div>
      <div className="pl-decisions-foot">{footer}</div>
    </section>
  );
}

// The small heading of one decision: its name and a status tag.
function DecisionHead({ label, status, tone }: { label: string; status: string; tone: "accent" | "warn" | "plain" }) {
  return (
    <div className="ds-decision-head">
      <span className="ds-label">{label}</span>
      <span className={`ds-status ds-status-${tone}`}>{status}</span>
    </div>
  );
}

// A labelled bar for a share from 0 to 1, with the number after it when given.
function Meter({ label, share, value, title }: { label: string; share: number; value?: string; title?: string }) {
  return (
    <div className={value ? "ds-meter ds-meter-valued" : "ds-meter"} title={title}>
      <span className="ds-meter-label">{label}</span>
      <span className="ds-meter-track">
        <span className="ds-meter-fill" style={{ width: `${Math.round(Math.min(1, Math.max(0, share)) * 100)}%` }} />
      </span>
      {value && <span className="ds-meter-value">{value}</span>}
    </div>
  );
}

const SHARE_ROWS = 3; // a Wildcard's long list stays in the squad sheet below

// How sure the plan is of each move: one row per move with the share of the
// sync's noisy re-runs that made it this week. Past three, a count of the rest.
function MoveShares({ shares, snapshot }: { shares: { out: number; in: number; share: number; runs: number }[]; snapshot: Snapshot }) {
  const name = (id: number) => snapshot.players[String(id)]?.name ?? `#${id}`;
  const hidden = shares.length - SHARE_ROWS;
  return (
    <div className="ds-shares">
      <span className="ds-alt-role">How sure: share of {shares[0].runs} re-runs with noisy xP that agree</span>
      {shares.slice(0, SHARE_ROWS).map((move) => (
        <Meter
          key={`${move.out}-${move.in}`}
          label={`${name(move.out)} → ${name(move.in)}`}
          share={move.share}
          value={`${Math.round(move.share * 100)}%`}
          title={`Made this week in ${Math.round(move.share * move.runs)} of ${move.runs} re-runs with noisy xP`}
        />
      ))}
      {hidden > 0 && <span className="ds-decision-note">{hidden} more in the squad sheet below</span>}
    </div>
  );
}

// One line naming this week's moves: "Raya → Trafford", "3 transfers" or "Roll the transfer".
function planHeadline(week: WeekPlan, moves: PlannedMove[], snapshot: Snapshot, isComingWeek: boolean): string {
  const name = (id: number) => snapshot.players[String(id)]?.name ?? `#${id}`;
  if (week.chip === "freehit") return "Free Hit squad";
  if (moves.length === 0) return isComingWeek && snapshot.madeMoves?.length ? "No more transfers" : "Roll the transfer";
  if (moves.length === 1) return `${name(moves[0].outId)} → ${name(moves[0].inId)}`;
  return `${moves.length} transfers`;
}

// The sync plan's own entries for this week's moves, or null when any move is a change of your own.
function planMovesFor(moves: PlannedMove[], week: number, snapshot: Snapshot) {
  const planMoves = snapshot.solverPlan?.weeks.find((each) => each.gameweek === week)?.moves ?? [];
  const found = moves.map((move) => planMoves.find((each) => each.out === move.outId && each.in === move.inId));
  return found.every((move) => move !== undefined) ? found : null;
}

// Where this week's transfers stand: all marked on FPL, still to make, planned for later, or none.
function transferStatus(moves: PlannedMove[], isComingWeek: boolean, markedOuts: number[]): { status: string; tone: "accent" | "warn" | "plain" } {
  if (moves.length === 0) return { status: "None", tone: "plain" };
  if (!isComingWeek) return { status: "Planned", tone: "plain" };
  if (moves.every((move) => markedOuts.includes(move.outId))) return { status: "Done on FPL", tone: "accent" };
  return { status: "To make", tone: "warn" };
}

// This week's transfers, or the best single move when there's no five-week plan.
// Each move's "Done on FPL" button is in the squad sheet below.
function TransferBlock({ snapshot, weekPlan, weekMoves, isComingWeek, yourOwn, markedOuts, markError, madeLine }: WeekDecisionsCardProps) {
  if (!snapshot.solverPlan && !yourOwn) return <SuggestionBlock snapshot={snapshot} />;
  const planMoves = planMovesFor(weekMoves, weekPlan.week, snapshot);
  const value = planMoves ? planMoves.reduce((sum, move) => sum + (move?.value ?? 0), 0) : null;
  const shares = planMoves && isComingWeek && !yourOwn
    ? moveShares(planMoves as { out: number; in: number; sameWeekShare?: number }[], snapshot.solverPlan?.sensitivity?.runs)
    : null;
  const { status, tone } = transferStatus(weekMoves, isComingWeek, markedOuts);
  return (
    <div className="ds-decision">
      <DecisionHead label="Transfers" status={status} tone={tone} />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{planHeadline(weekPlan, weekMoves, snapshot, isComingWeek)}</span>
        {weekMoves.length > 0 && value !== null && <span className="ds-gain">{formatGain(value)} xP</span>}
      </div>
      <span className="ds-decision-note">
        {yourOwn ? "Includes changes of your own. " : "From your five-week plan. "}
        <Link href="/plan">See why</Link>
      </span>
      {shares && <MoveShares shares={shares} snapshot={snapshot} />}
      {isComingWeek && madeLine && <span className="ds-decision-note">{madeLine}</span>}
      {isComingWeek && markError && <span className="ds-warn">{markError}</span>}
    </div>
  );
}

// Without a five-week plan (a model-picked squad): the best single transfer, if any.
function SuggestionBlock({ snapshot }: { snapshot: Snapshot }) {
  const move = snapshot.suggestions[0];
  return (
    <div className="ds-decision">
      <DecisionHead label="Transfer" status={move ? (move.advice === "make" ? "Make it" : "Roll") : "None"} tone={move?.advice === "make" ? "warn" : "plain"} />
      <div className="ds-decision-main">
        <span className="ds-decision-name">
          {move ? `${snapshot.players[String(move.out)].name} → ${snapshot.players[String(move.in)].name}` : "No move needed"}
        </span>
        {move && <span className="ds-gain">{formatGain(move.gain)} xP</span>}
      </div>
      <span className="ds-decision-note">
        {move
          ? `${move.priceNote ?? `Over ${snapshot.weeks.length} gameweeks`}. ${move.advice === "make" ? "Worth making now." : "Worth less than rolling the transfer."}`
          : snapshot.squadSource === "model" ? "This squad is already the model's best pick" : "No single transfer beats your squad"}
      </span>
    </div>
  );
}

const ALTERNATIVE_ROLES = ["Vice captain", "Also strong"];

interface CaptainBlockProps {
  snapshot: Snapshot;
  week: WeekPlan;
  isComingWeek: boolean;
  onUseHighestXp: (() => void) | null;
  pickedCaptainName: string | null;
}

// The week's captain, his fixture, then the vice and the next best starter.
// The safety and chance of 10+ come from the sync's captain options, which
// only cover the coming week's plan eleven.
function CaptainBlock({ snapshot, week, isComingWeek, onUseHighestXp, pickedCaptainName }: CaptainBlockProps) {
  const xpOf = (id: number) => snapshot.players[String(id)]?.xp[String(week.week)] ?? 0;
  const captain = snapshot.players[String(week.captain)];
  if (!captain) return null;
  const option = isComingWeek ? snapshot.captainOptions.find((each) => each.playerId === week.captain) : undefined;
  const fixture = nextFixtures(snapshot, captain, 1)[0];
  const alsoStrong = week.starters.filter((id) => id !== week.captain && id !== week.viceCaptain).sort((a, b) => xpOf(b) - xpOf(a))[0];
  const others = [week.viceCaptain, alsoStrong].filter((id) => id !== undefined);
  const status = week.captainChosen ? "Your pick" : option?.safety ?? "Highest xP";
  return (
    <div className="ds-decision">
      <DecisionHead label={week.chip === "3xc" ? "Triple captain" : "Captain"} status={status} tone="plain" />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{captain.name}</span>
        {onUseHighestXp && <button type="button" className="btn pl-decision-btn" onClick={onUseHighestXp}>Use highest xP</button>}
        <span className="ds-gain ds-gain-plain">{formatXp(xpOf(week.captain))} xP</span>
      </div>
      <span className="ds-decision-note">
        {captain.team}
        {isComingWeek && fixture ? ` v ${fixture.label.replace(/ ([HA])$/, " ($1)")}` : ""}
      </span>
      {pickedCaptainName && <span className="ds-warn ds-decision-note">{pickedCaptainName} isn&apos;t in this week&apos;s best eleven</span>}
      {option && (
        <Meter
          label={`${Math.round(option.haulChance * 100)}% chance of 10+`}
          share={option.haulChance}
          title="From 4,000 simulated matches using the model's rates, calibrated against past captain picks"
        />
      )}
      <div className="ds-alternatives">
        {others.map((id, index) => (
          <div key={id} className="ds-alt">
            <span className="ds-alt-role">{ALTERNATIVE_ROLES[index]}</span>
            <span className="ds-alt-name">{snapshot.players[String(id)]?.name ?? `#${id}`}</span>
            <span className="ds-alt-xp">{formatXp(xpOf(id))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ChipBlockProps {
  snapshot: Snapshot;
  week: WeekPlan;
  options: PlannerChip[];
  chips: PlannedChips;
  onChange: (next: PlannedChips) => void;
}

// The chip played this week, with the picker to change it. The reason and
// gain come from the chip strategy when it plays the same chip that week.
function ChipBlock({ snapshot, week, options, chips, onChange }: ChipBlockProps) {
  const card = week.chip ? snapshot.chipPlan.cards.find((each) => each.chip === week.chip) : undefined;
  const planned = card?.decision?.action === "play" && card.decision.week === week.week ? card : undefined;
  const closeCall = planned?.decision?.closeCall;
  const note = week.chip ? (planned ? chipReason(snapshot, planned, week) : "Picked in your plan") : "Your chips are worth more in later gameweeks";
  return (
    <div className={week.chip ? "ds-decision ds-decision-lit" : "ds-decision"}>
      <DecisionHead label="Chip" status={week.chip ? (closeCall ? "Close call" : "Play") : "Save"} tone={week.chip ? (closeCall ? "warn" : "accent") : "plain"} />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{week.chip ? card?.label ?? PLANNER_CHIP_LABELS[week.chip] : "None this week"}</span>
        {planned && <span className="ds-gain">{formatGain(planned.decision?.gain ?? 0)} xP</span>}
        <ChipPicker options={options} chips={chips} week={week.week} onChange={onChange} />
      </div>
      <span className="ds-decision-note" title={note}>{note}</span>
    </div>
  );
}

// One short line on why. For Bench Boost, how many of the week's subs have a match.
function chipReason(snapshot: Snapshot, chip: ChipCard, week: WeekPlan): string {
  if (chip.chip !== "bboost") return chip.reason;
  const playing = week.bench.filter((id) => {
    const team = snapshot.fixtureTicker.teams.find((candidate) => candidate.id === snapshot.players[String(id)]?.teamId);
    return (team?.matches[String(week.week)] ?? []).length > 0;
  }).length;
  return playing === week.bench.length ? `All ${week.bench.length} subs have a match this week` : `${playing} of your ${week.bench.length} subs have a match this week`;
}

// Pick a chip for the selected week. Choosing one moves it off any other week, since each chip plays once.
function ChipPicker({ options, chips, week, onChange }: { options: PlannerChip[]; chips: PlannedChips; week: number; onChange: (next: PlannedChips) => void }) {
  if (options.length === 0) return null;
  function choose(value: string) {
    const next: PlannedChips = {};
    for (const [otherWeek, chip] of Object.entries(chips)) {
      if (Number(otherWeek) !== week && chip !== value) next[Number(otherWeek)] = chip;
    }
    if (value) next[week] = value as PlannerChip;
    onChange(next);
  }
  return (
    <select className="bc-select pl-chip-select" aria-label="Chip this week" value={chips[week] ?? ""} onChange={(event) => choose(event.target.value)}>
      <option value="">No chip</option>
      {options.map((chip) => <option key={chip} value={chip}>{PLANNER_CHIP_LABELS[chip]}</option>)}
    </select>
  );
}
