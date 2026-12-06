// "This week": the three decisions for the coming deadline: transfers,
// captain and chip. All three come from the plan as the Transfer Planner
// shows it (lib/plannedWeek.ts), which is what you follow, so this card
// and the Planner always name the same moves, captain and chip.

import { MadeMoveButton } from "@/components/MadeMoveButton";
import { formatGain, formatXp } from "@/lib/format";
import { nextFixtures } from "@/lib/dashboard";
import { alreadyMadeLine } from "@/lib/madeMoves";
import type { PlannedWeeks } from "@/lib/plannedWeek";
import type { WeekPlan } from "@/lib/planning";
import Link from "next/link";
import type { ChipCard, Snapshot } from "@/lib/types";

type Marks = { marked: Set<number>; error: string | null };

export function ThisWeekCard({ snapshot, planned, marks }: { snapshot: Snapshot; planned: PlannedWeeks; marks: Marks }) {
  return (
    <section className="bc-card bc-thisweek">
      <div className="bc-thisweek-head">
        <span className="bc-title">THIS WEEK</span>
        <Link href="/deadline" className="bc-eyebrow bc-accent">DEADLINE ROOM</Link>
      </div>
      <TransferBlock snapshot={snapshot} planned={planned} marks={marks} />
      <CaptainBlock snapshot={snapshot} week={planned.weeks[0]} />
      <ChipBlock snapshot={snapshot} week={planned.weeks[0]} />
    </section>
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

// What the coming week's moves add over five weeks, from the plan's own
// move values. Null for changes of your own, which have no such value.
function movesValue(planned: PlannedWeeks, snapshot: Snapshot): number | null {
  const planMoves = snapshot.solverPlan?.weeks[0]?.moves ?? [];
  const values = planned.firstWeekMoves.map((move) => planMoves.find((each) => each.out === move.outId && each.in === move.inId)?.value);
  return values.every((value) => value !== undefined) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
}

// This week's transfers from the Planner, or the best single move when there's no plan.
// A single move gets its "Done on FPL" button here; several are marked on the Planner or the Plan page.
function TransferBlock({ snapshot, planned, marks }: { snapshot: Snapshot; planned: PlannedWeeks; marks: Marks }) {
  const week = planned.weeks[0];
  if (snapshot.solverPlan || planned.yourOwn) {
    const moves = planned.firstWeekMoves;
    const value = movesValue(planned, snapshot);
    const made = alreadyMadeLine(snapshot.madeMoves, (id) => snapshot.players[String(id)]?.name ?? `#${id}`);
    const only = week.chip !== "freehit" && moves.length === 1 ? moves[0] : null;
    return (
      <div className="bc-decision">
        <span className="bc-eyebrow bc-accent">TRANSFERS</span>
        <div className="bc-decision-main">
          <div className="bc-decision-text">
            <span className="bc-decision-name bc-decision-name-small">{planHeadline(week, planned, snapshot)}</span>
            <span className="bc-note bc-one-line">
              {planned.yourOwn
                ? <Link href="/planner" className="bc-accent">Your own changes in the Planner</Link>
                : <>From your five-week plan · <Link href="/plan" className="bc-accent">see why</Link></>}
            </span>
          </div>
          {moves.length > 0 && value !== null && <span className="bc-decision-number bc-decision-number-small">{formatGain(value)}</span>}
        </div>
        {made && <span className="bc-note made-move-line">{made}</span>}
        {only && <MadeMoveButton gameweek={week.week} out={only.outId} into={only.inId} marked={marks.marked.has(only.outId)} />}
        {marks.error && <span className="bc-warn">{marks.error}</span>}
      </div>
    );
  }
  const move = snapshot.suggestions[0];
  return (
    <div className="bc-decision">
      <span className="bc-eyebrow bc-accent">TRANSFER</span>
      {move ? (
        <div className="bc-decision-main">
          <div className="bc-decision-text">
            <span className="bc-decision-name bc-decision-name-small">
              {snapshot.players[String(move.out)].name} → {snapshot.players[String(move.in)].name}
            </span>
            <span className="bc-note bc-one-line">
              {move.priceNote ?? `Over ${snapshot.weeks.length} gameweeks`} · {move.advice === "make" ? "worth making now" : "worth less than rolling the transfer"}
            </span>
          </div>
          <span className="bc-decision-number bc-decision-number-small">{formatGain(move.gain)}</span>
        </div>
      ) : (
        <div className="bc-decision-text">
          <span className="bc-decision-name bc-decision-name-small">No move needed</span>
          <span className="bc-note bc-one-line">
            {snapshot.squadSource === "model" ? "This squad is already the model's best pick" : "No single transfer beats your squad"}
          </span>
        </div>
      )}
    </div>
  );
}

const ALTERNATIVE_ROLES = ["VICE CAPTAIN", "ALSO STRONG"];

// The Planner's captain for the coming week, his fixture, then the vice and
// the next best starter as bars. The safety and haul notes come from the
// sync's captain options when it scored him (it scores the plan's eleven).
function CaptainBlock({ snapshot, week }: { snapshot: Snapshot; week: WeekPlan }) {
  const xpOf = (id: number) => snapshot.players[String(id)]?.xp[String(week.week)] ?? 0;
  const captain = snapshot.players[String(week.captain)];
  if (!captain) return null;
  const option = snapshot.captainOptions.find((each) => each.playerId === week.captain);
  const fixture = nextFixtures(snapshot, captain, 1)[0];
  const alsoStrong = week.starters.filter((id) => id !== week.captain && id !== week.viceCaptain).sort((a, b) => xpOf(b) - xpOf(a))[0];
  const others = [week.viceCaptain, alsoStrong].filter((id) => id !== undefined);
  const odds = option ? ` · ${option.safety.toLowerCase()} · ${Math.round(option.haulChance * 100)}% for 10+` : "";
  return (
    <div className="bc-decision">
      <span className="bc-eyebrow bc-accent">{week.chip === "3xc" ? "TRIPLE CAPTAIN" : "CAPTAIN"}</span>
      <div className="bc-decision-main">
        <div className="bc-decision-text">
          <span className="bc-decision-name">{captain.name}</span>
          <span className="bc-note bc-one-line">
            {captain.team}
            {fixture ? ` v ${fixture.label.replace(/ ([HA])$/, " ($1)")}` : ""}{odds}
          </span>
        </div>
        <span className="bc-decision-number">{formatXp(xpOf(week.captain))}</span>
      </div>
      <div className="bc-alternatives">
        {others.map((id, index) => (
          <div key={id} className="bc-alt">
            <span className="bc-alt-role">{ALTERNATIVE_ROLES[index]}</span>
            <span className="bc-alt-name">{snapshot.players[String(id)]?.name ?? `#${id}`}</span>
            <span className="bc-alt-track">
              <span className="bc-alt-fill" style={{ width: `${Math.round((xpOf(id) / (xpOf(week.captain) || 1)) * 100)}%` }} />
            </span>
            <b className="bc-alt-xp">{formatXp(xpOf(id))}</b>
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
  return (
    <div className="bc-decision">
      <span className="bc-eyebrow bc-accent">CHIP TO PLAY</span>
      {week.chip ? (
        <div className="bc-decision-main">
          <div className="bc-decision-text">
            <span className="bc-decision-name bc-decision-name-small">{card?.label ?? CHIP_LABELS[week.chip]}</span>
            <span className="bc-note bc-one-line">{planned ? chipReason(snapshot, planned, week) : "Picked in your Planner"}</span>
          </div>
          {planned && <span className="bc-decision-number bc-decision-number-small">{formatGain(planned.decision?.gain ?? 0)}</span>}
        </div>
      ) : (
        <div className="bc-decision-text">
          <span className="bc-decision-name bc-decision-name-small">None this week</span>
          <span className="bc-note bc-one-line">Your chips are worth more in later gameweeks</span>
        </div>
      )}
    </div>
  );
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
