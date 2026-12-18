// Checks for the Planner's Players drawer lists in lib/playersDrawer.ts.
// Run with: npm test

import { blockedReason, drawerRows, sellOptions } from "../lib/playersDrawer.ts";
import type { Player, Position } from "../lib/types.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// A player with only the fields the drawer reads filled in.
const player = (id: number, position: Position, team: string, price: number, windowXp: number, seasonPoints = 0): Player => ({
  id, name: `P${id}`, team, teamId: 1, position, price, sellingPrice: price, ownership: 0, chance: null, news: "",
  yellowCards: 0, netTransfersToday: 0, xp: {}, windowXp, form: [], setPieces: { penalties: null, corners: null, freeKicks: null },
  fplXp: null, seasonPoints,
});

const list = [
  player(1, "MID", "ARS", 60, 20, 50), // yours
  player(2, "MID", "ARS", 70, 15, 40), // yours
  player(3, "MID", "ARS", 65, 18, 30), // yours: three from ARS
  player(4, "MID", "ARS", 60, 30, 70), // a fourth from ARS
  player(5, "MID", "CHE", 120, 35, 90), // too dear
  player(6, "MID", "CHE", 55, 25, 60), // fine
  player(7, "FWD", "CHE", 80, 40, 100), // another position
  player(8, "MID", "BOU", 80, 15, 20), // yours, the one going out
];
const players = Object.fromEntries(list.map((p) => [String(p.id), p]));
const squad = [1, 2, 3, 7, 8];
const bank = 5; // £0.5m in the bank

check("too dear when price beats bank plus selling price", blockedReason(players, squad, bank, 8, 5)?.label === "Over budget");
check("a fourth player from a club is blocked", blockedReason(players, squad, bank, 8, 4)?.label === "3 from ARS");
check("selling one of the three frees the club slot", blockedReason(players, squad, bank, 2, 4) === null);
check("an affordable player from another club is allowed", blockedReason(players, squad, bank, 8, 6) === null);

const replacing = drawerRows({ players, squad, bank, outId: 8, position: "ALL", sort: "xp" });
check("replacing keeps only his position", replacing.every((row) => row.player.position === "MID"));
check("replacing sorts by xP, your own players included", replacing.map((row) => row.player.id).join() === "5,4,6,1,3,2,8");
check("your own players are marked as yours", replacing.filter((row) => row.action.kind === "owned").map((row) => row.player.id).join() === "1,3,2,8");
check("gain is xP over the player going out", replacing[0].gain === 20);
check("a blocked row carries its reason", replacing[0].action.kind === "blocked" && replacing[1].action.kind === "blocked");
check("an allowed row can be added", replacing[2].action.kind === "add");
check("ranks count from 1 after filtering", replacing.map((row) => row.rank).join() === "1,2,3,4,5,6,7");

const browsing = drawerRows({ players, squad, bank, outId: null, position: "ALL", sort: "points" });
check("browsing lists every position", browsing.length === list.length);
check("browsing sorts by season points", browsing[0].player.id === 7);
check("browsing tags your own players", browsing.find((row) => row.player.id === 1)?.action.kind === "owned");
check("browsing offers the rest to bring in", browsing.find((row) => row.player.id === 6)?.action.kind === "add");
check("browsing has no gain", browsing.every((row) => row.gain === null));
check("browsing filters by the position tab", drawerRows({ players, squad, bank, outId: null, position: "FWD", sort: "points" }).length === 1);

check("bring-in options are your players in his position, weakest first", sellOptions(players, squad, 6).join() === "2,8,3,1");
