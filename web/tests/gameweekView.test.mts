// Checks for lib/gameweekView.ts: which week the Gameweek page opens on,
// the finished week's summary counts and the top scorers so far.
// Run with: npm test

import { openingView, rankMoveLabel, shortRank, topScorersSoFar, weekSummary } from "../lib/gameweekView.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// Which view to open
check("same week shows the finished page", openingView({ liveWeek: 12, reviewWeek: 12, anyKickedOff: true, hash: "#live" }) === "finished");
check("no review yet shows live", openingView({ liveWeek: 1, reviewWeek: null, anyKickedOff: false, hash: "" }) === "live");
check("no live data shows the review", openingView({ liveWeek: null, reviewWeek: 12, anyKickedOff: false, hash: "" }) === "review");
check("before the first kick-off opens on the review", openingView({ liveWeek: 13, reviewWeek: 12, anyKickedOff: false, hash: "" }) === "review");
check("after the first kick-off opens on live", openingView({ liveWeek: 13, reviewWeek: 12, anyKickedOff: true, hash: "" }) === "live");
check("#review wins over kick-off", openingView({ liveWeek: 13, reviewWeek: 12, anyKickedOff: true, hash: "#review" }) === "review");
check("#live wins before kick-off", openingView({ liveWeek: 13, reviewWeek: 12, anyKickedOff: false, hash: "#live" }) === "live");

// Week summary
const starter = (playerId: number, points: number, xp: number | null, reason: string | null) => ({ playerId, points, xp, reason: reason as never });
const summary = weekSummary({
  starters: [
    starter(1, 6, 4, "at or above xP"), starter(2, 1, 3, "under 60 minutes"), starter(3, 0, 3, "didn't play"),
    starter(4, 2, 2, "at or above xP"), starter(5, 1, 3, "below xP"), starter(6, 3, null, null),
  ],
  bench: [{ playerId: 7, points: 5, xp: 2 }, { playerId: 8, points: 2, xp: 1 }],
  chip: null,
  benchCheck: { autoSubs: [{ in: 7, out: 3, points: 5 }], yourOrder: [], bestOrder: [], lostToOrder: 0 },
} as never);
check("played 60+ counts everyone but short and missed", summary.played === 4);
check("under 60 minutes", summary.underSixty === 1);
check("didn't play", summary.missed === 1);
check("beat forecast counts only players with a forecast", summary.beatForecast === 2 && summary.withForecast === 5);
check("automatic subs", summary.autoSubs === 1);
check("bench points add up", summary.benchPoints === 7);
const boosted = weekSummary({ starters: [], bench: [{ playerId: 7, points: 5, xp: 2 }], chip: "bboost" } as never);
check("Bench Boost bench counts", boosted.benchCounted && boosted.autoSubs === null);

// Top scorers so far
const scorers = topScorersSoFar(new Map([[1, { points: 3 }], [2, { points: 9 }], [3, { points: 9 }], [4, { points: 0 }]]), 3);
check("top scorers sorted by points, ties by id", scorers.map((line) => line.id).join(",") === "2,3,1");
check("top scorers leave out zeros", topScorersSoFar(new Map([[4, { points: 0 }]]), 3).length === 0);

// Ranks
check("short rank in millions", shortRank(11_199_860) === "11.2M");
check("short rank in thousands", shortRank(48_210) === "48.2K");
check("small rank in full", shortRank(9_876) === "9,876");
check("rank up", rankMoveLabel(680_000, 660_000) === "▲ 20.0K");
check("rank down", rankMoveLabel(660_000, 661_204) === "▼ 1,204");
check("first week has no move", rankMoveLabel(null, 660_000) === null);
