// Groups one gameweek's transfers by position for the Planner's transfer
// card. A normal week has one or two moves, but a Wildcard or Free Hit can
// change most of the squad, so the card lays moves out like a team sheet:
// keepers, defenders, midfielders and forwards side by side.

import type { Player, Position } from "./types";

// One transfer as the card shows it: who leaves, who arrives, and the xP the swap adds over the plan's weeks.
export type MoveTile = { outId: number; inId: number; gain: number };

// One position's column on the card. `moves` is empty when that position doesn't change.
export type MoveGroup = { position: Position; label: string; moves: MoveTile[] };

// Positions in squad order, with the heading each column gets.
const POSITION_LABELS: [Position, string][] = [
  ["GK", "Goalkeepers"],
  ["DEF", "Defenders"],
  ["MID", "Midfielders"],
  ["FWD", "Forwards"],
];

// Puts each move in its position's group, biggest xP gain first, and keeps
// all four groups so the columns never move. A move whose players are
// missing from `players` is left out, since it can't be shown by name.
export function groupMovesByPosition(moves: { outId: number; inId: number }[], players: Record<string, Player>): MoveGroup[] {
  const tiles = moves.flatMap((move) => {
    const out = players[String(move.outId)];
    const into = players[String(move.inId)];
    if (!out || !into) return [];
    return [{ position: into.position, tile: { outId: move.outId, inId: move.inId, gain: into.windowXp - out.windowXp } }];
  });
  return POSITION_LABELS.map(([position, label]) => ({
    position,
    label,
    moves: tiles
      .filter((entry) => entry.position === position)
      .map((entry) => entry.tile)
      .sort((a, b) => b.gain - a.gain),
  }));
}

