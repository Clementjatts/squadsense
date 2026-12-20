// Helpers for the Top managers page and the Gameweek page's top-manager cards:
// picking a tier, the wording of shares and swings, the chips row, and the
// live sums worked out from each tier's effective ownership.

import type { ChipCode, TopManagers, TopTier } from "./types";

export const CHIP_ORDER: ChipCode[] = ["wildcard", "freehit", "bboost", "3xc"];
export const CHIP_NAMES: Record<ChipCode, string> = { bboost: "Bench Boost", "3xc": "Triple Captain", freehit: "Free Hit", wildcard: "Wildcard" };

/** The tier with this key, or the first one when it's missing. Undefined only when nothing has been read. */
export function chosenTier(top: TopManagers | null | undefined, key: string): TopTier | undefined {
  if (!top || top.tiers.length === 0) return undefined;
  return top.tiers.find((tier) => tier.key === key) ?? top.tiers[0];
}

/** A share from 0 to 1 as a whole percentage. Anything above 0 but under 1% reads "<1%", so it never shows as 0. */
export function percentText(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

/** Points with a sign and one decimal: "+1.2", "−0.4" (a true minus sign) or "0.0". */
export function signedPoints(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  if (rounded === 0) return "0.0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}

/** Every chip in a fixed order with its share of teams, 0 for a chip nobody played, so the rows never move. */
export function chipRows(tier: TopTier): { chip: ChipCode; name: string; share: number }[] {
  return CHIP_ORDER.map((chip) => ({ chip, name: CHIP_NAMES[chip], share: tier.chips[chip] ?? 0 }));
}

/** The label beside a player you have in the plan: "C" for your captain, "Yours" for another starter, "" otherwise. */
export function mineTag(mine: number): string {
  if (mine >= 2) return "C";
  return mine === 1 ? "Yours" : "";
}

/**
 * The average top manager's live score: each player's live points times
 * the tier's effective ownership, added up, minus the tier's average hits.
 * It uses the lineups as picked at the deadline, so it doesn't follow
 * automatic subs.
 */
export function topLiveAverage(eo: Record<string, number>, livePoints: (element: number) => number, hits: number): number {
  let total = 0;
  for (const [element, share] of Object.entries(eo)) total += share * livePoints(Number(element));
  return total - hits;
}

export interface TopOwnershipLine {
  element: number;
  eo: number; // the tier's effective ownership this week: 1.4 means 140%
  mine: number; // your multiplier after automatic subs: 0, 1, 2 captain, 3 Triple Captain
  net: number; // mine minus eo
  swing: number; // live points times net: what he has gained (+) or cost (-) you so far
}

/**
 * Effective ownership in one tier against yours, for every player in
 * either: the players with the biggest difference first, the ones you
 * match exactly left out, `shown` lines at most.
 */
export function topOwnership(eo: Record<string, number>, mine: Map<number, number>, livePoints: (element: number) => number, shown: number): TopOwnershipLine[] {
  const elements = new Set([...Object.keys(eo).map(Number), ...mine.keys()]);
  return [...elements]
    .map((element) => {
      const theirs = eo[String(element)] ?? 0;
      const own = mine.get(element) ?? 0;
      const net = own - theirs;
      return { element, eo: theirs, mine: own, net, swing: net * livePoints(element) };
    })
    .filter((line) => Math.abs(line.net) > 0.001)
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || Math.abs(b.swing) - Math.abs(a.swing))
    .slice(0, shown);
}
