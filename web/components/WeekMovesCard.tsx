"use client";

// The Planner's transfer card for the chosen gameweek. It sits under the
// pitch row at full width, so a long Wildcard or Free Hit list grows
// downwards and never stretches the pitch or the week's check card beside
// it. Moves are grouped by position like a team sheet, and every move is a
// tile of one fixed size, so one move and fourteen share the same layout.

import { AnimatePresence, motion } from "motion/react";
import { ClubKit } from "./ClubKit";
import { MadeMoveButton } from "./MadeMoveButton";
import { formatGain } from "@/lib/format";
import { groupMovesByPosition, type MoveTile } from "@/lib/weekMoves";
import type { Player } from "@/lib/types";

type Props = {
  week: number;
  windowLength: number; // number of weeks in the plan, for the gain's label
  moves: { outId: number; inId: number }[];
  players: Record<string, Player>;
  chipLabel: string | null; // the week's chip, shown in the header
  readOnly: boolean; // Free Hit swaps come from the plan's one-week squad and can't be undone one by one
  isComingWeek: boolean; // only the coming week's moves can be marked as made on FPL
  markedOuts: number[];
  onUndo: (move: { outId: number; inId: number }) => void;
  onAddAnother: () => void; // phones: jumps to the "Pick who to sell" list
};

// Shows the week's moves grouped by position, with the chip and the count in the header.
// There's no total gain: each tile's gain ignores who starts, so a sum would
// disagree with the plan's own figure at the top of the page.
export function WeekMovesCard({ week, windowLength, moves, players, chipLabel, readOnly, isComingWeek, markedOuts, onUndo, onAddAnother }: Props) {
  const groups = groupMovesByPosition(moves, players);
  const count = groups.reduce((sum, group) => sum + group.moves.length, 0);

  return (
    <section className="card week-moves" aria-label={`GW${week} transfers`}>
      <div className="card-head">
        <h2>GW{week} transfers</h2>
        <span className="week-moves-summary nowrap">
          {chipLabel && <span className="bc-set-tag">{chipLabel}</span>}
          <span className="muted">{count === 0 ? "None planned" : `${count} transfer${count > 1 ? "s" : ""}`}</span>
        </span>
      </div>

      {count === 0 ? (
        <p className="muted week-moves-empty">
          <span className="desktop-only">No transfers this week. Click a player on the pitch to replace him.</span>
          <span className="phone-only">No transfers this week. Choose Sell on a player below to replace him.</span>
        </p>
      ) : (
        <div className="week-moves-grid">
          {groups.map((group) => (
            <div key={group.position} className={`week-moves-group${group.moves.length === 0 ? " is-empty" : ""}`}>
              <h3 className="week-moves-group-head">
                <span>{group.label}</span>
                <span className="num">{group.moves.length}</span>
              </h3>
              {group.moves.length === 0 && <div className="week-move-tile week-move-none">No change</div>}
              <AnimatePresence initial={false}>
                {group.moves.map((move) => (
                  <MoveTileView
                    key={`${move.outId}-${move.inId}`}
                    move={move}
                    players={players}
                    windowLength={windowLength}
                    readOnly={readOnly}
                    markable={isComingWeek && !readOnly}
                    week={week}
                    marked={markedOuts.includes(move.outId)}
                    onUndo={() => onUndo(move)}
                  />
                ))}
              </AnimatePresence>
            </div>
          ))}
        </div>
      )}

      <button type="button" className="btn phone-only planner-add-another" onClick={onAddAnother}>
        Add another transfer
      </button>
    </section>
  );
}

type TileProps = {
  move: MoveTile;
  players: Record<string, Player>;
  windowLength: number;
  readOnly: boolean;
  markable: boolean;
  week: number;
  marked: boolean;
  onUndo: () => void;
};

// One move: the player coming in on top, the player going out under him,
// the xP the swap adds on the right, and the move's buttons on the bottom line.
function MoveTileView({ move, players, windowLength, readOnly, markable, week, marked, onUndo }: TileProps) {
  const into = players[String(move.inId)];
  const out = players[String(move.outId)];
  return (
    <motion.div
      className="week-move-tile"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 12 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="week-move-kit" aria-hidden="true">
        <ClubKit clubCode={into.team} isGoalkeeper={into.position === "GK"} width={30} />
      </span>
      <span className="week-move-names">
        <span className="week-move-in">
          <b>{into.name}</b> <span className="muted">{into.team}</span>
        </span>
        <span className="week-move-out">
          for {out.name} <span>{out.team}</span>
        </span>
      </span>
      <span className="week-move-gain" title={`xP gained over the next ${windowLength} weeks`}>
        <b className={move.gain >= 0 ? "bc-accent" : "bc-warn"}>{formatGain(move.gain)}</b>
        <span className="muted">xP</span>
      </span>
      {!readOnly && (
        <span className="week-move-actions">
          {markable && <MadeMoveButton gameweek={week} out={move.outId} into={move.inId} marked={marked} compact />}
          <button type="button" className="made-move-undo week-move-undo" onClick={onUndo} aria-label={`Remove ${out.name} to ${into.name} from the plan`}>
            Remove
          </button>
        </span>
      )}
    </motion.div>
  );
}
