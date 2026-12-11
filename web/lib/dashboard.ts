// Small helpers that turn the snapshot into what the Dashboard's sections
// show. Kept apart from the components so each component stays short.

import type { PitchPlayer, Player, Position, PriceWatchRow, Snapshot } from "./types";

export interface FixtureChip {
  label: string; // e.g. "FUL H"
  difficulty: number; // 1 (easiest) to 5 (hardest)
}

// A player's next few matches from the Fixture Ticker. Keepers and
// defenders are rated on clean-sheet difficulty, everyone else on how
// many goals their club should score, the same as the ticker page.
export function nextFixtures(snapshot: Snapshot, player: Player, count: number): FixtureChip[] {
  const team = snapshot.fixtureTicker.teams.find((candidate) => candidate.id === player.teamId);
  if (!team) return [];
  const forDefence = player.position === "GK" || player.position === "DEF";
  const chips: FixtureChip[] = [];
  for (const week of snapshot.fixtureTicker.weeks) {
    for (const match of team.matches[String(week)] ?? []) {
      chips.push({
        label: `${match.opponent} ${match.isHome ? "H" : "A"}`,
        difficulty: forDefence ? match.defenceDifficulty : match.attackDifficulty,
      });
    }
  }
  return chips.slice(0, count);
}

const PITCH_ORDER: Position[] = ["FWD", "MID", "DEF", "GK"];
const TABLE_ORDER: Position[] = ["GK", "DEF", "MID", "FWD"];

// The starting eleven as pitch rows, forwards at the top.
export function pitchRows(starters: number[], players: Record<string, Pick<PitchPlayer, "position">>): number[][] {
  return PITCH_ORDER.map((position) => starters.filter((id) => players[id].position === position)).filter((row) => row.length > 0);
}

// "5-2-3": defenders, midfielders, forwards.
export function formation(starters: number[], players: Record<string, Pick<PitchPlayer, "position">>): string {
  return (["DEF", "MID", "FWD"] as Position[]).map((position) => starters.filter((id) => players[id].position === position).length).join("-");
}

// Starters goalkeeper first, then the bench in its order.
export function tableOrder(starters: number[], bench: number[], players: Record<string, Player>): number[] {
  const sortedStarters = [...starters].sort(
    (a, b) => TABLE_ORDER.indexOf(players[a].position) - TABLE_ORDER.indexOf(players[b].position),
  );
  return [...sortedStarters, ...bench];
}

// The Price Watch row for a player, if FPL is tracking any movement for him.
export function priceRow(snapshot: Snapshot, playerId: number): PriceWatchRow | undefined {
  return snapshot.priceWatch.players.find((row) => row.id === playerId);
}

/** Short tags for the set pieces he's first choice on: PEN, then SP for corners or free kicks. */
export function setPieceTags(player: Player): string[] {
  const tags: string[] = [];
  if (player.setPieces?.penalties === 1) tags.push("PEN");
  if (player.setPieces?.corners === 1 || player.setPieces?.freeKicks === 1) tags.push("SP");
  return tags;
}

// How far apart our xP and FPL's own can be before it's worth pointing out.
export const FPL_GAP_TO_FLAG = 1.5;

/** Our xP minus FPL's for one week, or null when FPL gives no number. */
export function fplGap(player: Player, week: number): number | null {
  if (player.fplXp === null || player.fplXp === undefined) return null;
  return (player.xp[String(week)] ?? 0) - player.fplXp;
}

/** "v BRE (A)", "v BRE (A), FUL (H)" for a double, or null for a blank, in one gameweek. */
export function weekFixtureLabel(snapshot: Pick<Snapshot, "fixtureTicker">, teamId: number, week: number): string | null {
  const team = snapshot.fixtureTicker.teams.find((candidate) => candidate.id === teamId);
  const matches = team?.matches[String(week)] ?? [];
  if (matches.length === 0) return null;
  return `v ${matches.map((match) => `${match.opponent} (${match.isHome ? "H" : "A"})`).join(", ")}`;
}

/** The last line of a player's card on the Dashboard's and Planner's pitch. */
export interface CardNote {
  text: string;
  tone: "plain" | "good" | "warn";
}

/**
 * The note for one player's pitch card in a planned week. FPL's injury
 * chance only covers the coming gameweek, so it shows there and nowhere
 * else; the captain gets the sync's chance of 10+ points when it scored him
 * for the coming week; everyone else gets that week's fixture.
 */
export function pitchNote(snapshot: Pick<Snapshot, "players" | "fixtureTicker" | "captainOptions" | "weeks">, playerId: number, week: number, captainId: number): CardNote {
  const player = snapshot.players[String(playerId)];
  if (!player) return { text: "", tone: "plain" };
  const comingWeek = week === snapshot.weeks[0];
  if (comingWeek && player.chance !== null && player.chance < 100) return { text: `${player.chance}% to play`, tone: "warn" };
  const option = snapshot.captainOptions.find((each) => each.playerId === playerId);
  if (comingWeek && playerId === captainId && option) return { text: `${Math.round(option.haulChance * 100)}% chance of 10+`, tone: "good" };
  const fixture = weekFixtureLabel(snapshot, player.teamId, week);
  return fixture ? { text: fixture, tone: "plain" } : { text: "No match", tone: "warn" };
}

/**
 * How sure the plan is of each of this week's moves: the share of the
 * sync's noisy re-solves (strategy.add_sensitivity) that made it in the
 * same week. Null when the plan has no such numbers.
 */
export function moveShares(moves: { out: number; in: number; sameWeekShare?: number }[], runs: number | undefined): { out: number; in: number; share: number; runs: number }[] | null {
  if (!runs || moves.length === 0 || moves.some((move) => move.sameWeekShare === undefined)) return null;
  return moves.map((move) => ({ out: move.out, in: move.in, share: move.sameWeekShare ?? 0, runs }));
}

/**
 * The sync's projected range when it was worked out for the eleven, captain
 * and chip this week shows, or null. A range for a different eleven (your
 * own Planner changes) would be wrong, so it isn't shown then.
 */
export function rangeForWeek(range: Snapshot["projectionRange"], week: { week: number; starters: number[]; captain: number; chip: string | null }): { low: number; high: number } | null {
  if (!range || range.week !== week.week || range.captain !== week.captain || (range.chip ?? null) !== (week.chip ?? null)) return null;
  const same = range.starters.length === week.starters.length && week.starters.every((id) => range.starters.includes(id));
  return same ? { low: range.low, high: range.high } : null;
}
