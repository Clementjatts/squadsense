"use client";

// The Planner's squad sheet for the chosen gameweek, beside the pitch. It
// lists the whole 15-man squad: the week's transfers first, then the players
// kept. Every row is one fixed size, so a 14-move Wildcard and a single
// transfer fill the same panel. The panel is as tall as the pitch column and
// scrolls inside, so the pitch and the transfers are always on screen together.

import { AnimatePresence, motion } from "motion/react";
import { ClubKit } from "./ClubKit";
import { MadeMoveButton } from "./MadeMoveButton";
import { formatGain, formatXp } from "@/lib/format";
import { squadSheet, type MoveRow } from "@/lib/weekMoves";
import type { Player } from "@/lib/types";

type Props = {
  week: number;
  windowLength: number; // number of weeks in the plan, for the xP labels
  playingSquad: number[]; // the squad that plays the week, after its moves
  moves: { outId: number; inId: number }[];
  players: Record<string, Player>;
  chipLabel: string | null; // the week's chip, shown in the header
  readOnly: boolean; // Free Hit swaps come from the plan's one-week squad and can't be removed one by one
  isComingWeek: boolean; // only the coming week's moves can be marked as made on FPL
  markedOuts: number[];
  selectedId: number | null; // the player picked for replacing, lit up like on the pitch
  onRemove: (move: { outId: number; inId: number }) => void;
  onReplace: (playerId: number) => void; // same as clicking him on the pitch
};

// Shows the week's transfers, then the kept players, under one header with the chip and the count.
export function WeekMovesCard(props: Props) {
  const { week, windowLength, playingSquad, moves, players, chipLabel, readOnly, isComingWeek, markedOuts, selectedId, onRemove, onReplace } = props;
  const sheet = squadSheet(playingSquad, moves, players);
  const count = sheet.changes.length;

  return (
    <section className="card squad-sheet" aria-label={`GW${week} squad and transfers`}>
      <div className="card-head">
        <h2>GW{week} transfers</h2>
        <span className="squad-sheet-summary nowrap">
          {chipLabel && <span className="bc-set-tag">{chipLabel}</span>}
          <span className="muted">{count === 0 ? "None planned" : `${count} of 15 changed`}</span>
        </span>
      </div>
      <div className="squad-sheet-scroll">
        <h3 className="squad-sheet-label">
          <span>Transfers</span>
          <span className="num">{count}</span>
        </h3>
        {count === 0 && <div className="squad-sheet-row squad-sheet-none">No transfers yet. Pick Replace on a player below or click him on the pitch.</div>}
        <AnimatePresence initial={false}>
          {sheet.changes.map((change) => (
            <ChangeRow
              key={`${change.outId}-${change.inId}`}
              change={change}
              players={players}
              windowLength={windowLength}
              readOnly={readOnly}
              markable={isComingWeek && !readOnly}
              week={week}
              marked={markedOuts.includes(change.outId)}
              onRemove={() => onRemove(change)}
            />
          ))}
        </AnimatePresence>
        <h3 className="squad-sheet-label squad-sheet-kept-label">
          <span>Kept</span>
          <span className="num">{sheet.kept.length}</span>
        </h3>
        {sheet.kept.map((id) => (
          <KeptRow key={id} player={players[String(id)]} windowLength={windowLength} selected={selectedId === id} readOnly={readOnly} onReplace={() => onReplace(id)} />
        ))}
      </div>
    </section>
  );
}

type ChangeProps = {
  change: MoveRow;
  players: Record<string, Player>;
  windowLength: number;
  readOnly: boolean;
  markable: boolean;
  week: number;
  marked: boolean;
  onRemove: () => void;
};

// One transfer: position tag, the incoming player's shirt and name with the
// player going out under him, the xP the swap adds, and the move's buttons.
function ChangeRow({ change, players, windowLength, readOnly, markable, week, marked, onRemove }: ChangeProps) {
  const into = players[String(change.inId)];
  const out = players[String(change.outId)];
  return (
    <motion.div
      className="squad-sheet-row squad-sheet-change"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="squad-sheet-pos">{change.position}</span>
      <span className="squad-sheet-kit" aria-hidden="true">
        <ClubKit clubCode={into.team} isGoalkeeper={into.position === "GK"} width={26} />
      </span>
      <span className="squad-sheet-names">
        <span className="squad-sheet-name">
          <b>{into.name}</b> <span className="muted">{into.team}</span>
        </span>
        <span className="squad-sheet-sub">for {out.name} {out.team}</span>
      </span>
      <span className="squad-sheet-xp" title={`xP gained over the next ${windowLength} weeks`}>
        <b className={change.gain >= 0 ? "bc-accent" : "bc-warn"}>{formatGain(change.gain)}</b>
        <span className="muted">xP</span>
      </span>
      <span className="squad-sheet-actions">
        {markable && <MadeMoveButton gameweek={week} out={change.outId} into={change.inId} marked={marked} compact />}
        {!readOnly && (
          <button type="button" className="squad-sheet-link" onClick={onRemove} aria-label={`Remove ${out.name} to ${into.name} from the plan`}>
            Remove
          </button>
        )}
      </span>
    </motion.div>
  );
}

type KeptProps = { player: Player; windowLength: number; selected: boolean; readOnly: boolean; onReplace: () => void };

// One kept player: position tag, shirt, name and club, his xP over the plan's weeks, and Replace.
function KeptRow({ player, windowLength, selected, readOnly, onReplace }: KeptProps) {
  return (
    <div className={`squad-sheet-row squad-sheet-kept${selected ? " is-selected" : ""}`}>
      <span className="squad-sheet-pos">{player.position}</span>
      <span className="squad-sheet-kit" aria-hidden="true">
        <ClubKit clubCode={player.team} isGoalkeeper={player.position === "GK"} width={26} />
      </span>
      <span className="squad-sheet-names">
        <span className="squad-sheet-name">
          {player.name} <span className="muted">{player.team}</span>
        </span>
      </span>
      <span className="squad-sheet-xp" title={`xP over the next ${windowLength} weeks`}>
        <b>{formatXp(player.windowXp)}</b>
        <span className="muted">xP</span>
      </span>
      <span className="squad-sheet-actions">
        {!readOnly && (
          <button type="button" className="squad-sheet-link" data-opens-drawer onClick={onReplace} aria-pressed={selected}>
            Replace
          </button>
        )}
      </span>
    </div>
  );
}
