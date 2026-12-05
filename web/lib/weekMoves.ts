// Builds the Planner's squad sheet for one gameweek: the transfers first,
// then the players kept. The sheet always holds the whole 15-man squad, so
// one move and fourteen fill the same panel with rows of one size.

import type { Player, Position } from "./types";

// One transfer as the sheet shows it: who leaves, who arrives, and the xP the swap adds over the plan's weeks.
export type MoveRow = { outId: number; inId: number; position: Position; gain: number };

// The sheet: transfers in squad order (biggest gain first within a position), then the kept players in squad order.
export type SquadSheet = { changes: MoveRow[]; kept: number[] };

// Squad order, so keepers come first and forwards last in both lists.
const POSITION_ORDER: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

// `playingSquad` is the squad that plays the week after its moves (the
// one-week squad in a Free Hit week). A move whose players are missing from
// `players` is left out, since it can't be shown by name.
export function squadSheet(playingSquad: number[], moves: { outId: number; inId: number }[], players: Record<string, Player>): SquadSheet {
  const changes = moves
    .flatMap((move) => {
      const out = players[String(move.outId)];
      const into = players[String(move.inId)];
      if (!out || !into) return [];
      return [{ outId: move.outId, inId: move.inId, position: into.position, gain: into.windowXp - out.windowXp }];
    })
    .sort((a, b) => POSITION_ORDER[a.position] - POSITION_ORDER[b.position] || b.gain - a.gain);
  const incoming = new Set(changes.map((change) => change.inId));
  const kept = playingSquad
    .filter((id) => !incoming.has(id) && players[String(id)])
    .sort((a, b) => POSITION_ORDER[players[String(a)].position] - POSITION_ORDER[players[String(b)].position]);
  return { changes, kept };
}
