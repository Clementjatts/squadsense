// Checks the Deadline room's lists (lib/deadlineRoom.ts): move tags as the
// brief email gives them, news on the team you'll field, tonight's prices for
// this week's moves, and the lineup check.
// Run with: npm test

import { readFileSync } from "node:fs";
import {
  benchLines, coverFor, doubtLines, isRecentNews, moveLines, moveTag, newsLines, nextUkMidnight, priceChangeBeforeDeadline, priceLines,
} from "../lib/deadlineRoom.ts";
import { plannedWeeks } from "../lib/plannedWeek.ts";
import type { Snapshot } from "../lib/types.ts";

const load = (): Snapshot => JSON.parse(readFileSync(new URL("../data/sample-snapshot.json", import.meta.url), "utf8"));

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// Move tags match briefs.move_tag.
check("a price note makes a move MAKE NOW", moveTag({ priceNote: "buy now", sameWeekShare: 0.1 }) === "MAKE NOW");
check("70% of re-solves makes a move FIRM", moveTag({ sameWeekShare: 0.7 }) === "FIRM");
check("fewer makes it a CLOSE CALL", moveTag({ sameWeekShare: 0.2 }) === "CLOSE CALL");
check("a move the plan didn't make is your pick", moveTag(undefined) === "YOUR PICK");

const snapshot = load();
const planned = plannedWeeks(snapshot, null);
const week = planned.weeks[0];
const firstMoves = snapshot.solverPlan!.weeks[0].moves;

const withDone: Snapshot = { ...snapshot, madeMoves: [{ gameweek: snapshot.gameweek, out: 1, in: 2, priceIn: 50 }] };
const lines = moveLines(withDone, planned);
check("moves already made come first, tagged DONE", lines[0].tag === "DONE" && lines[0].done);
check("then every Planner move for the coming week", lines.length === firstMoves.length + 1);
check("each Planner move carries the plan's tag", lines.slice(1).every((line, index) => line.tag === moveTag(firstMoves[index])));

// News: only the team you'll field, newest first, NEW inside the brief window.
check("news a day before the deadline is new", isRecentNews("2026-11-20T12:00:00Z", "2026-11-21T11:00:00Z"));
check("news two days before isn't", !isRecentNews("2026-11-19T09:00:00Z", "2026-11-21T11:00:00Z"));
check("undated news isn't new", !isRecentNews(null, "2026-11-21T11:00:00Z"));
const [first, second] = week.starters;
const news = structuredClone(snapshot);
news.players[String(first)] = { ...news.players[String(first)], news: "Hamstring", chance: 25, newsAdded: "2026-11-19T09:00:00Z" };
news.players[String(second)] = { ...news.players[String(second)], news: "Ill", chance: 50, newsAdded: "2026-11-20T18:00:00Z" };
const sold = firstMoves[0].out;
news.players[String(sold)] = { ...news.players[String(sold)], news: "Knee", chance: 0, newsAdded: "2026-11-20T20:00:00Z" };
const newsList = newsLines(news, week).map((line) => line.playerId);
check("news is listed newest first", newsList.indexOf(second) < newsList.indexOf(first));
check("a player the plan sells is left out", !newsList.includes(sold));
check("NEW only inside the window", newsLines(news, week).find((line) => line.playerId === second)!.isNew && !newsLines(news, week).find((line) => line.playerId === first)!.isNew);

// Tonight's prices: only this week's buys and sells, with what to do.
const prices = structuredClone(snapshot);
const bought = firstMoves[0].in;
const row = (id: number, likelihood: number) => ({ ...prices.priceWatch.players[0], id, likelihood, lockedUntil: null });
const kept = week.starters.find((id) => !firstMoves.some((move) => move.in === id))!; // a starter the plan doesn't buy
prices.priceWatch.players = [row(bought, 5), row(sold, -5), row(kept, -5), row(firstMoves[1].in, 4)];
const priceList = priceLines(prices, moveLines(prices, planned));
check("a buy rising tonight says buy before 00:00", priceList.some((line) => line.playerId === bought && line.role === "buying" && line.advice.startsWith("Rising tonight. Buy before 00:00")));
check("a sale falling tonight says sell before 00:00", priceList.some((line) => line.playerId === sold && line.role === "selling" && line.direction === -1));
check("kept players and band 4 are left out", priceList.length === 2);
const locked = structuredClone(prices);
locked.priceWatch.players[0].lockedUntil = "2026-11-21T00:00:00Z";
check("a locked price is left out", !priceLines(locked, moveLines(locked, planned)).some((line) => line.playerId === bought));

// Tonight comes before or after the deadline.
check("next UK midnight in winter is 00:00 UTC", nextUkMidnight(new Date("2026-12-06T23:10:00Z")).toISOString() === "2026-12-07T00:00:00.000Z");
check("next UK midnight in summer is 23:00 UTC", nextUkMidnight(new Date("2026-08-14T10:00:00Z")).toISOString() === "2026-08-14T23:00:00.000Z");
check("a Saturday 11:00 deadline seen on Friday comes after tonight", priceChangeBeforeDeadline("2026-12-12T11:00:00Z", new Date("2026-12-11T09:00:00Z")));
check("seen on Saturday morning it comes first", !priceChangeBeforeDeadline("2026-12-12T11:00:00Z", new Date("2026-12-12T08:00:00Z")));

// Lineup check: doubtful starters and who covers them, then the bench.
const doubts = structuredClone(snapshot);
const outfieldStarter = week.starters.find((id) => doubts.players[String(id)].position !== "GK")!;
doubts.players[String(outfieldStarter)].chance = 50;
const doubtList = doubtLines(doubts, week);
check("a 50% starter is listed", doubtList.length === 1 && doubtList[0].playerId === outfieldStarter && doubtList[0].chance === 50);
check("his cover is an outfield sub", doubtList[0].cover !== null && doubts.players[String(doubtList[0].cover)].position !== "GK");
const keeper = week.starters.find((id) => snapshot.players[String(id)].position === "GK")!;
const keeperCover = coverFor(keeper, week, (id) => snapshot.players[String(id)].position);
check("a keeper is covered by the bench keeper", keeperCover !== null && snapshot.players[String(keeperCover)].position === "GK");
check("nobody fit is listed", doubtLines(snapshot, week).every((line) => line.chance < 100));

const bench = benchLines(snapshot, week);
check("the bench lists the keeper then subs 1 to 3", bench.map((line) => line.slot).join(",") === "GK,1,2,3");
const swapped = { ...week, bench: [week.bench[0], ...week.bench.slice(1).sort((a, b) => (snapshot.players[String(a)].xp[String(week.week)] ?? 0) - (snapshot.players[String(b)].xp[String(week.week)] ?? 0))] };
check("a sub with more xP than the one ahead is flagged", benchLines(snapshot, swapped).some((line) => line.warning?.startsWith("More xP than")));
check("with Bench Boost the order isn't flagged", !benchLines(snapshot, { ...swapped, chip: "bboost" }).some((line) => line.warning?.startsWith("More xP than")));
const twoDoubts = structuredClone(snapshot);
const outfield = week.starters.filter((id) => twoDoubts.players[String(id)].position !== "GK");
twoDoubts.players[String(outfield[0])].chance = 50;
twoDoubts.players[String(outfield[1])].chance = 25;
const covers = doubtLines(twoDoubts, week).map((line) => line.cover);
check("two doubtful starters get different subs", covers.length === 2 && covers[0] !== null && covers[1] !== null && covers[0] !== covers[1]);
