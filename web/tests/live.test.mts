// Checks for playerLivePoints in lib/live.ts: confirmed and provisional
// bonus.
// Run with: npm test

import { playerLivePoints, type LiveElement, type LiveFixture } from "../lib/live.ts";

// Prints PASS or FAIL for one check, and makes the run fail if any check fails.
const check = (label: string, cond: boolean) => {
  console.log(cond ? "PASS" : "FAIL", label);
  if (!cond) process.exitCode = 1;
};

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
