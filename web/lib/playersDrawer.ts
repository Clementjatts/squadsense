// The lists in the Planner's Players drawer. One list does what the old
// "Replace X" table and "Season top scorers" card did: with a player picked
// to go out it shows who could come in for him, and with none picked it
// ranks everyone. Kept apart from the component so tests can check it
// without a browser.

import { MAX_PER_CLUB } from "./planning.ts";
import { rankScorers, type ScorerPosition, type ScorerRow, type ScorerSort } from "./topScorers.ts";
import type { Player } from "./types";

// Why a player can't come in: a short label for the row and a sentence for its tooltip.
export interface Block {
  label: string;
  detail: string;
}

// What a row's button does: add him, say he's already yours, or say why he can't come in.
export type RowAction = { kind: "add" } | { kind: "owned" } | { kind: "blocked"; block: Block };

export interface DrawerRow extends ScorerRow {
  gain: number | null; // his xP over the plan's weeks minus the outgoing player's, or null when nobody is going out
  action: RowAction;
}

export interface DrawerQuery {
  players: Record<string, Player>;
  squad: number[]; // the selected week's 15
  bank: number; // money in the bank before this week's moves, in tenths of a million
  outId: number | null; // the player being replaced, if any
  position: ScorerPosition; // the position tab; ignored while replacing, which keeps to his position
  sort: ScorerSort;
}

// Why selling `outId` for `inId` isn't allowed, or null if it is. The money
// is the bank plus what the outgoing player sells for; the club limit counts
// the squad without him.
export function blockedReason(players: Record<string, Player>, squad: number[], bank: number, outId: number, inId: number): Block | null {
  const incoming = players[inId];
  const budget = bank + players[outId].sellingPrice;
  if (incoming.price > budget) return { label: "Over budget", detail: "Costs more than the bank plus his selling price" };
  const clubCount = squad.filter((id) => id !== outId && players[id].team === incoming.team).length;
  if (clubCount >= MAX_PER_CLUB) return { label: `${MAX_PER_CLUB} from ${incoming.team}`, detail: `You already have ${MAX_PER_CLUB} players from ${incoming.team}` };
  return null;
}

// The drawer's rows. Replacing: players in his position you don't own, each
// with his gain and either Add or the reason he's blocked. Browsing: everyone
// in the position tab, your own players marked as yours.
export function drawerRows({ players, squad, bank, outId, position, sort }: DrawerQuery): DrawerRow[] {
  const outPlayer = outId !== null ? players[outId] : null;
  const pool = Object.values(players).filter((player) => !outPlayer || !squad.includes(player.id));
  const tab = outPlayer ? outPlayer.position : position;
  return rankScorers(pool, tab, sort).map((row) => ({
    ...row,
    gain: outPlayer ? row.player.windowXp - outPlayer.windowXp : null,
    action: rowAction(players, squad, bank, outPlayer, row.player),
  }));
}

// The button for one row (see RowAction).
function rowAction(players: Record<string, Player>, squad: number[], bank: number, outPlayer: Player | null, player: Player): RowAction {
  if (squad.includes(player.id)) return { kind: "owned" };
  const block = outPlayer ? blockedReason(players, squad, bank, outPlayer.id, player.id) : null;
  return block ? { kind: "blocked", block } : { kind: "add" };
}

// Your players a bought player could replace: the same position, weakest
// (lowest xP over the plan's weeks) first.
export function sellOptions(players: Record<string, Player>, squad: number[], inId: number): number[] {
  const position = players[inId].position;
  return squad.filter((id) => players[id].position === position).sort((a, b) => players[a].windowXp - players[b].windowXp);
}
