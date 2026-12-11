// "This week": the three decisions for the coming deadline: transfers,
// captain and chip. All three come from the plan as the Transfer Planner
// shows it (lib/plannedWeek.ts), which is what you follow, so this card
// and the Planner always name the same moves, captain and chip. The only
// sureness figures shown are ones the sync computes: how often its noisy
// re-solves made each move, and the captain's calibrated chance of 10+.

import Link from "next/link";
import { MadeMoveButton } from "@/components/MadeMoveButton";
import { formatGain, formatXp } from "@/lib/format";
import { moveShares, nextFixtures } from "@/lib/dashboard";
import { alreadyMadeLine } from "@/lib/madeMoves";
import type { PlannedWeeks } from "@/lib/plannedWeek";
import type { WeekPlan } from "@/lib/planning";
import type { ChipCard, Snapshot } from "@/lib/types";

type Marks = { marked: Set<number>; error: string | null };

export function ThisWeekCard({ snapshot, planned, marks }: { snapshot: Snapshot; planned: PlannedWeeks; marks: Marks }) {
  return (
    <section className="ds-card ds-thisweek">
      <div className="ds-card-head">
        <h2 className="ds-title">This week</h2>
        <Link href="/deadline" className="ds-head-link">Deadline room</Link>
      </div>
      <div className="ds-decisions">
        <TransferBlock snapshot={snapshot} planned={planned} marks={marks} />
        <CaptainBlock snapshot={snapshot} week={planned.weeks[0]} />
        <ChipBlock snapshot={snapshot} week={planned.weeks[0]} />
      </div>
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

const SHARE_ROWS = 3; // a Wildcard's long list stays on the Planner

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
      {hidden > 0 && <span className="ds-decision-note">{hidden} more on the <Link href="/planner">Planner</Link></span>}
    </div>
  );
}

// One line naming this week's moves: "Raya → Trafford", "3 transfers" or "Roll the transfer".
function planHeadline(week: WeekPlan, planned: PlannedWeeks, snapshot: Snapshot): string {
  const name = (id: number) => snapshot.players[String(id)]?.name ?? `#${id}`;
  const moves = planned.firstWeekMoves;
  if (week.chip === "freehit") return "Free Hit squad";
  if (moves.length === 0) return snapshot.madeMoves?.length ? "No more transfers" : "Roll the transfer";
  if (moves.length === 1) return `${name(moves[0].outId)} → ${name(moves[0].inId)}`;
  return `${moves.length} transfers`;
}

// The plan's own entries for this week's moves, or null when any move is a change of your own.
function planMovesFor(planned: PlannedWeeks, snapshot: Snapshot) {
  const planMoves = snapshot.solverPlan?.weeks[0]?.moves ?? [];
  const found = planned.firstWeekMoves.map((move) => planMoves.find((each) => each.out === move.outId && each.in === move.inId));
  return found.every((move) => move !== undefined) ? found : null;
}

// Where this week's transfers stand: all marked on FPL, still to make, or none.
function transferStatus(planned: PlannedWeeks, marks: Marks): { status: string; tone: "accent" | "warn" | "plain" } {
  const moves = planned.firstWeekMoves;
  if (moves.length === 0) return { status: "None", tone: "plain" };
  if (moves.every((move) => marks.marked.has(move.outId))) return { status: "Done on FPL", tone: "accent" };
  return { status: "To make", tone: "warn" };
}

// This week's transfers from the Planner, or the best single move when there's no plan.
// A single move gets its "Done on FPL" button here; several are marked on the Planner or the Plan page.
function TransferBlock({ snapshot, planned, marks }: { snapshot: Snapshot; planned: PlannedWeeks; marks: Marks }) {
  const week = planned.weeks[0];
  if (!snapshot.solverPlan && !planned.yourOwn) return <SuggestionBlock snapshot={snapshot} />;
  const moves = planned.firstWeekMoves;
  const planMoves = planMovesFor(planned, snapshot);
  const value = planMoves ? planMoves.reduce((sum, move) => sum + (move?.value ?? 0), 0) : null;
  const shares = planMoves && !planned.yourOwn ? moveShares(planMoves as { out: number; in: number; sameWeekShare?: number }[], snapshot.solverPlan?.sensitivity?.runs) : null;
  const made = alreadyMadeLine(snapshot.madeMoves, (id) => snapshot.players[String(id)]?.name ?? `#${id}`);
  const only = week.chip !== "freehit" && moves.length === 1 ? moves[0] : null;
  const { status, tone } = transferStatus(planned, marks);
  return (
    <div className="ds-decision">
      <DecisionHead label="Transfers" status={status} tone={tone} />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{planHeadline(week, planned, snapshot)}</span>
        {moves.length > 0 && value !== null && <span className="ds-gain">{formatGain(value)} xP</span>}
      </div>
      <span className="ds-decision-note">
        {planned.yourOwn
          ? <Link href="/planner">Your own changes in the Planner</Link>
          : <>From your five-week plan. <Link href="/plan">See why</Link></>}
      </span>
      {shares && <MoveShares shares={shares} snapshot={snapshot} />}
      {made && <span className="ds-decision-note">{made}</span>}
      {only && <MadeMoveButton gameweek={week.week} out={only.outId} into={only.inId} marked={marks.marked.has(only.outId)} />}
      {marks.error && <span className="ds-warn">{marks.error}</span>}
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

// The Planner's captain for the coming week, his fixture, then the vice and
// the next best starter as bars. The safety and chance of 10+ come from the
// sync's captain options when it scored him (it scores the plan's eleven).
function CaptainBlock({ snapshot, week }: { snapshot: Snapshot; week: WeekPlan }) {
  const xpOf = (id: number) => snapshot.players[String(id)]?.xp[String(week.week)] ?? 0;
  const captain = snapshot.players[String(week.captain)];
  if (!captain) return null;
  const option = snapshot.captainOptions.find((each) => each.playerId === week.captain);
  const fixture = nextFixtures(snapshot, captain, 1)[0];
  const alsoStrong = week.starters.filter((id) => id !== week.captain && id !== week.viceCaptain).sort((a, b) => xpOf(b) - xpOf(a))[0];
  const others = [week.viceCaptain, alsoStrong].filter((id) => id !== undefined);
  return (
    <div className="ds-decision">
      <DecisionHead label={week.chip === "3xc" ? "Triple captain" : "Captain"} status={option?.safety ?? "From your plan"} tone="plain" />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{captain.name}</span>
        <span className="ds-gain ds-gain-plain">{formatXp(xpOf(week.captain))} xP</span>
      </div>
      <span className="ds-decision-note">
        {captain.team}
        {fixture ? ` v ${fixture.label.replace(/ ([HA])$/, " ($1)")}` : ""}
      </span>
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

// The chip the Planner plays this week, or a note to save them. The reason
// and gain come from the chip plan when it plays the same chip now.
function ChipBlock({ snapshot, week }: { snapshot: Snapshot; week: WeekPlan }) {
  const card = week.chip ? snapshot.chipPlan.cards.find((each) => each.chip === week.chip) : undefined;
  const planned = card?.decision?.action === "play" && card.decision.playNow ? card : undefined;
  const closeCall = planned?.decision?.closeCall;
  return (
    <div className={week.chip ? "ds-decision ds-decision-lit" : "ds-decision"}>
      <DecisionHead label="Chip" status={week.chip ? (closeCall ? "Close call" : "Play now") : "Save"} tone={week.chip ? (closeCall ? "warn" : "accent") : "plain"} />
      <div className="ds-decision-main">
        <span className="ds-decision-name">{week.chip ? card?.label ?? CHIP_LABELS[week.chip] : "None this week"}</span>
        {planned && <span className="ds-gain">{formatGain(planned.decision?.gain ?? 0)} xP</span>}
      </div>
      <ChipNote text={week.chip ? (planned ? chipReason(snapshot, planned, week) : "Picked in your Planner") : "Your chips are worth more in later gameweeks"} />
    </div>
  );
}

// The chip's reason on one line; hovering shows all of it when it's cut short.
function ChipNote({ text }: { text: string }) {
  return <span className="ds-decision-note" title={text}>{text}</span>;
}

const CHIP_LABELS: Record<NonNullable<WeekPlan["chip"]>, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard" };

// One short line on why. For Bench Boost, how many of the Planner's subs have a match.
function chipReason(snapshot: Snapshot, chip: ChipCard, week: WeekPlan): string {
  if (chip.chip !== "bboost") return chip.reason;
  const playing = week.bench.filter((id) => {
    const team = snapshot.fixtureTicker.teams.find((candidate) => candidate.id === snapshot.players[String(id)]?.teamId);
    return (team?.matches[String(week.week)] ?? []).length > 0;
  }).length;
  return playing === week.bench.length ? `All ${week.bench.length} subs have a match this week` : `${playing} of your ${week.bench.length} subs have a match this week`;
}
