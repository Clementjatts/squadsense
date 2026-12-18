// Checks for lib/topManagers.ts: tier choice, share and swing wording, the
// chips rows, and the live average and ownership worked out from a tier.
// Run with: npm test

import { chipRows, chosenTier, mineTag, percentText, signedPoints, topLiveAverage, topOwnership } from "../lib/topManagers.ts";
import type { TopManagers, TopTier } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const tier = (key: "1k" | "5k", chips: TopTier["chips"] = {}): TopTier => ({
  key, label: key === "1k" ? "Top 1k" : "Top 5k", teams: 1000, cutoff: 900, hits: 0.4, swing: 0, costing: [], gaining: [],
  owned: [], captains: [], chips, transferTeams: 0, transfersIn: [], transfersOut: [],
});
const top: TopManagers = { gameweek: 16, fetchedAt: "2026-12-19T12:00:00Z", tiers: [tier("1k"), tier("5k")] };

check("the tier asked for is picked", chosenTier(top, "5k")?.key === "5k");
check("an unknown key falls back to the first tier", chosenTier(top, "10k")?.key === "1k");
check("nothing read yet gives no tier", chosenTier(null, "1k") === undefined && chosenTier({ ...top, tiers: [] }, "1k") === undefined);

check("shares read as whole percentages", percentText(0.344) === "34%" && percentText(1) === "100%" && percentText(0) === "0%");
check("a tiny share never reads as 0%", percentText(0.002) === "<1%");
check("swings carry a sign and a true minus", signedPoints(1.24) === "+1.2" && signedPoints(-0.36) === "−0.4" && signedPoints(0.01) === "0.0");

const rows = chipRows(tier("1k", { "3xc": 0.12 }));
check("every chip has a row in a fixed order", rows.map((row) => row.chip).join() === "wildcard,freehit,bboost,3xc");
check("a chip nobody played reads 0", rows[0].share === 0 && rows[3].share === 0.12);
check("captain and starter tags", mineTag(2) === "C" && mineTag(3) === "C" && mineTag(1) === "Yours" && mineTag(0) === "");

const points = new Map([[1, 10], [2, 2], [3, 6]]);
const livePoints = (element: number) => points.get(element) ?? 0;
check("the live average is ownership times points, less the average hits", topLiveAverage({ "1": 1.5, "2": 0.5 }, livePoints, 0.4) === 15 + 1 - 0.4);

const lines = topOwnership({ "1": 1.5, "2": 0.5 }, new Map([[1, 1], [3, 2]]), livePoints, 10);
check("your captain they don't own leads", lines[0].element === 3 && lines[0].net === 2 && lines[0].swing === 12);
check("owning him less than they do costs you", lines.find((line) => line.element === 1)?.swing === -5);
check("a player you match exactly is left out", topOwnership({ "1": 1 }, new Map([[1, 1]]), livePoints, 10).length === 0);
check("the list stops at the number asked for", lines.length === 3 && topOwnership({ "1": 1.5, "2": 0.5 }, new Map([[3, 2]]), livePoints, 2).length === 2);
