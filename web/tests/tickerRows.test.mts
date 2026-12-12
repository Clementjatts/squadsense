// Checks lib/tickerRows.ts, which ranks the Fixture Ticker's clubs for the
// chosen window, pins the clubs you own players from above the rest and
// gives each cell its number (expected goals or clean-sheet chance).
// Run with: npm test

import { cellNumber, tickerRows } from "../lib/tickerRows.ts";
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
