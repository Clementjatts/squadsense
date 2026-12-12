// Checks lib/tickerRows.ts, which ranks the Fixture Ticker's clubs for the
// chosen window, pins the clubs you own players from above the rest and
// gives each cell its number (expected goals or clean-sheet chance).
// Run with: npm test

import { averageLevel, cellNumber, opponentLabel, tickerRows, windowStats } from "../lib/tickerRows.ts";
import type { FixtureTicker, TickerMatch } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

const team = (id: number, attack: number, defence: number) => ({
  id, name: `T${id}`, matches: {},
  scores: { attack: { "3": attack, "5": attack * 2 }, defence: { "3": defence, "5": defence * 2 } },
});

const ticker: FixtureTicker = {
  weeks: [15, 16, 17], windows: [3, 5],
  teams: [team(1, 2.0, 0.9), team(2, 4.0, 0.3), team(3, 3.0, 1.5), team(4, 1.0, 0.1)],
};

const attack = tickerRows(ticker, "attack", 3, [4, 3]);
check("my clubs are pinned, best first", attack.pinned.map((row) => row.team.id).join() === "3,4");
check("the rest follow, best first", attack.others.map((row) => row.team.id).join() === "2,1");
check("ranks count every club, pinned or not", attack.pinned.map((row) => row.rank).join() === "2,4" && attack.others.map((row) => row.rank).join() === "1,3");
check("each row carries its window score", attack.others[0].score === 4.0);

const defence = tickerRows(ticker, "defence", 5, []);
check("defenders rank by clean sheets", defence.others.map((row) => row.team.id).join() === "3,1,2,4");
check("no clubs of mine pins nothing", defence.pinned.length === 0);

const match: TickerMatch = { opponent: "ARS", isHome: true, attackDifficulty: 2, defenceDifficulty: 4, xg: 1.84, cleanSheet: 0.417 };
check("attackers see expected goals to one decimal", cellNumber(match, "attack") === "1.8");
check("defenders see the clean-sheet chance", cellNumber(match, "defence") === "42%");
check("an older snapshot without numbers shows nothing", cellNumber({ ...match, xg: undefined, cleanSheet: undefined }, "attack") === "");

// Window totals: doubles count each match, blanks add nothing.
const cell = (attackDifficulty: number, defenceDifficulty: number, xg: number, cleanSheet: number): TickerMatch =>
  ({ opponent: "OPP", isHome: false, attackDifficulty, defenceDifficulty, xg, cleanSheet });
const busy = {
  id: 9, name: "T9",
  matches: { "15": [cell(1, 2, 2.0, 0.5)], "16": [cell(3, 4, 1.0, 0.2), cell(2, 3, 1.5, 0.3)], "17": [] },
  scores: { attack: {}, defence: {} },
};
const stats = windowStats(busy, [15, 16, 17], "attack");
check("average difficulty counts each match of a double", stats.averageDifficulty === 2);
check("expected goals add up over the window", Math.abs(stats.xg - 4.5) < 1e-9);
check("clean-sheet chance is the average per match", Math.abs((stats.cleanSheet ?? 0) - 1 / 3) < 1e-9);
check("defenders average the defence difficulty", windowStats(busy, [15, 16], "defence").averageDifficulty === 3);
check("only the shown weeks count", windowStats(busy, [15], "attack").xg === 2.0);
check("a club with only blanks has no average", windowStats(busy, [17], "attack").averageDifficulty === null);
check("an average rounds to its color level", averageLevel(2.4) === 2 && averageLevel(2.5) === 3 && averageLevel(0.2) === 1);
check("a cell reads opponent and venue", opponentLabel(cell(1, 1, 1, 1)) === "OPP (A)");
