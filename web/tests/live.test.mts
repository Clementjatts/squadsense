// Checks for leagueOwnership in lib/live.ts with three made-up teams:
// effective ownership, your own multiplier, the net exposure and the
// points each player has gained or cost you so far.
// Run with: npm test

import { leagueGroups, leagueOwnership, playerLivePoints, type LiveElement, type LiveFixture, type PlayerLive, type TeamLive } from "../lib/live.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

// A team whose live lineup is the given [player, multiplier] pairs.
const team = (...lineup: [number, number][]): TeamLive => ({
  points: 0,
  lineup: lineup.map(([element, multiplier]) => ({ element, multiplier, subbedOn: false })),
  subs: [],
  playersLeft: 0,
});

// Player 1 scored 10, player 2 scored 6, player 3 scored 2.
const players = new Map<number, PlayerLive>([
  [1, { points: 10, provisionalBonus: 0, confirmedBonus: 0, minutes: 90, status: "done" }],
  [2, { points: 6, provisionalBonus: 0, confirmedBonus: 0, minutes: 90, status: "done" }],
  [3, { points: 2, provisionalBonus: 0, confirmedBonus: 0, minutes: 90, status: "done" }],
]);

// Both rivals captain player 1; one rival also starts player 2. You start
// player 1 (not as captain) and captain player 3.
const rivals = [team([1, 2], [2, 1]), team([1, 2])];
const mine = team([1, 1], [3, 2]);
const lines = leagueOwnership(rivals, mine, players, 10);
const byPlayer = new Map(lines.map((line) => [line.element, line]));

check("captained by every rival means 200% EO", byPlayer.get(1)?.eo === 2);
check("you own him once, so net is -1", byPlayer.get(1)?.net === -1);
check("his 10 points cost you 10 against the average rival", byPlayer.get(1)?.swing === -10);
check("half the rivals start player 2", byPlayer.get(2)?.eo === 0.5 && byPlayer.get(2)?.mine === 0);
check("your differential captain gains you double", byPlayer.get(3)?.net === 2 && byPlayer.get(3)?.swing === 4);
check("biggest exposure first (player 3, net +2)", lines[0].element === 3);
check("a player everyone owns equally is left out", leagueOwnership([team([5, 1])], team([5, 1]), players, 10).length === 0);
check("no rivals means no lines", leagueOwnership([], mine, players, 10).length === 0);
check("the list stops at the number asked for", leagueOwnership(rivals, mine, players, 2).length === 2);

// leagueGroups: a small league is one group; a big league's sample splits into its leaders and the teams around you.
{
  const teamEntry = (entry: number, groups?: ("top" | "around")[]) => ({ entry, teamName: `T${entry}`, totalBefore: 0, picks: [], chip: null, groups });
  const small = leagueGroups({ kind: "full", teams: [teamEntry(1), teamEntry(2)] });
  check("a small league is one group of everyone", small.length === 1 && small[0].key === "all" && small[0].teams.length === 2);
  check("an older snapshot without a kind counts as a small league", leagueGroups({ teams: [teamEntry(1)] })[0].key === "all");
  const big = leagueGroups({ kind: "sample", teams: [teamEntry(1, ["top"]), teamEntry(2, ["top", "around"]), teamEntry(3, ["around"]), teamEntry(9, ["top", "around"])] });
  check("a big league has Top 10 then Around you", big.map((group) => group.label).join() === "Top 10,Around you");
  check("each group holds its own teams", big[0].teams.map((t) => t.entry).join() === "1,2,9" && big[1].teams.map((t) => t.entry).join() === "2,3,9");
  check("an empty group is left out", leagueGroups({ kind: "sample", teams: [teamEntry(1, ["top"])] }).length === 1);
}

// playerLivePoints: bonus FPL has confirmed shows as confirmed, bonus still worked out from BPS shows as provisional.
{
  // A match with bonus as FPL lists it: no "bonus" rows until FPL confirms it.
  const match = (id: number, home: number, away: number, bps: [number, number][], confirmed: boolean): LiveFixture => ({
    id, event: 13, started: true, finished: false, finished_provisional: confirmed, minutes: 90,
    team_h: home, team_a: away, team_h_score: 0, team_a_score: 0,
    stats: [
      { identifier: "bps", h: bps.map(([element, value]) => ({ element, value })), a: [] },
      { identifier: "bonus", h: confirmed ? [{ element: bps[0][0], value: 3 }] : [], a: [] },
    ],
  });
  const fixtures = [match(1, 1, 2, [[10, 40], [11, 30], [12, 20]], true), match(2, 3, 4, [[20, 40], [21, 30], [22, 20]], false)];
  // FPL's total already holds confirmed bonus (player 10) but not the BPS guess (player 20).
  const elements: LiveElement[] = [
    { id: 10, stats: { minutes: 90, total_points: 9, bonus: 3, bps: 40 } },
    { id: 20, stats: { minutes: 90, total_points: 6, bonus: 0, bps: 40 } },
  ];
  const clubs = { "10": [1, 3, "A"], "20": [3, 3, "B"] } as unknown as Parameters<typeof playerLivePoints>[2];
  const live = playerLivePoints(elements, fixtures, clubs);
  check("confirmed bonus shows once FPL has added it", live.get(10)?.confirmedBonus === 3 && live.get(10)?.provisionalBonus === 0);
  check("confirmed bonus is not counted twice", live.get(10)?.points === 9);
  check("a match still being played shows the BPS guess", live.get(20)?.provisionalBonus === 3 && live.get(20)?.confirmedBonus === 0);
  check("the BPS guess is added to his points", live.get(20)?.points === 9);
}
