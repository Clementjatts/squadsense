// The Gameweek page's own rules: which week it opens on, the finished
// week's summary counts and the top scorers while a week is played.
//
// Pure functions only, so tests/gameweekView.test.mts can check them.

import type { GameweekReview } from "./types.ts";

type ReviewTeam = NonNullable<GameweekReview["team"]>;

/** "finished": one page for a week whose points are confirmed. "live" or "review": the two tabs while a newer week is played. */
export type GameweekView = "finished" | "live" | "review";

interface OpeningInput {
  liveWeek: number | null; // the week /api/live answers for, null before it answers
  reviewWeek: number | null; // the last week whose points FPL has confirmed
  anyKickedOff: boolean; // whether a match of the live week has started
  hash: string; // the address's #live or #review, which wins when both weeks exist
}

/**
 * Picks the view. When the live week is the reviewed week, the page is the
 * finished week. When the live week is newer, the address decides, and
 * without one the page opens on live once a match has kicked off and on
 * last week's review before that.
 */
export function openingView({ liveWeek, reviewWeek, anyKickedOff, hash }: OpeningInput): GameweekView {
  if (liveWeek !== null && liveWeek === reviewWeek) return "finished";
  if (reviewWeek === null) return "live";
  if (liveWeek === null) return "review";
  if (hash === "#review") return "review";
  if (hash === "#live") return "live";
  return anyKickedOff ? "live" : "review";
}

/** The finished week's counts for the Week summary card. */
export interface WeekSummary {
  starters: number;
  played: number; // 60 minutes or more
  underSixty: number;
  missed: number; // didn't play
  beatForecast: number;
  withForecast: number;
  autoSubs: number | null; // null when the bench check wasn't saved, or with Bench Boost
  benchPoints: number;
  benchCounted: boolean; // Bench Boost
}

/**
 * Counts your eleven by minutes and forecast, from each line's `reason`
 * (review.py's miss_reason). A line without a reason (no forecast saved)
 * counts as played 60+, the usual case.
 */
export function weekSummary(team: Pick<ReviewTeam, "starters" | "bench" | "chip" | "benchCheck">): WeekSummary {
  const starters = team.starters;
  const count = (reason: string) => starters.filter((line) => line.reason === reason).length;
  const withForecast = starters.filter((line) => line.xp !== null && line.xp !== undefined);
  const benchCounted = team.chip === "bboost";
  return {
    starters: starters.length,
    played: starters.length - count("under 60 minutes") - count("didn't play"),
    underSixty: count("under 60 minutes"),
    missed: count("didn't play"),
    beatForecast: withForecast.filter((line) => line.points >= (line.xp ?? 0)).length,
    withForecast: withForecast.length,
    autoSubs: benchCounted || !team.benchCheck ? null : team.benchCheck.autoSubs.length,
    benchPoints: (team.bench ?? []).reduce((sum, line) => sum + line.points, 0),
    benchCounted,
  };
}

/** The highest scorers so far, ties by player id, leaving out anyone on 0. */
export function topScorersSoFar(players: Map<number, { points: number }>, limit: number): { id: number; points: number }[] {
  return [...players.entries()]
    .filter(([, live]) => live.points > 0)
    .map(([id, live]) => ({ id, points: live.points }))
    .sort((a, b) => b.points - a.points || a.id - b.id)
    .slice(0, limit);
}

/** A rank short enough for a figure: 11,199,860 as "11.2M", 48,210 as "48.2K". */
export function shortRank(rank: number): string {
  if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(1)}M`;
  if (rank >= 10_000) return `${(rank / 1_000).toFixed(1)}K`;
  return rank.toLocaleString("en-GB");
}

/** The rank move as "▲ 20.0K" or "▼ 1,204", or null in your first week, when there's no previous rank. */
export function rankMoveLabel(previousRank: number | null | undefined, overallRank: number): string | null {
  if (!previousRank) return null;
  const move = previousRank - overallRank;
  return `${move >= 0 ? "▲" : "▼"} ${shortRank(Math.abs(move))}`;
}
